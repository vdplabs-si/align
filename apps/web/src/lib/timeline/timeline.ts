/**
 * Order timeline and role-scoped trade view (W16; FR-19, AT-22, PRD D-07).
 *
 * The timeline is built only from committed order versions: `RecordingOrderRepository`
 * appends an entry each time a compare-and-swap write succeeds, so a status shown here
 * always came through the domain state machine. Buyer and seller see the same agreement
 * hash, status and money state; each gets their own next action. Only the buyer sees
 * their wallet; the agent sees no money at all. A non-final status with no verified
 * update for too long is flagged stale instead of being presented as current.
 */
import {
	type DomainError,
	err,
	type Order,
	type OrderStatus,
	ok,
	type Result,
	type WalletSummary,
} from "@align/domain";
import { authorize, type Principal } from "../authz/policy";
import type { OrderRepository } from "../doorstep/doorstep-service";
import { orderStatusLabel, type StatusLabel } from "../settlement/labels";

export interface TimelineEntry {
	readonly at: number;
	readonly version: number;
	readonly status: OrderStatus;
}

export class RecordingOrderRepository implements OrderRepository {
	private readonly history = new Map<string, TimelineEntry[]>();
	constructor(
		private readonly inner: OrderRepository,
		private readonly clock: () => number = Date.now,
	) {}
	load(orderId: string) {
		return this.inner.load(orderId);
	}
	all() {
		return this.inner.all();
	}
	async save(next: Order, expectedVersion: number) {
		const saved = await this.inner.save(next, expectedVersion);
		if (saved) {
			const rows = this.history.get(next.orderId) ?? [];
			rows.push({
				at: this.clock(),
				version: next.version,
				status: next.status,
			});
			this.history.set(next.orderId, rows);
		}
		return saved;
	}
	entries(orderId: string): readonly TimelineEntry[] {
		return [...(this.history.get(orderId) ?? [])];
	}
}

export type ViewerRole = "buyer" | "seller" | "agent" | "reviewer";

export interface TradeTimelineView {
	readonly orderId: string;
	readonly viewer: ViewerRole;
	readonly agreementHash: string;
	readonly status: OrderStatus;
	readonly label: StatusLabel;
	/** Order amount and state; hidden from the agent. */
	readonly money?: { readonly amount: number; readonly label: StatusLabel };
	/** The buyer's own wallet summary, for the buyer only. */
	readonly myWallet?: WalletSummary;
	readonly entries: readonly {
		readonly at: number;
		readonly text: string;
		readonly provenance: StatusLabel["provenance"];
	}[];
	readonly nextAction: string;
	readonly stale: boolean;
	readonly lastVerifiedAt?: number;
}

const FINAL: ReadonlySet<OrderStatus> = new Set([
	"CLOSED_ACCEPTED",
	"CLOSED_RETURNED",
	"CANCELLED_BEFORE_DISPATCH",
]);

const REVIEWER_NEXT =
	"Check the evidence and audit trail, then decide through the guarded actions.";

/** Exactly one next action per role and status (FR-19). */
export function nextActionFor(status: OrderStatus, role: ViewerRole): string {
	if (role === "reviewer") return REVIEWER_NEXT;
	const wait =
		"Nothing to do right now. We will tell you when something changes.";
	const review =
		"A reviewer has the case. You can add information from the review page.";
	const table: Partial<
		Record<OrderStatus, Partial<Record<ViewerRole, string>>>
	> = {
		FUNDS_LOCKED: {
			seller: "Pack the item and submit dispatch with package photos.",
		},
		DISPATCH_PENDING: { seller: "Hand the parcel to the assigned courier." },
		IN_TRANSIT: { buyer: "Keep your check-in code ready for the agent." },
		AGENT_ARRIVED: {
			buyer:
				"Give the agent your check-in code only when they are at your door.",
			agent: "Start the inspection once the buyer has the parcel.",
		},
		INSPECTION_IN_PROGRESS: {
			buyer:
				"Inspect the item with the agent present, then accept or hand it back.",
			seller: "Wait for the buyer's decision at the door.",
			agent: "Stay with the buyer until they accept or hand the item back.",
		},
		BUYER_REJECTED: {
			agent: "Scan the returned parcel on your registered device.",
		},
		RETURN_HANDOFF_PENDING: {
			agent: "Sync your device so the signed custody scan reaches us.",
		},
		RETURN_IN_AGENT_CUSTODY: { seller: "Your item is on its way back to you." },
		HUMAN_REVIEW_REQUIRED: { buyer: review, seller: review },
		RECONCILIATION_REQUIRED: { buyer: review, seller: review },
		RETURN_EXCEPTION: {
			buyer: review,
			seller: review,
			agent: "Contact operations about this parcel.",
		},
	};
	return table[status]?.[role] ?? wait;
}

export type TimelineError =
	| DomainError
	| { readonly code: "FORBIDDEN" | "NOT_FOUND"; readonly reason: string };

export interface TimelineDeps {
	readonly orders: RecordingOrderRepository;
	readonly walletSummary: (order: Order) => Promise<WalletSummary>;
	/** Reviewer ids with an assigned case on the order. */
	readonly caseAssignees: (orderId: string) => Promise<readonly string[]>;
	readonly clock?: () => number;
	readonly staleAfterMs?: number;
}

export async function timelineFor(
	p: Principal,
	orderId: string,
	deps: TimelineDeps,
): Promise<Result<TradeTimelineView, TimelineError>> {
	const o = await deps.orders.load(orderId);
	if (o === undefined)
		return err({ code: "NOT_FOUND", reason: "order_not_found" });
	const assignees = await deps.caseAssignees(orderId);
	const reviewer =
		p.kind === "user" && p.role === "reviewer" && assignees.includes(p.userId);
	const decision = authorize("order.view", p, {
		buyerId: o.buyerId,
		sellerId: o.sellerId,
		...(o.shipment?.assignedAgentId
			? { assignedAgentId: o.shipment.assignedAgentId }
			: {}),
		...(reviewer && p.kind === "user" ? { caseAssigneeId: p.userId } : {}),
	});
	if (!decision.allowed || p.kind !== "user")
		return err({
			code: "FORBIDDEN",
			reason: decision.allowed ? "role_not_permitted" : decision.reason,
		});
	const viewer = p.role as ViewerRole;
	const entries = deps.orders.entries(orderId);
	const last = entries.at(-1)?.at;
	const now = (deps.clock ?? Date.now)();
	const stale =
		!FINAL.has(o.status) &&
		last !== undefined &&
		now - last > (deps.staleAfterMs ?? 6 * 60 * 60_000);
	const label = orderStatusLabel(o.status);
	return ok({
		orderId,
		viewer,
		agreementHash: o.agreementHash,
		status: o.status,
		label,
		...(viewer === "agent" ? {} : { money: { amount: o.lockedAmount, label } }),
		...(viewer === "buyer" ? { myWallet: await deps.walletSummary(o) } : {}),
		entries: entries.map((e) => {
			const l = orderStatusLabel(e.status);
			return { at: e.at, text: l.text, provenance: l.provenance };
		}),
		nextAction: stale
			? "This status has not been confirmed for a while. We are checking with the partner."
			: nextActionFor(o.status, viewer),
		stale,
		...(last !== undefined ? { lastVerifiedAt: last } : {}),
	});
}
