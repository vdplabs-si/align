import { describe, expect, test } from "bun:test";
import { approveAgreement, draftAgreement } from "../src/agreement";
import { paise } from "../src/money";
import { acceptOffer, openNegotiation, submitOffer } from "../src/negotiation";
import {
	canRequestPayout,
	ORDER_STATUSES,
	type Order,
	placeOrder,
	transition,
} from "../src/order";
import {
	AGENT,
	accepted,
	arrived,
	BUYER,
	ctx,
	inspecting,
	inTransit,
	lockedOrder,
	OTHER_AGENT,
	PRICE,
	REVIEWER,
	rejected,
	SELLER,
	SYSTEM,
	step,
} from "./fixtures";
import { must, mustFail } from "./helpers";

describe("placing an order requires a frozen agreement and locked funds", () => {
	test("FR-07: a placed order starts in FUNDS_LOCKED with the frozen agreement hash and locked amount", () => {
		const o = lockedOrder();
		expect(o.status).toBe("FUNDS_LOCKED");
		expect(o.lockedAmount).toBe(PRICE);
		expect(o.agreementHash).toMatch(/^[0-9a-f]{64}$/);
	});

	test("FR-07: an order cannot be placed from an agreement that is not frozen, or without matching locked funds", () => {
		const n = must(
			acceptOffer(
				must(
					submitOffer(
						openNegotiation({
							tradeId: "t-1",
							buyerId: "u-buyer",
							sellerId: "u-seller",
							listingPrice: paise(100),
							buyerCeiling: paise(100),
							sellerFloor: paise(50),
						}),
						{ party: "buyer", userId: "u-buyer" },
						paise(80),
					),
				),
				{ party: "seller", userId: "u-seller" },
			),
		);
		const draft = must(
			draftAgreement(
				{
					tradeId: "t-1",
					listingVersion: "v1",
					item: { title: "x", identity: "x", condition: "x" },
					price: paise(80),
					accessories: [],
					exclusions: [],
					inspectionChecklist: [
						{ id: "r", requirement: "r", method: "visual" },
					],
					evidenceRefs: [],
					doorstepRejectionEligible: true,
					deliveryCity: "Pune",
				},
				n,
			),
		);
		const reservation = {
			orderId: "o-1",
			locked: paise(80),
			status: "LOCKED",
			payoutRequested: false,
			refundRequested: false,
			sellerPaid: paise(0),
			refundConfirmed: paise(0),
		} as const;
		const base = { orderId: "o-1", buyerId: "u-buyer", sellerId: "u-seller" };
		expect(
			mustFail(placeOrder({ ...base, agreement: draft, reservation })).reason,
		).toBe("agreement_not_frozen");
		const frozen = must(
			approveAgreement(
				must(approveAgreement(draft, "buyer", draft.hash)),
				"seller",
				draft.hash,
			),
		);
		expect(
			mustFail(
				placeOrder({
					...base,
					agreement: frozen,
					reservation: { ...reservation, locked: paise(79) },
				}),
			).reason,
		).toBe("locked_amount_mismatch");
		expect(
			mustFail(
				placeOrder({
					...base,
					agreement: frozen,
					reservation: { ...reservation, status: "PAYOUT_PENDING" },
				}),
			).reason,
		).toBe("funds_not_locked");
		expect(
			mustFail(
				placeOrder({
					...base,
					agreement: frozen,
					reservation: { ...reservation, orderId: "o-2" },
				}),
			).reason,
		).toBe("reservation_for_other_order");
	});
});

