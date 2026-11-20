/**
 * Payout and refund orchestration (W13–W15; FR-13, FR-16; AT-07, AT-16, AT-17, AT-21).
 *
 * Release and refund are server-internal actions (docs/AUTH.md): no buyer, seller,
 * agent, reviewer or AI principal can call them. Each runs in a fixed order:
 *
 *   1. the order state machine mints the authorization (payout only after a verified
 *      buyer acceptance; refund only after verified custody or a cancellation),
 *   2. the order is written with compare-and-swap,
 *   3. the wallet mirror moves the locked funds with that authorization,
 *   4. the partner is asked to settle, with an idempotency key.
 *
 * If step 3 fails after step 2, the order is held for reconciliation and operations is
 * alerted; the partner is never called on a half-applied state. On AlloyDB, steps 2–3 run
 * in one Prisma transaction. Status changes to paid or refunded only when the partner's
 * signed webhook arrives (applyProviderEvent), never on the request alone.
 */
import {
	type DomainError,
	err,
	type Order,
	type OrderCommand,
	type OrderStatus,
	ok,
	type Paise,
	type PayoutAuthorization,
	type ProviderEvent,
	type RefundAuthorization,
	type Result,
	transition,
	type Verified,
	type WalletMirror,
} from "@align/domain";
import { type AuditLog, auditActor } from "../audit/audit-log";
import { type Action, authorize, type Principal } from "../authz/policy";
import type { OrderRepository } from "../doorstep/doorstep-service";
import type { AlertKind, OpsAlerts } from "../ops/alerts";
import type { WalletService } from "../payments/wallet-service";
import { orderStatusLabel, type StatusLabel } from "./labels";
import type { PayoutRail } from "./payout-rail";

export type SettlementKind = "PAYOUT" | "REFUND";

/** One outbound settlement request (PRD §12 `Refund` / payout record). */
export interface SettlementRecord {
	readonly orderId: string;
	readonly kind: SettlementKind;
	readonly amount: Paise;
	readonly idempotencyKey: string;
	readonly requestedAt: number;
	readonly providerRef?: string;
	readonly confirmedAt?: number;
	readonly stale?: boolean;
}

export interface SettlementRepository {
	get(orderId: string): Promise<SettlementRecord | undefined>;
	put(record: SettlementRecord): Promise<void>;
	all(): Promise<readonly SettlementRecord[]>;
}

export class MemorySettlementRepository implements SettlementRepository {
	private readonly rows = new Map<string, SettlementRecord>();
	async get(orderId: string) {
		return this.rows.get(orderId);
	}
	async put(record: SettlementRecord) {
		this.rows.set(record.orderId, record);
	}
	async all() {
		return [...this.rows.values()];
	}
}

/** What the buyer is told before and during a refund (FR-16). */
export interface RefundDisclosure {
	readonly destination: string;
	readonly feesPaise: number;
	readonly feesText: string;
	readonly expected: string;
	readonly sandbox: true;
}

export const REFUND_DISCLOSURE: RefundDisclosure = {
	destination:
		"Back to your ALIGN wallet balance, which the licensed payment partner holds (sandbox).",
	feesPaise: 0,
	feesText: "No fees are deducted.",
	expected:
		"Usually within 1 business day after the agent's custody scan. If the partner takes longer, this page says so and a reviewer is alerted.",
	sandbox: true,
};

export interface SettlementView {
	readonly orderId: string;
	readonly status: OrderStatus;
	readonly label: StatusLabel;
	readonly amount: number;
	readonly settlement?: SettlementRecord;
	readonly refundDisclosure?: RefundDisclosure;
}

export type SettlementError =
	| DomainError
	| {
			readonly code: "FORBIDDEN" | "NOT_FOUND" | "CONCURRENT_UPDATE";
			readonly reason: string;
	  };
type Out<T> = Promise<Result<T, SettlementError>>;

export interface SettlementDeps {
	readonly orders: OrderRepository;
	readonly wallets: WalletService;
	readonly settlements: SettlementRepository;
	readonly rail: PayoutRail;
	readonly alerts: OpsAlerts;
	readonly audit: AuditLog;
	/** The buyer's wallet mirror id for an order. */
	readonly walletOf: (order: Order) => string;
	readonly clock?: () => number;
	/** How long a request may stay pending before it is flagged stale. */
	readonly pendingSlaMs?: number;
}

const SYSTEM = { role: "system" as const, userId: "svc-settlement" };
const DONE_PAYOUT: ReadonlySet<OrderStatus> = new Set([
	"SELLER_PAID",
	"CLOSED_ACCEPTED",
]);
const DONE_REFUND: ReadonlySet<OrderStatus> = new Set([
	"REFUNDED",
	"CLOSED_RETURNED",
]);

