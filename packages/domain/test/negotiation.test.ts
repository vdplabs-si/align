import { describe, expect, test } from "bun:test";
import type { DomainError } from "../src/errors";
import { paise } from "../src/money";
import {
	acceptOffer,
	declineNegotiation,
	MAX_ROUNDS,
	type Negotiation,
	openNegotiation,
	submitOffer,
	viewFor,
} from "../src/negotiation";
import type { Result } from "../src/result";
import { must, mustFail } from "./helpers";

const P = paise;
// Distinctive private limits so a leak is detectable by value as well as by key name.
const CEILING = P(4_512_347);
const FLOOR = P(4_198_761);
const BUYER = { party: "buyer", userId: "u-buyer" } as const;
const SELLER = { party: "seller", userId: "u-seller" } as const;
const STRANGER = { party: "buyer", userId: "u-stranger" } as const;

const fresh = (): Negotiation =>
	openNegotiation({
		tradeId: "t-1",
		buyerId: "u-buyer",
		sellerId: "u-seller",
		listingPrice: P(4_800_000),
		buyerCeiling: CEILING,
		sellerFloor: FLOOR,
	});

/** Plays alternating offers starting with the buyer. */
function play(amounts: number[]): Negotiation {
	let n = fresh();
	amounts.forEach((amount, i) => {
		n = must(submitOffer(n, i % 2 === 0 ? BUYER : SELLER, P(amount)));
	});
	return n;
}

const leaks = (value: unknown, secret: number): boolean =>
	JSON.stringify(value).includes(String(secret));

describe("guarded four-round negotiation", () => {
	test("FR-04: allows exactly four alternating offers", () => {
		const n = play([4_000_000, 4_600_000, 4_300_000, 4_400_000]);
		expect(n.offers).toHaveLength(MAX_ROUNDS);
		expect(viewFor(n, "buyer").roundsLeft).toBe(0);
	});

	test("AT-03: a fifth offer is rejected", () => {
		const n = play([4_000_000, 4_600_000, 4_300_000, 4_400_000]);
		const e = mustFail(submitOffer(n, BUYER, P(4_350_000)));
		expect(e.code).toBe("LIMIT_EXCEEDED");
		expect(e.reason).toBe("round_limit_reached");
	});

	test("FR-04: after the last round the other party can still accept or decline", () => {
		const n = play([4_000_000, 4_600_000, 4_300_000, 4_400_000]);
		const agreed = must(acceptOffer(n, BUYER));
		expect(agreed.status).toBe("AGREED");
		expect(agreed.agreedPrice).toBe(P(4_400_000));
		expect(must(declineNegotiation(n, BUYER)).status).toBe("DECLINED");
	});

	test("FR-04: parties must alternate; nobody can offer twice in a row", () => {
		const n = play([4_000_000]);
		expect(mustFail(submitOffer(n, BUYER, P(4_100_000))).reason).toBe(
			"not_your_turn",
		);
	});

	test("FR-04: only the trade's own buyer and seller can act", () => {
		expect(mustFail(submitOffer(fresh(), STRANGER, P(4_000_000))).code).toBe(
			"NOT_PARTY",
		);
		expect(mustFail(acceptOffer(play([4_000_000]), STRANGER)).code).toBe(
			"NOT_PARTY",
		);
	});

	test("FR-04: the buyer cannot offer above their own private ceiling", () => {
		expect(mustFail(submitOffer(fresh(), BUYER, P(CEILING + 1))).reason).toBe(
			"above_your_ceiling",
		);
	});

	test("FR-04: the seller cannot counter below their own private floor", () => {
		const n = play([4_000_000]);
		expect(mustFail(submitOffer(n, SELLER, P(FLOOR - 1))).reason).toBe(
			"below_your_floor",
		);
	});

	test("FR-04: the seller cannot accept an offer below their own floor", () => {
		const n = play([4_000_000]);
		expect(mustFail(acceptOffer(n, SELLER)).reason).toBe("below_your_floor");
	});

	test("FR-04: the buyer cannot accept a counter above their own ceiling", () => {
		const n = play([4_000_000, 4_600_000]);
		expect(mustFail(acceptOffer(n, BUYER)).reason).toBe("above_your_ceiling");
	});

	test("FR-04: offers must be positive amounts", () => {
		expect(mustFail(submitOffer(fresh(), BUYER, P(0))).code).toBe(
			"INVALID_AMOUNT",
		);
	});

	test("FR-04: you cannot accept your own offer, or accept when no offer exists", () => {
		expect(mustFail(acceptOffer(fresh(), SELLER)).reason).toBe(
			"no_offer_to_accept",
		);
		expect(mustFail(acceptOffer(play([4_300_000]), BUYER)).reason).toBe(
			"no_offer_to_accept",
		);
	});

	test("FR-04: a closed negotiation accepts no further actions", () => {
		const agreed = must(acceptOffer(play([4_300_000]), SELLER));
		expect(mustFail(submitOffer(agreed, SELLER, P(4_400_000))).code).toBe(
			"INVALID_STATE",
		);
		expect(mustFail(acceptOffer(agreed, BUYER)).code).toBe("INVALID_STATE");
		expect(mustFail(declineNegotiation(agreed, BUYER)).code).toBe(
			"INVALID_STATE",
		);
	});

	test("FR-04: accepting the latest counteroffer fixes the agreed price", () => {
		const n = must(acceptOffer(play([4_200_000, 4_350_000]), BUYER));
		expect(n.agreedPrice).toBe(P(4_350_000));
	});
});

describe("private limits never reach the counterparty", () => {
	test("AT-03: the buyer's view contains the buyer's ceiling but never the seller's floor", () => {
		const v = viewFor(play([4_000_000, 4_600_000]), "buyer");
		expect(v.myPrivateLimit).toBe(CEILING);
		expect(leaks(v, FLOOR)).toBe(false);
		expect(JSON.stringify(v)).not.toContain("sellerFloor");
	});

	test("AT-03: the seller's view contains the seller's floor but never the buyer's ceiling", () => {
		const v = viewFor(play([4_000_000, 4_600_000]), "seller");
		expect(v.myPrivateLimit).toBe(FLOOR);
		expect(leaks(v, CEILING)).toBe(false);
		expect(JSON.stringify(v)).not.toContain("buyerCeiling");
	});

	test("AT-03: no error returned to one party reveals the other party's limit", () => {
		const attempts: Array<[Result<unknown, DomainError>, number]> = [
			// buyer-facing failures must not leak the seller floor
			[submitOffer(fresh(), BUYER, P(CEILING + 1)), FLOOR],
			[acceptOffer(play([4_000_000, 4_600_000]), BUYER), FLOOR],
			[
				submitOffer(
					play([4_000_000, 4_600_000, 4_300_000, 4_400_000]),
					BUYER,
					P(4_350_000),
				),
				FLOOR,
			],
			// seller-facing failures must not leak the buyer ceiling
			[submitOffer(play([4_000_000]), SELLER, P(FLOOR - 1)), CEILING],
			[acceptOffer(play([4_000_000]), SELLER), CEILING],
		];
		for (const [result, secret] of attempts)
			expect(leaks(mustFail(result), secret)).toBe(false);
	});
});
