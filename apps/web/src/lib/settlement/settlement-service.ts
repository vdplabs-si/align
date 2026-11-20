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
		const pending = kind === "PAYOUT" ? "PAYOUT_PENDING" : "REFUND_PENDING";
		const done = kind === "PAYOUT" ? DONE_PAYOUT : DONE_REFUND;
		for (let attempt = 0; attempt < 3; attempt++) {
			const o = await this.deps.orders.load(orderId);
			if (o === undefined)
				return err({ code: "NOT_FOUND", reason: "order_not_found" });
			const existing = await this.deps.settlements.get(orderId);

			if (done.has(o.status) && existing?.kind === kind)
				return this.view(orderId);
			if (o.status === pending) {
				// Retry or resume: re-send the same keyed request only if our record and the ledger agree.
				const resumed = await this.resume(o, kind, existing);
				if (!resumed.ok) {
					this.audit(p, action, orderId, false, resumed.error.reason);
					return resumed;
				}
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

			// Write-ahead: the request record exists before the order moves, so a crash at any
			// later step is visible to resume() and sweepStale() instead of silently pending.
			const record: SettlementRecord = {
				orderId,
				kind,
				amount: o.lockedAmount,
				idempotencyKey: `${kind.toLowerCase()}:${orderId}:${o.agreementHash.slice(0, 16)}`,
				requestedAt: this.now(),
			};
			await this.deps.settlements.put(record);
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
				await this.hold(orderId, moved.error.reason);
				this.audit(p, action, orderId, false, moved.error.reason);
				return moved;
			}
			await this.callRail(record);
			this.audit(p, action, orderId, true);
			return this.view(orderId);
		}
		return err({ code: "CONCURRENT_UPDATE", reason: "retries_exhausted" });
	}

	/** Re-sends a pending request only when the record, the order and the ledger all agree; otherwise holds it. */
	private async resume(
		o: Order,
		kind: SettlementKind,
		record: SettlementRecord | undefined,
	): Promise<Result<true, SettlementError>> {
		const w = await this.deps.wallets.open(this.deps.walletOf(o));
		const a = w.allocations[o.orderId];
		const allocationPending =
			kind === "PAYOUT" ? "PAYOUT_PENDING" : "REFUND_PENDING";
		const agrees =
			record !== undefined &&
			record.kind === kind &&
			record.amount === o.lockedAmount &&
			a?.status === allocationPending &&
			a.locked === record.amount;
		if (!agrees) {
			await this.hold(
				o.orderId,
				record === undefined
					? "pending_without_request_record"
					: "ledger_disagrees_with_request",
			);
			return err({
				code: "INVARIANT_VIOLATION",
				reason: "settlement_state_mismatch",
				message: "This settlement is held for reconciliation by a person.",
				alert: "operations",
			});
		}
		await this.callRail(record);
		return ok(true);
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
		const current = await this.deps.settlements.get(record.orderId);
		if (current !== undefined && current.providerRef === undefined)
			await this.deps.settlements.put({
				...current,
				providerRef: receipt.providerRef,
			});
	}

	/** Moves a pending order to RECONCILIATION_REQUIRED (retrying a lost CAS) and alerts operations. */
	private async hold(orderId: string, reason: string) {
		for (let attempt = 0; attempt < 3; attempt++) {
			const o = await this.deps.orders.load(orderId);
			if (o === undefined) break;
			const flagged = this.run(o, { type: "FLAG_RECONCILIATION" });
			if (!flagged.ok) break;
			if (await this.deps.orders.save(flagged.value.order, o.version)) break;
		}
		this.alert("reconciliation_required", reason, orderId);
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
			await this.hold(o.orderId, applied.error.reason);
			return applied;
		}
		const newItems = applied.value.reconciliationQueue.slice(
			before.reconciliationQueue.length,
		);
		for (const item of newItems)
			this.alert(
				item.reason === "settlement_conflict"
					? "settlement_conflict"
					: "reconciliation_required",
				item.reason,
				item.orderId ?? o.orderId,
			);
		await this.follow(o.orderId, applied.value);
		return this.view(o.orderId);
	}

	/** Moves the order to match the allocation, retrying lost CAS writes; alerts if it cannot. */
	private async follow(orderId: string, after: WalletMirror) {
		const a = after.allocations[orderId];
		const plan = (o: Order): OrderCommand | null => {
			const pendingNow =
				o.status === "PAYOUT_PENDING" || o.status === "REFUND_PENDING";
			switch (a?.status) {
				case "SELLER_PAID":
					if (o.status === "PAYOUT_PENDING")
						return { type: "PAYOUT_CONFIRMED" };
					return o.status === "SELLER_PAID" ? { type: "CLOSE" } : null;
				case "REFUNDED":
					if (o.status === "REFUND_PENDING")
						return { type: "REFUND_CONFIRMED" };
					return o.status === "REFUNDED" ? { type: "CLOSE" } : null;
				case "PAYOUT_EXCEPTION":
					return o.status === "PAYOUT_PENDING"
						? { type: "PAYOUT_FAILED" }
						: null;
				case "REFUND_EXCEPTION":
					return o.status === "REFUND_PENDING"
						? { type: "REFUND_FAILED" }
						: null;
				case "RECONCILIATION_REQUIRED":
					return pendingNow ? { type: "FLAG_RECONCILIATION" } : null;
				default:
					return null;
			}
		};
		let lost = 0;
		while (lost < 3) {
			const o = await this.deps.orders.load(orderId);
			if (o === undefined) return;
			const command = plan(o);
			if (command === null) break;
			const t = this.run(o, command);
			if (!t.ok) break;
			if (!(await this.deps.orders.save(t.value.order, o.version))) {
				lost += 1;
				continue;
			}
			if (command.type === "PAYOUT_FAILED")
				this.alert("payout_failed", "partner_reported_failure", orderId);
			if (command.type === "REFUND_FAILED")
				this.alert("refund_failed", "partner_reported_failure", orderId);
		}
		if (lost >= 3)
			this.alert("reconciliation_required", "order_update_lost", orderId);
		const final = await this.deps.orders.load(orderId);
		const settled =
			final !== undefined &&
			(DONE_PAYOUT.has(final.status) || DONE_REFUND.has(final.status));
		if (settled) {
			const record = await this.deps.settlements.get(orderId);
			if (record !== undefined && record.confirmedAt === undefined)
				await this.deps.settlements.put({ ...record, confirmedAt: this.now() });
		}
	}

	/**
	 * Walks every pending order (FR-16, FR-19): one with no request record is held for
	 * reconciliation; one past the SLA is flagged stale. Never marks anything settled.
	 */
	async sweepStale(): Promise<string[]> {
		const flagged: string[] = [];
		for (const o of await this.deps.orders.all()) {
			if (o.status !== "PAYOUT_PENDING" && o.status !== "REFUND_PENDING")
				continue;
			const r = await this.deps.settlements.get(o.orderId);
			if (r === undefined) {
				await this.hold(o.orderId, "pending_without_request_record");
				flagged.push(o.orderId);
				continue;
			}
			if (r.confirmedAt !== undefined || r.stale) continue;
			if (this.now() - r.requestedAt <= this.slaMs) continue;
			await this.deps.settlements.put({ ...r, stale: true });
			this.alert(
				"stale_settlement",
				`${r.kind.toLowerCase()}_pending_past_sla`,
				r.orderId,
			);
			flagged.push(o.orderId);
		}
		return flagged;
	}
}
