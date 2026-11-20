import { describe, expect, test } from "bun:test";
import type {
	PayoutAuthorization,
	RefundAuthorization,
} from "../src/authorization";
import { requestPayout, requestRefund } from "../src/ledger";
import { type Paise, paise } from "../src/money";
import { MAX_ROUNDS, openNegotiation, submitOffer } from "../src/negotiation";
import { type Order, type OrderCommand, transition } from "../src/order";
import {
	AGENT,
	acceptCommand,
	acceptCtx,
	accepted,
	BUYER,
	ctx,
	lockedOrder,
	lockedOrderAndWallet,
	rejected,
	SELLER,
	SESSION,
	SYSTEM,
	step,
} from "./fixtures";
import { must, mustFail } from "./helpers";

const handback = {
	type: "CONFIRM_HANDBACK",
	parcelId: "PCL-1",
	scanVerified: true,
	custodyEventSigned: true,
	receiptRef: "rcpt-1",
} as const;

describe("the order machine is the only source of settlement authority", () => {
	test("FR-08: the payout authorization minted by a verified acceptance is what lets the ledger move funds", () => {
		const { wallet } = lockedOrderAndWallet();
		const t = must(
			transition(accepted(), { type: "REQUEST_PAYOUT" }, ctx(SYSTEM)),
		);
		expect(t.authorization?.kind).toBe("PAYOUT");
		expect(t.authorization?.amount).toBe(paise(4_350_000));
		const w = must(
			requestPayout(wallet, t.authorization as PayoutAuthorization),
		);
		expect(w.allocations["o-1"]?.status).toBe("PAYOUT_PENDING");
	});

	test("AT-07: no transition other than REQUEST_PAYOUT after acceptance yields any settlement authorization", () => {
		const path: Array<[Order, OrderCommand, ReturnType<typeof ctx>]> = [];
		let o = lockedOrder();
		const run = (command: OrderCommand, c: ReturnType<typeof ctx>) => {
			path.push([o, command, c]);
			o = step(o, command, c);
		};
		run(
			{
				type: "SUBMIT_DISPATCH",
				courierRef: "c",
				parcelId: "PCL-1",
				destinationCity: "Hyderabad",
				packagePhotoRefs: ["e"],
			},
			ctx(SELLER),
		);
		run(
			{ type: "CONFIRM_PICKUP", parcelId: "PCL-1", assignedAgentId: "agent-7" },
			ctx(SYSTEM),
		);
		run(
			{ type: "AGENT_CHECK_IN", parcelId: "PCL-1", checkInCodeVerified: true },
			ctx(AGENT),
		);
		run({ type: "START_INSPECTION", ...SESSION, ttlMs: 60_000 }, ctx(AGENT));
		run(
			{
				type: "RECORD_AI_FINDING",
				role: "arrival_compare",
				confidence: 0.99,
				allRequirementsMatched: true,
			},
			ctx(SYSTEM),
		);
		run(acceptCommand(o), acceptCtx());
		for (const [before, command, c] of path)
			expect(
				must(transition(before, command, c)).authorization,
			).toBeUndefined();
	});

	test("AT-16: a refund authorization is minted only after verified handback custody", () => {
		const { wallet } = lockedOrderAndWallet();
		const custody = step(rejected(), handback, ctx(AGENT));
		const t = must(
			transition(custody, { type: "REQUEST_REFUND" }, ctx(SYSTEM)),
		);
		expect(t.authorization).toEqual({
			kind: "REFUND",
			orderId: "o-1",
			amount: paise(4_350_000),
			basis: "RETURN_CUSTODY",
		});
		expect(
			must(requestRefund(wallet, t.authorization as RefundAuthorization))
				.allocations["o-1"]?.status,
		).toBe("REFUND_PENDING");
	});

	test("FR-15: a refund request on the return branch without a recorded handback is refused", () => {
		const forged: Order = { ...rejected(), status: "RETURN_IN_TRANSIT" };
		const e = mustFail(
			transition(forged, { type: "REQUEST_REFUND" }, ctx(SYSTEM)),
		);
		expect(e.reason).toBe("no_verified_custody");
		expect(e.alert).toBe("operations");
	});

	test("a cancellation before dispatch mints a refund authorization with the cancellation basis", () => {
		const cancelled = step(
			lockedOrder(),
			{ type: "CANCEL_BEFORE_DISPATCH" },
			ctx(BUYER),
		);
		const t = must(
			transition(cancelled, { type: "REQUEST_REFUND" }, ctx(SYSTEM)),
		);
		expect((t.authorization as RefundAuthorization).basis).toBe(
			"CANCELLED_BEFORE_DISPATCH",
		);
	});

	test("minted authorizations are frozen", () => {
		const t = must(
			transition(accepted(), { type: "REQUEST_PAYOUT" }, ctx(SYSTEM)),
		);
		expect(Object.isFrozen(t.authorization)).toBe(true);
	});
});

describe("negotiation amounts are validated at runtime", () => {
	const open = () =>
		openNegotiation({
			tradeId: "t",
			buyerId: "u-buyer",
			sellerId: "u-seller",
			listingPrice: paise(5_000),
			buyerCeiling: paise(4_500),
			sellerFloor: paise(4_000),
		});

	test("FR-04: forged offer amounts are rejected and never become an offer", () => {
		for (const amount of [-1, Number.NaN, 10.5, "4400"] as unknown as Paise[]) {
			const e = mustFail(
				submitOffer(open(), { party: "buyer", userId: "u-buyer" }, amount),
			);
			expect(e.code).toBe("INVALID_AMOUNT");
		}
		expect(MAX_ROUNDS).toBe(4);
	});

	test("FR-04: a negotiation cannot be opened with non-integer private limits", () => {
		expect(() =>
			openNegotiation({
				tradeId: "t",
				buyerId: "b",
				sellerId: "s",
				listingPrice: paise(5_000),
				buyerCeiling: Number.NaN as unknown as Paise,
				sellerFloor: paise(4_000),
			}),
		).toThrow(RangeError);
	});
});