export class SettlementService {
	private readonly now: () => number;
	private readonly slaMs: number;
	constructor(private readonly deps: SettlementDeps) {
		this.now = deps.clock ?? Date.now;
		this.slaMs = deps.pendingSlaMs ?? 24 * 60 * 60_000;
	}

	private alert(kind: AlertKind, reason: string, orderId?: string) {
		this.deps.alerts.raise({
			at: this.now(),
			kind,
			reason,
			...(orderId !== undefined ? { orderId } : {}),
		});
	}

	private audit(
		p: Principal,
		action: string,
		orderId: string,
		allowed: boolean,
		reason?: string,
	) {
		this.deps.audit.record({
			at: this.now(),
			actor: auditActor(p),
			action,
			target: `order:${orderId}`,
			allowed,
			...(reason !== undefined ? { reason } : {}),
		});
	}

	private run(o: Order, command: OrderCommand) {
		return transition(o, command, { actor: SYSTEM, now: this.now() });
	}

	async view(orderId: string): Out<SettlementView> {
		const o = await this.deps.orders.load(orderId);
		if (o === undefined)
			return err({ code: "NOT_FOUND", reason: "order_not_found" });
		const settlement = await this.deps.settlements.get(orderId);
		const refund =
			settlement?.kind === "REFUND" ||
			o.status === "CANCELLED_BEFORE_DISPATCH" ||
			o.status.startsWith("RETURN") ||
			o.status === "BUYER_REJECTED";
		return ok({
			orderId,
			status: o.status,
			label: orderStatusLabel(o.status),
			amount: o.lockedAmount,
			...(settlement !== undefined ? { settlement } : {}),
			...(refund ? { refundDisclosure: REFUND_DISCLOSURE } : {}),
		});
	}

	/** Requests the seller payout. Server-internal; only a verified buyer acceptance makes it possible. */
	releasePayout(p: Principal, orderId: string): Out<SettlementView> {
		return this.settle(p, "payout.request", "PAYOUT", orderId);
	}

	/** Requests the buyer refund after verified agent custody or a pre-dispatch cancellation. */
	requestRefund(p: Principal, orderId: string): Out<SettlementView> {
		return this.settle(p, "refund.request", "REFUND", orderId);
	}

	private async settle(
		p: Principal,
		action: Action,
		kind: SettlementKind,
		orderId: string,
	): Out<SettlementView> {
		const decision = authorize(action, p);
		if (!decision.allowed) {
			this.audit(p, action, orderId, false, decision.reason);
			return err({ code: "FORBIDDEN", reason: decision.reason });
		}
		for (let attempt = 0; attempt < 3; attempt++) {
			const o = await this.deps.orders.load(orderId);
			if (o === undefined)
				return err({ code: "NOT_FOUND", reason: "order_not_found" });

			// Idempotent: a repeated request re-sends the same keyed call or does nothing.
			const pending = kind === "PAYOUT" ? "PAYOUT_PENDING" : "REFUND_PENDING";
			const done = kind === "PAYOUT" ? DONE_PAYOUT : DONE_REFUND;
			const existing = await this.deps.settlements.get(orderId);
			if (
				existing?.kind === kind &&
				(o.status === pending || done.has(o.status))
			) {
				if (o.status === pending) await this.callRail(existing);
				return this.view(orderId);
			}

			const t = this.run(o, {
				type: kind === "PAYOUT" ? "REQUEST_PAYOUT" : "REQUEST_REFUND",
			});
			if (!t.ok) {
				this.audit(p, action, orderId, false, t.error.reason);
				// A second, different settlement for the same order is an invariant breach (AT-17).
				const other = existing !== undefined && existing.kind !== kind;
				if (other || t.error.alert === "operations")
					this.alert(
						other ? "settlement_conflict" : "settlement_refused",
						other
							? `${kind.toLowerCase()}_after_${existing.kind.toLowerCase()}`
							: t.error.reason,
						orderId,
					);
				return t;
			}
			if (!(await this.deps.orders.save(t.value.order, o.version))) continue;

			const walletId = this.deps.walletOf(o);
			const moved =
				kind === "PAYOUT"
					? await this.deps.wallets.requestPayout(
							walletId,
							t.value.authorization as PayoutAuthorization,
						)
					: await this.deps.wallets.requestRefund(
							walletId,
							t.value.authorization as RefundAuthorization,
						);
			if (!moved.ok) {
				await this.hold(t.value.order, moved.error.reason);
				this.audit(p, action, orderId, false, moved.error.reason);
				return moved;
			}

			const record: SettlementRecord = {
				orderId,
				kind,
				amount: o.lockedAmount,
				idempotencyKey: `${kind.toLowerCase()}:${orderId}:${o.agreementHash.slice(0, 16)}`,
				requestedAt: this.now(),
			};
			await this.deps.settlements.put(record);
			await this.callRail(record);
			this.audit(p, action, orderId, true);
			return this.view(orderId);
		}
		return err({ code: "CONCURRENT_UPDATE", reason: "retries_exhausted" });
	}

