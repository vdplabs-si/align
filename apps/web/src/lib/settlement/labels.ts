/**
 * Honest status labels (AGENTS.md rule 10, PRD §11, FR-16, FR-22, AT-16).
 *
 * Every order status maps to words, an icon name and a provenance label, so the UI never
 * shows status by colour alone. "Paid" and "refunded" appear only for statuses the
 * partner has confirmed; pending states say "pending" and who we are waiting for. No
 * label uses "escrow" or "guaranteed".
 */
import type { OrderStatus } from "@align/domain";

export type Provenance =
	| "Seller-declared"
	| "AI-inferred"
	| "Agent-captured"
	| "Server-verified"
	| "Partner-confirmed";

export type Tone = "neutral" | "pending" | "verified" | "attention";
export type Icon = "lock" | "truck" | "clock" | "check" | "return" | "alert";

export interface StatusLabel {
	readonly text: string;
	readonly detail: string;
	readonly tone: Tone;
	readonly icon: Icon;
	readonly provenance: Provenance;
}

const L = (
	text: string,
	detail: string,
	tone: Tone,
	icon: Icon,
	provenance: Provenance = "Server-verified",
): StatusLabel => ({ text, detail, tone, icon, provenance });

const REVIEW =
	"A reviewer is looking at this. No payout or refund happens meanwhile.";

export const ORDER_STATUS_LABELS: Readonly<Record<OrderStatus, StatusLabel>> = {
	FUNDS_LOCKED: L(
		"Funds reserved",
		"The partner holds the amount; the seller is not paid.",
		"neutral",
		"lock",
	),
	DISPATCH_PENDING: L(
		"Waiting for dispatch",
		"The seller has not handed the parcel over yet.",
		"pending",
		"clock",
	),
	IN_TRANSIT: L(
		"In transit",
		"The courier has the parcel.",
		"neutral",
		"truck",
	),
	AGENT_ARRIVED: L(
		"Agent at the door",
		"Check-in proves presence only. Nothing is accepted.",
		"neutral",
		"truck",
		"Agent-captured",
	),
	INSPECTION_IN_PROGRESS: L(
		"Inspection in progress",
		"Inspect with the agent present, then accept or hand it back.",
		"pending",
		"clock",
		"Agent-captured",
	),
	BUYER_ACCEPTED: L(
		"Accepted by buyer",
		"The buyer accepted. Payout has not been requested yet.",
		"neutral",
		"check",
	),
	PAYOUT_PENDING: L(
		"Payout pending",
		"Waiting for the payment partner to confirm the seller payout.",
		"pending",
		"clock",
	),
	SELLER_PAID: L(
		"Seller paid",
		"The payment partner confirmed the payout.",
		"verified",
		"check",
		"Partner-confirmed",
	),
	CLOSED_ACCEPTED: L(
		"Completed",
		"Accepted and the partner confirmed the seller payout.",
		"verified",
		"check",
		"Partner-confirmed",
	),
	BUYER_REJECTED: L(
		"Handed back",
		"The buyer returned the item at the door. Waiting for the agent's custody scan.",
		"pending",
		"return",
	),
	RETURN_HANDOFF_PENDING: L(
		"Handback pending",
		"Waiting for a verified custody scan from the agent's device.",
		"pending",
		"return",
	),
	RETURN_IN_AGENT_CUSTODY: L(
		"Return with agent",
		"The agent's signed scan confirms custody. Refund comes next.",
		"neutral",
		"return",
		"Agent-captured",
	),
	RETURN_IN_TRANSIT: L(
		"Return in transit",
		"The parcel is on its way back to the seller.",
		"neutral",
		"truck",
	),
	REFUND_PENDING: L(
		"Refund pending",
		"Waiting for the payment partner to confirm the refund.",
		"pending",
		"clock",
	),
	REFUNDED: L(
		"Refunded",
		"The payment partner confirmed the refund.",
		"verified",
		"check",
		"Partner-confirmed",
	),
	CLOSED_RETURNED: L(
		"Closed: returned",
		"Returned and the partner confirmed the refund.",
		"verified",
		"check",
		"Partner-confirmed",
	),
	COURIER_UNAVAILABLE: L(
		"Courier unavailable",
		"No courier could take this order. Funds stay reserved.",
		"attention",
		"alert",
	),
	MISROUTED: L(
		"Misrouted",
		"The parcel is not heading to the agreed city. Funds stay reserved.",
		"attention",
		"alert",
	),
	DELIVERY_FAILED: L(
		"Delivery failed",
		"The delivery did not happen. Funds stay reserved.",
		"attention",
		"alert",
	),
	AGENT_NO_SHOW: L(
		"Agent did not arrive",
		"Funds stay reserved while this is sorted out.",
		"attention",
		"alert",
	),
	INSPECTION_INTERRUPTED: L(
		"Inspection interrupted",
		"The agent left or the connection dropped. Nothing was accepted.",
		"attention",
		"alert",
	),
	ACCEPTANCE_EVIDENCE_INVALID: L(
		"Acceptance not valid",
		"The acceptance could not be verified. No payout happens.",
		"attention",
		"alert",
	),
	RETURN_EXCEPTION: L(
		"Return problem",
		"The handback scan did not match. A reviewer will help.",
		"attention",
		"alert",
	),
	LOST_IN_RETURN: L(
		"Lost in return",
		"The return parcel is missing. A reviewer will help.",
		"attention",
		"alert",
	),
	PAYOUT_EXCEPTION: L(
		"Payout failed",
		"The partner reported the payout failed. The seller is not paid.",
		"attention",
		"alert",
		"Partner-confirmed",
	),
	REFUND_EXCEPTION: L(
		"Refund failed",
		"The partner reported the refund failed. A reviewer will help.",
		"attention",
		"alert",
		"Partner-confirmed",
	),
	HUMAN_REVIEW_REQUIRED: L("Human review", REVIEW, "attention", "alert"),
	RECONCILIATION_REQUIRED: L("Being reconciled", REVIEW, "attention", "alert"),
	CANCELLED_BEFORE_DISPATCH: L(
		"Cancelled",
		"Cancelled before dispatch. Refund of the reserved amount follows.",
		"neutral",
		"return",
	),
};

export const orderStatusLabel = (s: OrderStatus): StatusLabel =>
	ORDER_STATUS_LABELS[s];

/** Statuses the partner has confirmed as settled; only these may say paid or refunded. */
export const PARTNER_SETTLED: ReadonlySet<OrderStatus> = new Set([
	"SELLER_PAID",
	"CLOSED_ACCEPTED",
	"REFUNDED",
	"CLOSED_RETURNED",
]);

/** Words that must never appear in user-facing money copy (rule 10). */
export const BANNED_MONEY_WORDS = [
	"escrow",
	"guaranteed refund",
	"guaranteed",
] as const;