describe("dispatch and transit", () => {
	test("only the order's seller can submit dispatch evidence, and only after funds are locked", () => {
		const cmd = {
			type: "SUBMIT_DISPATCH",
			courierRef: "c",
			parcelId: "PCL-1",
			destinationCity: "Hyderabad",
			packagePhotoRefs: ["ev"],
		} as const;
		expect(mustFail(transition(lockedOrder(), cmd, ctx(BUYER))).code).toBe(
			"FORBIDDEN",
		);
		expect(
			mustFail(
				transition(
					lockedOrder(),
					cmd,
					ctx({ role: "seller", userId: "u-mallory" }),
				),
			).code,
		).toBe("NOT_PARTY");
		expect(mustFail(transition(inTransit(), cmd, ctx(SELLER))).code).toBe(
			"INVALID_STATE",
		);
	});

	test("dispatch to a destination other than the agreed city is blocked", () => {
		const e = mustFail(
			transition(
				lockedOrder(),
				{
					type: "SUBMIT_DISPATCH",
					courierRef: "c",
					parcelId: "P",
					destinationCity: "Delhi",
					packagePhotoRefs: ["ev"],
				},
				ctx(SELLER),
			),
		);
		expect(e.reason).toBe("destination_mismatch");
	});

	test("dispatch needs package photo evidence", () => {
		const e = mustFail(
			transition(
				lockedOrder(),
				{
					type: "SUBMIT_DISPATCH",
					courierRef: "c",
					parcelId: "P",
					destinationCity: "Hyderabad",
					packagePhotoRefs: [],
				},
				ctx(SELLER),
			),
		);
		expect(e.reason).toBe("package_evidence_required");
	});

	test("a courier pickup for a different parcel is rejected", () => {
		const dispatched = step(
			lockedOrder(),
			{
				type: "SUBMIT_DISPATCH",
				courierRef: "c",
				parcelId: "PCL-1",
				destinationCity: "Hyderabad",
				packagePhotoRefs: ["e"],
			},
			ctx(SELLER),
		);
		expect(
			mustFail(
				transition(
					dispatched,
					{ type: "CONFIRM_PICKUP", parcelId: "PCL-2", assignedAgentId: "a" },
					ctx(SYSTEM),
				),
			).reason,
		).toBe("parcel_mismatch");
	});

	test("the buyer or seller can cancel before dispatch, which allows a refund", () => {
		const cancelled = step(
			lockedOrder(),
			{ type: "CANCEL_BEFORE_DISPATCH" },
			ctx(BUYER),
		);
		expect(cancelled.status).toBe("CANCELLED_BEFORE_DISPATCH");
		expect(
			step(cancelled, { type: "REQUEST_REFUND" }, ctx(SYSTEM)).status,
		).toBe("REFUND_PENDING");
		expect(
			mustFail(
				transition(
					inTransit(),
					{ type: "CANCEL_BEFORE_DISPATCH" },
					ctx(SELLER),
				),
			).code,
		).toBe("INVALID_STATE");
	});
});