	private async callRail(record: SettlementRecord) {
		const req = {
			orderId: record.orderId,
			amount: record.amount,
			idempotencyKey: record.idempotencyKey,
		};
		const receipt =
			record.kind === "PAYOUT"
				? await this.deps.rail.requestPayout(req)
				: await this.deps.rail.requestRefund(req);
		if (record.providerRef === undefined)
			await this.deps.settlements.put({
				...record,
				providerRef: receipt.providerRef,
			});
	}

	/** Moves a pending order to RECONCILIATION_REQUIRED and alerts operations. */
	private async hold(o: Order, reason: string) {
		const flagged = this.run(o, { type: "FLAG_RECONCILIATION" });
		if (flagged.ok) await this.deps.orders.save(flagged.value.order, o.version);
		this.alert("reconciliation_required", reason, o.orderId);
	}

	/**
	 * Applies a payout or refund webhook that `verifyWebhook` accepted. The wallet mirror
	 * is updated first; the order follows the allocation. Duplicates change nothing.
	 */
	async applyProviderEvent(
		event: Verified<ProviderEvent>,
	): Out<SettlementView | null> {
		if (!("orderId" in event)) return ok(null);
		const o = await this.deps.orders.load(event.orderId);
		if (o === undefined) {
			this.alert("unknown_reference", event.type, event.orderId);
			return ok(null);
		}
		const walletId = this.deps.walletOf(o);
		const before = await this.deps.wallets.open(walletId);
		const applied = await this.deps.wallets.applyVerifiedEvent(walletId, event);
		if (!applied.ok) {
			this.alert("reconciliation_required", applied.error.reason, o.orderId);
			return applied;
		}
		await this.follow(o, before, applied.value);
		return this.view(o.orderId);
	}

	private async follow(o: Order, before: WalletMirror, after: WalletMirror) {
		const newItems = after.reconciliationQueue.slice(
			before.reconciliationQueue.length,
		);
		for (const item of newItems)
			this.alert(
				item.reason === "settlement_conflict"
					? "settlement_conflict"
					: "reconciliation_required",
				item.reason,
				o.orderId,
			);

		const a = after.allocations[o.orderId];
		const step = async (command: OrderCommand, from: Order) => {
			const t = this.run(from, command);
			if (!t.ok) return undefined;
			return (await this.deps.orders.save(t.value.order, from.version))
				? t.value.order
				: undefined;
		};
		const confirm = async (type: "PAYOUT_CONFIRMED" | "REFUND_CONFIRMED") => {
			const settled = await step({ type }, o);
			if (settled !== undefined) await step({ type: "CLOSE" }, settled);
			const record = await this.deps.settlements.get(o.orderId);
			if (record !== undefined)
				await this.deps.settlements.put({ ...record, confirmedAt: this.now() });
		};

		switch (a?.status) {
			case "SELLER_PAID":
				if (o.status === "PAYOUT_PENDING") await confirm("PAYOUT_CONFIRMED");
				return;
			case "REFUNDED":
				if (o.status === "REFUND_PENDING") await confirm("REFUND_CONFIRMED");
				return;
			case "PAYOUT_EXCEPTION":
				if (o.status === "PAYOUT_PENDING") {
					await step({ type: "PAYOUT_FAILED" }, o);
					this.alert("payout_failed", "partner_reported_failure", o.orderId);
				}
				return;
			case "REFUND_EXCEPTION":
				if (o.status === "REFUND_PENDING") {
					await step({ type: "REFUND_FAILED" }, o);
					this.alert("refund_failed", "partner_reported_failure", o.orderId);
				}
				return;
			case "RECONCILIATION_REQUIRED":
				if (o.status === "PAYOUT_PENDING" || o.status === "REFUND_PENDING")
					await step({ type: "FLAG_RECONCILIATION" }, o);
				return;
			default:
				return;
		}
	}

	/** Flags payouts and refunds still unconfirmed after the SLA (FR-16, FR-19). Never marks anything settled. */
	async sweepStale(): Promise<string[]> {
		const flagged: string[] = [];
		for (const r of await this.deps.settlements.all()) {
			if (r.confirmedAt !== undefined || r.stale) continue;
			if (this.now() - r.requestedAt <= this.slaMs) continue;
			const o = await this.deps.orders.load(r.orderId);
			const pending = r.kind === "PAYOUT" ? "PAYOUT_PENDING" : "REFUND_PENDING";
			if (o?.status !== pending) continue;
			await this.deps.settlements.put({ ...r, stale: true });
			this.alert(
				"stale_settlement",
				`${r.kind.toLowerCase()}_pending_past_sla`,
				r.orderId,
			);
			flagged.push(r.orderId);
		}
		return flagged;
	}
}
