import { describe, expect, test } from "bun:test";
import {
	type AgreementTerms,
	approveAgreement,
	canonicalJson,
	draftAgreement,
	hashTerms,
	reviseAgreement,
} from "../src/agreement";
import { paise } from "../src/money";
import {
	acceptOffer,
	type Negotiation,
	openNegotiation,
	submitOffer,
} from "../src/negotiation";
import { must, mustFail } from "./helpers";

const P = paise;

function agreedNegotiation(price = 4_350_000): Negotiation {
	const n = openNegotiation({
		tradeId: "t-1",
		buyerId: "u-buyer",
		sellerId: "u-seller",
		listingPrice: P(4_800_000),
		buyerCeiling: P(4_500_000),
		sellerFloor: P(4_200_000),
	});
	const offered = must(
		submitOffer(n, { party: "buyer", userId: "u-buyer" }, P(price)),
	);
	return must(acceptOffer(offered, { party: "seller", userId: "u-seller" }));
}

const terms = (overrides: Partial<AgreementTerms> = {}): AgreementTerms => ({
	tradeId: "t-1",
	listingVersion: "listing-v3",
	item: {
		title: "Used phone, 128 GB",
		identity: "model-x-128-blue",
		condition: "minor scuffs on frame",
		color: "blue",
	},
	price: P(4_350_000),
	accessories: ["charger", "original box"],
	exclusions: ["earphones"],
	inspectionChecklist: [
		{ id: "req-1", requirement: "Screen has no cracks", method: "visual" },
		{ id: "req-2", requirement: "Charger included", method: "count_items" },
		{ id: "req-3", requirement: "Battery health", method: "unverified" },
	],
	evidenceRefs: ["ev-11", "ev-12"],
	doorstepRejectionEligible: true,
	deliveryCity: "Hyderabad",
	...overrides,
});

describe("frozen agreement and canonical hash", () => {
	test("FR-05: the agreement hash is deterministic regardless of object key order", () => {
		const a = terms();
		const reordered = Object.fromEntries(
			Object.entries(a).reverse(),
		) as unknown as AgreementTerms;
		expect(hashTerms(reordered)).toBe(hashTerms(a));
		expect(hashTerms(a)).toMatch(/^[0-9a-f]{64}$/);
	});

	test("FR-05: canonical JSON sorts keys at every depth and keeps array order", () => {
		expect(canonicalJson({ b: 1, a: { d: [3, 1], c: true } })).toBe(
			'{"a":{"c":true,"d":[3,1]},"b":1}',
		);
	});

	test("FR-05: any change to the terms produces a new hash and invalidates existing approvals", () => {
		const draft = must(draftAgreement(terms(), agreedNegotiation()));
		const approvedByBuyer = must(approveAgreement(draft, "buyer", draft.hash));
		const revised = must(
			reviseAgreement(
				approvedByBuyer,
				terms({ accessories: ["charger"] }),
				agreedNegotiation(),
			),
		);
		expect(revised.hash).not.toBe(draft.hash);
		expect(revised.version).toBe(draft.version + 1);
		expect(revised.approvals).toEqual({});
		expect(revised.status).toBe("PENDING");
	});

	test("FR-05: once both parties approve the same hash the agreement is frozen", () => {
		const draft = must(draftAgreement(terms(), agreedNegotiation()));
		const agreed = must(
			approveAgreement(
				must(approveAgreement(draft, "buyer", draft.hash)),
				"seller",
				draft.hash,
			),
		);
		expect(agreed.status).toBe("AGREED");
		expect(
			mustFail(
				reviseAgreement(agreed, terms({ exclusions: [] }), agreedNegotiation()),
			).reason,
		).toBe("agreement_frozen");
		expect(mustFail(approveAgreement(agreed, "buyer", agreed.hash)).code).toBe(
			"INVALID_STATE",
		);
	});

	test("AT-04: buyer and seller approving different snapshot versions produces no agreement", () => {
		const v1 = must(draftAgreement(terms(), agreedNegotiation()));
		const buyerApprovedV1 = must(approveAgreement(v1, "buyer", v1.hash));
		const v2 = must(
			reviseAgreement(
				buyerApprovedV1,
				terms({ deliveryCity: "Pune" }),
				agreedNegotiation(),
			),
		);
		const sellerApprovedV2 = must(approveAgreement(v2, "seller", v2.hash));
		expect(sellerApprovedV2.status).toBe("PENDING");
		expect(sellerApprovedV2.approvals).toEqual({ seller: v2.hash });
	});

	test("AT-04: approving a stale hash is rejected as STALE_VERSION", () => {
		const v1 = must(draftAgreement(terms(), agreedNegotiation()));
		const v2 = must(
			reviseAgreement(v1, terms({ deliveryCity: "Pune" }), agreedNegotiation()),
		);
		const e = mustFail(approveAgreement(v2, "buyer", v1.hash));
		expect(e.code).toBe("STALE_VERSION");
	});

	test("FR-05: an agreement can only be drafted from an agreed negotiation at the agreed price", () => {
		const open = openNegotiation({
			tradeId: "t-1",
			buyerId: "u-buyer",
			sellerId: "u-seller",
			listingPrice: P(4_800_000),
			buyerCeiling: P(4_500_000),
			sellerFloor: P(4_200_000),
		});
		expect(mustFail(draftAgreement(terms(), open)).reason).toBe(
			"negotiation_not_agreed",
		);
		expect(
			mustFail(
				draftAgreement(terms({ price: P(4_400_000) }), agreedNegotiation()),
			).reason,
		).toBe("price_differs_from_agreed");
		expect(
			mustFail(
				draftAgreement(terms({ tradeId: "t-other" }), agreedNegotiation()),
			).reason,
		).toBe("trade_mismatch");
	});

	test("FR-05: the doorstep checklist must be non-empty with unique requirement ids", () => {
		expect(
			mustFail(
				draftAgreement(terms({ inspectionChecklist: [] }), agreedNegotiation()),
			).reason,
		).toBe("empty_checklist");
		const dup = terms({
			inspectionChecklist: [
				{ id: "req-1", requirement: "Screen", method: "visual" },
				{ id: "req-1", requirement: "Charger", method: "count_items" },
			],
		});
		expect(mustFail(draftAgreement(dup, agreedNegotiation())).reason).toBe(
			"duplicate_requirement_id",
		);
	});
});