describe("nothing but a verified buyer acceptance releases money", () => {
	test("FR-08: payout can be requested only from BUYER_ACCEPTED, for every other order status", () => {
		const base = lockedOrder();
		for (const status of ORDER_STATUSES) {
			const o: Order = { ...base, status };
			const r = transition(o, { type: "REQUEST_PAYOUT" }, ctx(SYSTEM));
			if (status === "BUYER_ACCEPTED")
				expect(r.ok).toBe(false); // no acceptance decision recorded on this synthetic order
			else expect(mustFail(r).code).toBe("INVALID_STATE");
		}
	});

	test("FR-08: a genuinely accepted order can request payout exactly once", () => {
		const o = accepted();
		expect(canRequestPayout(o)).toBe(true);
		const pending = step(o, { type: "REQUEST_PAYOUT" }, ctx(SYSTEM));
		expect(pending.status).toBe("PAYOUT_PENDING");
		expect(canRequestPayout(pending)).toBe(false);
		expect(
			mustFail(transition(pending, { type: "REQUEST_PAYOUT" }, ctx(SYSTEM)))
				.code,
		).toBe("INVALID_STATE");
	});

	test("FR-08: BUYER_ACCEPTED without a recorded acceptance decision cannot release", () => {
		const forged: Order = { ...inspecting(), status: "BUYER_ACCEPTED" };
		expect(canRequestPayout(forged)).toBe(false);
		expect(
			mustFail(transition(forged, { type: "REQUEST_PAYOUT" }, ctx(SYSTEM)))
				.reason,
		).toBe("no_verified_acceptance");
	});

	test("AT-07: the seller or the courier agent cannot release funds after shipping or delivery", () => {
		const delivered = step(
			inTransit(),
			{ type: "REPORT_COURIER_DELIVERED" },
			ctx(SYSTEM),
		);
		for (const actor of [SELLER, AGENT, BUYER, REVIEWER]) {
			expect(
				mustFail(transition(delivered, { type: "REQUEST_PAYOUT" }, ctx(actor)))
					.code,
			).toBe("FORBIDDEN");
			expect(
				mustFail(transition(accepted(), { type: "REQUEST_PAYOUT" }, ctx(actor)))
					.code,
			).toBe("FORBIDDEN");
		}
	});

	test("AT-07: a courier 'delivered' report keeps the order unaccepted and alerts operations", () => {
		const out = must(
			transition(
				inTransit(),
				{ type: "REPORT_COURIER_DELIVERED" },
				ctx(SYSTEM),
			),
		);
		expect(out.order.status).toBe("IN_TRANSIT");
		expect(out.events).toEqual([
			{ type: "COURIER_DELIVERY_REPORTED", alert: "operations" },
		]);
		expect(
			mustFail(transition(out.order, { type: "REQUEST_PAYOUT" }, ctx(SYSTEM)))
				.code,
		).toBe("INVALID_STATE");
	});

	test("AT-10: a high-confidence AI match changes nothing; acceptance still needs the buyer and agent proof", () => {
		const o = inspecting();
		const out = must(
			transition(
				o,
				{
					type: "RECORD_AI_FINDING",
					role: "arrival_compare",
					confidence: 0.99,
					allRequirementsMatched: true,
				},
				ctx(SYSTEM),
			),
		);
		expect(out.order.status).toBe("INSPECTION_IN_PROGRESS");
		expect(out.events).toEqual([{ type: "AI_FINDING_RECORDED" }]);
		expect(
			mustFail(transition(out.order, { type: "REQUEST_PAYOUT" }, ctx(SYSTEM)))
				.code,
		).toBe("INVALID_STATE");
		expect(
			mustFail(
				transition(
					out.order,
					{
						type: "ACCEPT_ITEM",
						sessionId: "insp-1",
						nonce: "nonce-abc",
						agreementHash: o.agreementHash,
						attestation: true,
					},
					ctx(BUYER, { stepUpFresh: true, agentPresent: false }),
				),
			).reason,
		).toBe("agent_not_present");
	});

	test("AT-10: AI findings are rejected outside an active inspection", () => {
		expect(
			mustFail(
				transition(
					inTransit(),
					{
						type: "RECORD_AI_FINDING",
						role: "arrival_compare",
						confidence: 0.9,
						allRequirementsMatched: true,
					},
					ctx(SYSTEM),
				),
			).code,
		).toBe("INVALID_STATE");
	});

	test("payout confirmation closes the accepted branch; a failed payout is an exception, never paid", () => {
		const pending = step(accepted(), { type: "REQUEST_PAYOUT" }, ctx(SYSTEM));
		const paid = step(pending, { type: "PAYOUT_CONFIRMED" }, ctx(SYSTEM));
		expect(paid.status).toBe("SELLER_PAID");
		expect(step(paid, { type: "CLOSE" }, ctx(SYSTEM)).status).toBe(
			"CLOSED_ACCEPTED",
		);
		expect(step(pending, { type: "PAYOUT_FAILED" }, ctx(SYSTEM)).status).toBe(
			"PAYOUT_EXCEPTION",
		);
	});

	test("AT-21: a provider amount mismatch moves a pending payout or refund to RECONCILIATION_REQUIRED", () => {
		const pending = step(accepted(), { type: "REQUEST_PAYOUT" }, ctx(SYSTEM));
		expect(
			step(pending, { type: "FLAG_RECONCILIATION" }, ctx(SYSTEM)).status,
		).toBe("RECONCILIATION_REQUIRED");
		expect(
			mustFail(
				transition(inTransit(), { type: "FLAG_RECONCILIATION" }, ctx(SYSTEM)),
			).code,
		).toBe("INVALID_STATE");
	});
});

