/**
 * Order, delivery, inspection and return state machine (PRD §7.2, guard matrix §7.3, concurrency §12.3).
 *
 * Guards run in a fixed order: role → relationship → current status → command preconditions. Server-verified
 * facts (step-up freshness, agent presence) arrive in the CommandContext, never in the client command.
 * Only a verified buyer acceptance makes payout requestable (D-04); every ambiguity fails closed (D-08); AI output
 * is recorded but never changes the order (D-06).
 */
import type { Agreement } from "./agreement";
import {
	issueAuthorization,
	type PayoutAuthorization,
	type RefundAuthorization,
} from "./authorization";
import { type DomainError, fail } from "./errors";
import type { OrderAllocation } from "./ledger";
import type { Paise } from "./money";
import { ok, type Result } from "./result";

export const ORDER_STATUSES = [
	"FUNDS_LOCKED",
	"DISPATCH_PENDING",
	"IN_TRANSIT",
	"AGENT_ARRIVED",
	"INSPECTION_IN_PROGRESS",
	"BUYER_ACCEPTED",
	"PAYOUT_PENDING",
	"SELLER_PAID",
	"CLOSED_ACCEPTED",
	"BUYER_REJECTED",
	"RETURN_HANDOFF_PENDING",
	"RETURN_IN_AGENT_CUSTODY",
	"RETURN_IN_TRANSIT",
	"REFUND_PENDING",
	"REFUNDED",
	"CLOSED_RETURNED",
	"COURIER_UNAVAILABLE",
	"MISROUTED",
	"DELIVERY_FAILED",
	"AGENT_NO_SHOW",
	"INSPECTION_INTERRUPTED",
	"ACCEPTANCE_EVIDENCE_INVALID",
	"RETURN_EXCEPTION",
	"LOST_IN_RETURN",
	"PAYOUT_EXCEPTION",
	"REFUND_EXCEPTION",
	"HUMAN_REVIEW_REQUIRED",
	"RECONCILIATION_REQUIRED",
	"CANCELLED_BEFORE_DISPATCH",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export type Role = "buyer" | "seller" | "agent" | "reviewer" | "system";

export interface Shipment {
	readonly courierRef: string;
	readonly parcelId: string;
	readonly destinationCity: string;
	readonly packagePhotoRefs: readonly string[];
	readonly assignedAgentId?: string;
}

export interface InspectionSession {
	readonly sessionId: string;
	/** Single-use; delivered only to the buyer's authenticated client. */
	readonly nonce: string;
	readonly agreementHash: string;
	readonly agentId: string;
	readonly startedAt: number;
	readonly expiresAt: number;
}

export type RejectReason =
	| "MISMATCH"
	| "DAMAGE"
	| "MISSING_ITEM"
	| "NOT_SATISFIED";

export type Decision =
	| {
			readonly kind: "ACCEPT";
			readonly sessionId: string;
			readonly nonce: string;
			readonly at: number;
	  }
	| {
			readonly kind: "REJECT";
			readonly sessionId: string;
			readonly nonce: string;
			readonly at: number;
			readonly reason: RejectReason;
	  };

export interface Handback {
	readonly parcelId: string;
	readonly receiptRef: string;
	readonly at: number;
}

export interface Order {
	readonly orderId: string;
	readonly tradeId: string;
	readonly buyerId: string;
	readonly sellerId: string;
	readonly agreementHash: string;
	readonly doorstepRejectionEligible: boolean;
	readonly deliveryCity: string;
	readonly lockedAmount: Paise;
	readonly status: OrderStatus;
	/** Incremented on every change; storage writes with compare-and-swap on this value (§12.3). */
	readonly version: number;
	readonly shipment?: Shipment;
	readonly inspection?: InspectionSession;
	readonly decision?: Decision;
	readonly handback?: Handback;
}

export type OrderCommand =
	| {
			readonly type: "SUBMIT_DISPATCH";
			readonly courierRef: string;
			readonly parcelId: string;
			readonly destinationCity: string;
			readonly packagePhotoRefs: readonly string[];
	  }
	| {
			readonly type: "CONFIRM_PICKUP";
			readonly parcelId: string;
			readonly assignedAgentId: string;
	  }
	| { readonly type: "CANCEL_BEFORE_DISPATCH" }
	| { readonly type: "REPORT_COURIER_DELIVERED" }
	| {
			readonly type: "AGENT_CHECK_IN";
			readonly parcelId: string;
			readonly checkInCodeVerified: boolean;
	  }
	| {
			readonly type: "START_INSPECTION";
			readonly sessionId: string;
			readonly nonce: string;
			readonly ttlMs: number;
	  }
	| {
			readonly type: "RECORD_AI_FINDING";
			readonly role: "arrival_compare";
			readonly confidence: number;
			readonly allRequirementsMatched: boolean;
	  }
	| {
			readonly type: "ACCEPT_ITEM";
			readonly sessionId: string;
			readonly nonce: string;
			readonly agreementHash: string;
			readonly attestation: boolean;
	  }
	| {
			readonly type: "REJECT_ITEM";
			readonly sessionId: string;
			readonly nonce: string;
			readonly reason: RejectReason;
	  }
	| {
			readonly type: "CONFIRM_HANDBACK";
			readonly parcelId: string;
			readonly scanVerified: boolean;
			readonly custodyEventSigned: boolean;
			readonly receiptRef: string;
	  }
	| {
			readonly type: "REPORT_HANDBACK_PROBLEM";
			readonly problem: "AGENT_REFUSED" | "AGENT_LEFT" | "SCAN_FAILED";
	  }
	| {
			readonly type: "INTERRUPT_INSPECTION";
			readonly reason: "AGENT_LEFT" | "TIMEOUT" | "CONNECTIVITY_LOST";
	  }
	| { readonly type: "REQUEST_PAYOUT" }
	| { readonly type: "PAYOUT_CONFIRMED" }
	| { readonly type: "PAYOUT_FAILED" }
	| { readonly type: "RETURN_SHIPPED" }
	| { readonly type: "REQUEST_REFUND" }
	| { readonly type: "REFUND_CONFIRMED" }
	| { readonly type: "REFUND_FAILED" }
	| { readonly type: "FLAG_RECONCILIATION" }
	| { readonly type: "CLOSE" };

export interface CommandContext {
	readonly actor: { readonly role: Role; readonly userId: string };
	/** Epoch milliseconds from the server clock. */
	readonly now: number;
	/** Server-verified: the buyer re-authenticated recently enough for an irreversible action (docs/AUTH.md). */
	readonly stepUpFresh?: boolean;
	/** Server-verified: the assigned agent's presence is still valid for this inspection. */
	readonly agentPresent?: boolean;
}

export interface OrderEvent {
	readonly type: string;
	readonly alert?: "operations";
	readonly detail?: string;
}

export interface Transition {
	readonly order: Order;
	readonly events: readonly OrderEvent[];
	/** True when the command repeated an already-applied decision; the order is returned unchanged. */
	readonly duplicate: boolean;
	/**
	 * Present only on REQUEST_PAYOUT / REQUEST_REFUND. The ledger moves locked funds only with this proof, so no
	 * other code path (seller request, retry job, reviewer tool) can release or refund money.
	 */
	readonly authorization?: PayoutAuthorization | RefundAuthorization;
}

type TransitionResult = Result<Transition, DomainError>;
type CommandType = OrderCommand["type"];

const ALLOWED_ROLES: Readonly<Record<CommandType, readonly Role[]>> = {
	SUBMIT_DISPATCH: ["seller"],
	CONFIRM_PICKUP: ["system"],
	CANCEL_BEFORE_DISPATCH: ["buyer", "seller"],
	REPORT_COURIER_DELIVERED: ["system"],
	AGENT_CHECK_IN: ["agent"],
	START_INSPECTION: ["agent"],
	RECORD_AI_FINDING: ["system"],
	ACCEPT_ITEM: ["buyer"],
	REJECT_ITEM: ["buyer"],
	CONFIRM_HANDBACK: ["agent"],
	REPORT_HANDBACK_PROBLEM: ["buyer", "agent"],
	INTERRUPT_INSPECTION: ["buyer", "agent", "system"],
	REQUEST_PAYOUT: ["system"],
	PAYOUT_CONFIRMED: ["system"],
	PAYOUT_FAILED: ["system"],
	RETURN_SHIPPED: ["system"],
	REQUEST_REFUND: ["system"],
	REFUND_CONFIRMED: ["system"],
	REFUND_FAILED: ["system"],
	FLAG_RECONCILIATION: ["system"],
	CLOSE: ["system"],
};

/** Decision states where a conflicting decision is routed to human review rather than refused (§12.3, AT-14). */
const CONFLICT_REVIEW_STATUSES: ReadonlySet<OrderStatus> = new Set([
	"BUYER_ACCEPTED",
	"BUYER_REJECTED",
	"RETURN_HANDOFF_PENDING",
]);

export function placeOrder(input: {
	orderId: string;
	agreement: Agreement;
	buyerId: string;
	sellerId: string;
	reservation: OrderAllocation;
}): Result<Order, DomainError> {
	const { orderId, agreement, reservation } = input;
	if (agreement.status !== "AGREED")
		return fail(
			"INVALID_STATE",
			"agreement_not_frozen",
			"Both parties must approve the agreement first.",
		);
	if (reservation.orderId !== orderId)
		return fail(
			"PRECONDITION_FAILED",
			"reservation_for_other_order",
			"The reservation belongs to another order.",
		);
	if (reservation.status !== "LOCKED")
		return fail(
			"PRECONDITION_FAILED",
			"funds_not_locked",
			"Funds must be reserved for this order.",
		);
	if (reservation.locked !== agreement.terms.price)
		return fail(
			"PRECONDITION_FAILED",
			"locked_amount_mismatch",
			"Reserved funds do not match the agreed price.",
		);
	return ok({
		orderId,
		tradeId: agreement.tradeId,
		buyerId: input.buyerId,
		sellerId: input.sellerId,
		agreementHash: agreement.hash,
		doorstepRejectionEligible: agreement.terms.doorstepRejectionEligible,
		deliveryCity: agreement.terms.deliveryCity,
		lockedAmount: reservation.locked,
		status: "FUNDS_LOCKED",
		version: 0,
	});
}

/** True only for an order in BUYER_ACCEPTED with a recorded acceptance decision. */
export function canRequestPayout(o: Order): boolean {
	return o.status === "BUYER_ACCEPTED" && o.decision?.kind === "ACCEPT";
}

const isRelated = (o: Order, actor: CommandContext["actor"]): boolean => {
	switch (actor.role) {
		case "buyer":
			return actor.userId === o.buyerId;
		case "seller":
			return actor.userId === o.sellerId;
		case "agent":
			return (
				o.shipment?.assignedAgentId !== undefined &&
				actor.userId === o.shipment.assignedAgentId
			);
		case "system":
			return true;
		case "reviewer":
			return false;
	}
};

const invalidTransition = (o: Order, command: CommandType) =>
	fail(
		"INVALID_STATE",
		"invalid_transition",
		`${command} is not allowed while the order is ${o.status}.`,
		{
			detail: { actual: o.status },
		},
	);

const sameCity = (a: string, b: string) =>
	a.trim().toLowerCase() === b.trim().toLowerCase();

export function transition(
	o: Order,
	command: OrderCommand,
	c: CommandContext,
): TransitionResult {
	if (!ALLOWED_ROLES[command.type].includes(c.actor.role))
		return fail(
			"FORBIDDEN",
			"role_not_permitted",
			`A ${c.actor.role} cannot perform ${command.type}.`,
		);
	if (!isRelated(o, c.actor))
		return fail(
			"NOT_PARTY",
			"not_related_to_order",
			"You are not a party to this order.",
		);

	const to = (
		status: OrderStatus,
		patch: Partial<Order> = {},
		events: OrderEvent[] = [],
	): TransitionResult =>
		ok({
			order: { ...o, ...patch, status, version: o.version + 1 },
			events,
			duplicate: false,
		});
	const unchanged = (events: OrderEvent[]): TransitionResult =>
		ok({ order: o, events, duplicate: false });
	const from = (...statuses: OrderStatus[]) => statuses.includes(o.status);

	switch (command.type) {
		case "SUBMIT_DISPATCH": {
			if (!from("FUNDS_LOCKED")) return invalidTransition(o, command.type);
			if (command.packagePhotoRefs.length === 0)
				return fail(
					"PRECONDITION_FAILED",
					"package_evidence_required",
					"Add sealed package photos before dispatch.",
				);
			if (!sameCity(command.destinationCity, o.deliveryCity))
				return fail(
					"PRECONDITION_FAILED",
					"destination_mismatch",
					"The receipt destination differs from the agreed city.",
				);
			const { type: _type, ...shipment } = command;
			return to("DISPATCH_PENDING", { shipment });
		}
		case "CONFIRM_PICKUP": {
			if (!from("DISPATCH_PENDING") || o.shipment === undefined)
				return invalidTransition(o, command.type);
			if (command.parcelId !== o.shipment.parcelId)
				return fail(
					"PRECONDITION_FAILED",
					"parcel_mismatch",
					"The courier parcel does not match the dispatch evidence.",
				);
			return to("IN_TRANSIT", {
				shipment: { ...o.shipment, assignedAgentId: command.assignedAgentId },
			});
		}
		case "CANCEL_BEFORE_DISPATCH":
			return from("FUNDS_LOCKED")
				? to("CANCELLED_BEFORE_DISPATCH")
				: invalidTransition(o, command.type);
		case "REPORT_COURIER_DELIVERED":
			// A courier "delivered" status is not acceptance (D-04): record and alert, change nothing.
			return from("IN_TRANSIT", "AGENT_ARRIVED", "INSPECTION_IN_PROGRESS")
				? unchanged([
						{ type: "COURIER_DELIVERY_REPORTED", alert: "operations" },
					])
				: invalidTransition(o, command.type);
		case "AGENT_CHECK_IN": {
			if (!from("IN_TRANSIT")) return invalidTransition(o, command.type);
			if (!command.checkInCodeVerified)
				return fail(
					"PRECONDITION_FAILED",
					"check_in_code_invalid",
					"The buyer's check-in code did not verify.",
				);
			if (command.parcelId !== o.shipment?.parcelId)
				return fail(
					"PRECONDITION_FAILED",
					"parcel_mismatch",
					"This is not the assigned parcel.",
				);
			return to("AGENT_ARRIVED");
		}
		case "START_INSPECTION": {
			if (!from("AGENT_ARRIVED")) return invalidTransition(o, command.type);
			if (!Number.isSafeInteger(command.ttlMs) || command.ttlMs <= 0)
				return fail(
					"PRECONDITION_FAILED",
					"invalid_session_ttl",
					"The inspection window must be positive.",
				);
			const inspection: InspectionSession = {
				sessionId: command.sessionId,
				nonce: command.nonce,
				agreementHash: o.agreementHash,
				agentId: c.actor.userId,
				startedAt: c.now,
				expiresAt: c.now + command.ttlMs,
			};
			return to("INSPECTION_IN_PROGRESS", { inspection });
		}
		case "RECORD_AI_FINDING":
			// Advisory only (D-06): recorded for the evidence trail, never a state change.
			if (!from("INSPECTION_IN_PROGRESS"))
				return invalidTransition(o, command.type);
			if (!(command.confidence >= 0 && command.confidence <= 1))
				return fail(
					"PRECONDITION_FAILED",
					"invalid_confidence",
					"Confidence must be between 0 and 1.",
				);
			return unchanged([{ type: "AI_FINDING_RECORDED" }]);
		case "ACCEPT_ITEM":
		case "REJECT_ITEM":
			return decide(o, command, c);
		case "CONFIRM_HANDBACK": {
			if (!from("BUYER_REJECTED", "RETURN_HANDOFF_PENDING"))
				return invalidTransition(o, command.type);
			const failed = (detail: string) =>
				to("RETURN_EXCEPTION", {}, [
					{ type: "HANDBACK_FAILED", alert: "operations", detail },
				]);
			if (command.parcelId !== o.shipment?.parcelId)
				return failed("parcel_mismatch");
			if (!command.scanVerified) return failed("scan_not_verified");
			if (!command.custodyEventSigned)
				return to("RETURN_HANDOFF_PENDING", {}, [
					{ type: "HANDBACK_PENDING_SYNC" },
				]);
			return to(
				"RETURN_IN_AGENT_CUSTODY",
				{
					handback: {
						parcelId: command.parcelId,
						receiptRef: command.receiptRef,
						at: c.now,
					},
				},
				[{ type: "HANDBACK_RECEIPT_ISSUED" }],
			);
		}
		case "REPORT_HANDBACK_PROBLEM":
			return from("BUYER_REJECTED", "RETURN_HANDOFF_PENDING")
				? to("RETURN_EXCEPTION", {}, [
						{
							type: "HANDBACK_FAILED",
							alert: "operations",
							detail: command.problem.toLowerCase(),
						},
					])
				: invalidTransition(o, command.type);
		case "INTERRUPT_INSPECTION":
			return from("AGENT_ARRIVED", "INSPECTION_IN_PROGRESS")
				? to("INSPECTION_INTERRUPTED", {}, [
						{
							type: "INSPECTION_INTERRUPTED",
							alert: "operations",
							detail: command.reason.toLowerCase(),
						},
					])
				: invalidTransition(o, command.type);
		case "REQUEST_PAYOUT": {
			if (!from("BUYER_ACCEPTED")) return invalidTransition(o, command.type);
			const decision = o.decision;
			if (!canRequestPayout(o) || decision === undefined)
				return fail(
					"PRECONDITION_FAILED",
					"no_verified_acceptance",
					"There is no verified buyer acceptance to release.",
					{
						alert: "operations",
					},
				);
			return ok({
				order: { ...o, status: "PAYOUT_PENDING", version: o.version + 1 },
				events: [],
				duplicate: false,
				authorization: issueAuthorization({
					kind: "PAYOUT",
					orderId: o.orderId,
					amount: o.lockedAmount,
					agreementHash: o.agreementHash,
					inspectionSessionId: decision.sessionId,
					acceptedAt: decision.at,
				}),
			});
		}
		case "PAYOUT_CONFIRMED":
			return from("PAYOUT_PENDING")
				? to("SELLER_PAID")
				: invalidTransition(o, command.type);
		case "PAYOUT_FAILED":
			return from("PAYOUT_PENDING")
				? to("PAYOUT_EXCEPTION")
				: invalidTransition(o, command.type);
		case "RETURN_SHIPPED":
			return from("RETURN_IN_AGENT_CUSTODY")
				? to("RETURN_IN_TRANSIT")
				: invalidTransition(o, command.type);
		case "REQUEST_REFUND": {
			const cancelled = from("CANCELLED_BEFORE_DISPATCH");
			if (!cancelled && !from("RETURN_IN_AGENT_CUSTODY", "RETURN_IN_TRANSIT"))
				return invalidTransition(o, command.type);
			if (!cancelled && o.handback === undefined)
				return fail(
					"PRECONDITION_FAILED",
					"no_verified_custody",
					"A refund needs a verified agent handback first.",
					{ alert: "operations" },
				);
			return ok({
				order: { ...o, status: "REFUND_PENDING", version: o.version + 1 },
				events: [],
				duplicate: false,
				authorization: issueAuthorization({
					kind: "REFUND",
					orderId: o.orderId,
					amount: o.lockedAmount,
					basis: cancelled ? "CANCELLED_BEFORE_DISPATCH" : "RETURN_CUSTODY",
				}),
			});
		}
		case "REFUND_CONFIRMED":
			return from("REFUND_PENDING")
				? to("REFUNDED")
				: invalidTransition(o, command.type);
		case "REFUND_FAILED":
			return from("REFUND_PENDING")
				? to("REFUND_EXCEPTION")
				: invalidTransition(o, command.type);
		case "FLAG_RECONCILIATION":
			return from("PAYOUT_PENDING", "REFUND_PENDING")
				? to("RECONCILIATION_REQUIRED")
				: invalidTransition(o, command.type);
		case "CLOSE":
			if (from("SELLER_PAID")) return to("CLOSED_ACCEPTED");
			if (from("REFUNDED")) return to("CLOSED_RETURNED");
			return invalidTransition(o, command.type);
	}
}

type DecisionCommand = Extract<
	OrderCommand,
	{ type: "ACCEPT_ITEM" | "REJECT_ITEM" }
>;

/** Buyer accept/reject at the doorstep: one outcome per inspection session, duplicates idempotent, conflicts fail closed. */
function decide(
	o: Order,
	command: DecisionCommand,
	c: CommandContext,
): TransitionResult {
	const kind = command.type === "ACCEPT_ITEM" ? "ACCEPT" : "REJECT";
	const session = o.inspection;
	if (session === undefined || session.sessionId !== command.sessionId)
		return fail(
			"PRECONDITION_FAILED",
			"no_active_session",
			"There is no inspection session for this decision.",
		);
	if (command.nonce !== session.nonce)
		return fail(
			"PRECONDITION_FAILED",
			"invalid_nonce",
			"This decision is not bound to the active inspection.",
		);

	if (o.decision !== undefined && o.decision.kind === kind)
		return ok({ order: o, events: [], duplicate: true });
	if (o.decision === undefined && o.status !== "INSPECTION_IN_PROGRESS")
		return invalidTransition(o, command.type);
	if (c.now > session.expiresAt)
		return fail(
			"PRECONDITION_FAILED",
			"session_expired",
			"The inspection window has ended. Nothing was accepted.",
		);

	if (command.type === "ACCEPT_ITEM") {
		if (command.agreementHash !== o.agreementHash)
			return fail(
				"STALE_VERSION",
				"agreement_changed",
				"The agreement you are accepting is not the frozen version.",
			);
		if (!command.attestation)
			return fail(
				"PRECONDITION_FAILED",
				"attestation_required",
				"Confirm that you inspected the item with the agent.",
			);
		if (c.stepUpFresh !== true)
			return fail(
				"PRECONDITION_FAILED",
				"step_up_required",
				"Confirm your identity again to authorize release.",
			);
		if (c.agentPresent !== true)
			return fail(
				"PRECONDITION_FAILED",
				"agent_not_present",
				"The delivery agent must be present to accept.",
			);
	} else if (!o.doorstepRejectionEligible) {
		return fail(
			"PRECONDITION_FAILED",
			"not_eligible_for_doorstep_return",
			"This order was not eligible for return at the doorstep.",
		);
	}

	if (o.decision !== undefined) {
		if (CONFLICT_REVIEW_STATUSES.has(o.status))
			return ok({
				order: {
					...o,
					status: "HUMAN_REVIEW_REQUIRED",
					version: o.version + 1,
				},
				events: [{ type: "DECISION_CONFLICT", alert: "operations" }],
				duplicate: false,
			});
		return fail(
			"CONFLICT",
			"decision_final",
			"A different decision for this inspection is already final.",
			{
				alert: "operations",
			},
		);
	}

	const decision: Decision =
		command.type === "ACCEPT_ITEM"
			? {
					kind: "ACCEPT",
					sessionId: session.sessionId,
					nonce: session.nonce,
					at: c.now,
				}
			: {
					kind: "REJECT",
					sessionId: session.sessionId,
					nonce: session.nonce,
					at: c.now,
					reason: command.reason,
				};
	return ok({
		order: {
			...o,
			decision,
			status: kind === "ACCEPT" ? "BUYER_ACCEPTED" : "BUYER_REJECTED",
			version: o.version + 1,
		},
		events: [],
		duplicate: false,
	});
}