describe("the return branch", () => {
	test("AT-17: a refund cannot be requested on the accepted branch", () => {
		for (const o of [
			accepted(),
			step(accepted(), { type: "REQUEST_PAYOUT" }, ctx(SYSTEM)),
		])
			expect(
				mustFail(transition(o, { type: "REQUEST_REFUND" }, ctx(SYSTEM))).code,
			).toBe("INVALID_STATE");
	});

	test("AT-16: refund is requested only after verified custody and is REFUND_PENDING until the provider confirms", () => {
		expect(
			mustFail(transition(rejected(), { type: "REQUEST_REFUND" }, ctx(SYSTEM)))
				.code,
		).toBe("INVALID_STATE");
		const custody = step(
			rejected(),
			{
				type: "CONFIRM_HANDBACK",
				parcelId: "PCL-1",
				scanVerified: true,
				custodyEventSigned: true,
				receiptRef: "rcpt-1",
			},
			ctx(AGENT),
		);
		const shipped = step(custody, { type: "RETURN_SHIPPED" }, ctx(SYSTEM));
		expect(shipped.status).toBe("RETURN_IN_TRANSIT");
		const pending = step(shipped, { type: "REQUEST_REFUND" }, ctx(SYSTEM));
		expect(pending.status).toBe("REFUND_PENDING");
		const refunded = step(pending, { type: "REFUND_CONFIRMED" }, ctx(SYSTEM));
		expect(refunded.status).toBe("REFUNDED");
		expect(step(refunded, { type: "CLOSE" }, ctx(SYSTEM)).status).toBe(
			"CLOSED_RETURNED",
		);
		expect(step(pending, { type: "REFUND_FAILED" }, ctx(SYSTEM)).status).toBe(
			"REFUND_EXCEPTION",
		);
	});

	test("AT-12: payout is never possible anywhere on the return branch", () => {
		const custody = step(
			rejected(),
			{
				type: "CONFIRM_HANDBACK",
				parcelId: "PCL-1",
				scanVerified: true,
				custodyEventSigned: true,
				receiptRef: "rcpt-1",
			},
			ctx(AGENT),
		);
		for (const o of [
			rejected(),
			custody,
			step(custody, { type: "RETURN_SHIPPED" }, ctx(SYSTEM)),
		]) {
			expect(canRequestPayout(o)).toBe(false);
			expect(
				mustFail(transition(o, { type: "REQUEST_PAYOUT" }, ctx(SYSTEM))).code,
			).toBe("INVALID_STATE");
		}
	});

	test("CLOSE is only possible from a settled state", () => {
		expect(
			mustFail(transition(accepted(), { type: "CLOSE" }, ctx(SYSTEM))).code,
		).toBe("INVALID_STATE");
	});
});

describe("role and relationship guards", () => {
	test("an agent who is not assigned to the shipment cannot act on it", () => {
		expect(
			mustFail(
				transition(
					inTransit(),
					{
						type: "AGENT_CHECK_IN",
						parcelId: "PCL-1",
						checkInCodeVerified: true,
					},
					ctx(OTHER_AGENT),
				),
			).code,
		).toBe("NOT_PARTY");
		expect(
			mustFail(
				transition(
					arrived(),
					{ type: "START_INSPECTION", sessionId: "s", nonce: "n", ttlMs: 1000 },
					ctx(OTHER_AGENT),
				),
			).code,
		).toBe("NOT_PARTY");
	});

	test("system-only transitions reject every human role", () => {
		for (const actor of [BUYER, SELLER, AGENT, REVIEWER])
			expect(
				mustFail(
					transition(
						lockedOrder(),
						{ type: "CONFIRM_PICKUP", parcelId: "PCL-1", assignedAgentId: "a" },
						ctx(actor),
					),
				).code,
			).toBe("FORBIDDEN");
	});

	test("every transition increments the order version for compare-and-swap storage", () => {
		const o = inTransit();
		expect(
			step(
				o,
				{
					type: "AGENT_CHECK_IN",
					parcelId: "PCL-1",
					checkInCodeVerified: true,
				},
				ctx(AGENT),
			).version,
		).toBe(o.version + 1);
	});
});
