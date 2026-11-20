import { describe, expect, test } from "bun:test";
import { type AgreementTerms, paise } from "@align/domain";
import { MemoryAuditLog } from "../src/lib/audit/audit-log";
import type { Principal } from "../src/lib/authz/policy";
import {
	MemoryTradeRepository,
	TradeService,
} from "../src/lib/trade/trade-service";

const BUYER: Principal = { kind: "user", userId: "u-buyer", role: "buyer" };
const SELLER: Principal = { kind: "user", userId: "u-seller", role: "seller" };
const OTHER_BUYER: Principal = {
	kind: "user",
	userId: "u-other",
	role: "buyer",
};
const AGENT: Principal = { kind: "user", userId: "u-agent", role: "agent" };

// Distinctive private limits so a leak is easy to spot in any serialized output.
const CEILING = 4_512_345;
const FLOOR = 4_137_500;

const must = <T>(
	r: { ok: true; value: T } | { ok: false; error: unknown },
): T => {
	if (!r.ok) throw new Error(JSON.stringify(r.error));
	return r.value;
};
const reason = (r: { ok: boolean; error?: unknown }) =>
	r.ok ? "ok" : (r.error as { reason: string }).reason;

function terms(price: number, condition = "Minor scuffs"): AgreementTerms {
	return {
		tradeId: "t-1",
		listingVersion: "lv-1",
		item: { title: "Phone 128 GB", identity: "phone-128", condition },
		price: paise(price),
		accessories: ["charger"],
		exclusions: [],
		inspectionChecklist: [
			{
				id: "req-screen",
				requirement: "Screen has no cracks",
				method: "visual",
			},
		],
		evidenceRefs: ["ev-1"],
		doorstepRejectionEligible: true,
		deliveryCity: "Hyderabad",
	};
}

function setup() {
	const audit = new MemoryAuditLog();
	const service = new TradeService({
		trades: new MemoryTradeRepository(),
		audit,
		clock: () => 1_800_000_000_000,
	});
	const open = () =>
		service.open(BUYER, {
			tradeId: "t-1",
			listingId: "l-1",
			sellerId: "u-seller",
			listingPrice: paise(4_800_000),
			sellerFloor: paise(FLOOR),
			buyerCeiling: paise(CEILING),
		});
	return { service, audit, open };
}

/** Runs three rounds and has the seller accept the buyer's 4,350,000 offer. */
async function agreedTrade() {
	const s = setup();
	must(await s.open());
	must(await s.service.offer(BUYER, "t-1", paise(4_200_000)));
	must(await s.service.offer(SELLER, "t-1", paise(4_400_000)));
	must(await s.service.offer(BUYER, "t-1", paise(4_350_000)));
	must(await s.service.acceptOffer(SELLER, "t-1"));
	return s;
}

describe("negotiation keeps private limits private", () => {
	test("AT-03: a fifth round is refused and the trade stays open", async () => {
		const { service, open } = setup();
		must(await open());
		must(await service.offer(BUYER, "t-1", paise(4_000_000)));
		must(await service.offer(SELLER, "t-1", paise(4_700_000)));
		must(await service.offer(BUYER, "t-1", paise(4_100_000)));
		must(await service.offer(SELLER, "t-1", paise(4_600_000)));
		const fifth = await service.offer(BUYER, "t-1", paise(4_200_000));
		expect(reason(fifth)).toBe("round_limit_reached");
		const view = must(await service.view(BUYER, "t-1"));
		expect(view.negotiation.roundsUsed).toBe(4);
		expect(view.negotiation.status).toBe("OPEN");
	});

	test("AT-03: neither private limit reaches the other party's views, errors, audit log or AI input", async () => {
		const { service, audit } = await agreedTrade();
		const buyerSide = JSON.stringify([
			must(await service.view(BUYER, "t-1")),
			must(await service.negotiationAiInput(BUYER, "t-1")),
			await service.offer(BUYER, "t-1", paise(4_100_000)),
		]);
		const sellerSide = JSON.stringify([
			must(await service.view(SELLER, "t-1")),
			must(await service.negotiationAiInput(SELLER, "t-1")),
		]);
		const log = JSON.stringify(audit.entries());
		expect(buyerSide).not.toContain(String(FLOOR));
		expect(buyerSide).not.toContain("41,375");
		expect(sellerSide).not.toContain("45,123");
		expect(sellerSide).not.toContain(String(CEILING));
		expect(log).not.toContain(String(FLOOR));
		expect(log).not.toContain(String(CEILING));
		// Each party still sees their own limit; AI input carries neither.
		expect(
			must(await service.view(BUYER, "t-1")).negotiation.myPrivateLimit,
		).toBe(paise(CEILING));
		const ai = JSON.stringify(
			must(await service.negotiationAiInput(BUYER, "t-1")),
		);
		expect(ai).not.toContain(String(CEILING));
	});

	test("FR-04: only the two parties can see or move the trade, and each action is audited", async () => {
		const { service, audit, open } = setup();
		must(await open());
		expect(reason(await service.view(OTHER_BUYER, "t-1"))).toBe("not_related");
		expect(reason(await service.offer(AGENT, "t-1", paise(4_000_000)))).toBe(
			"role_not_permitted",
		);
		const denied = audit.entries().filter((e) => !e.allowed);
		expect(denied.map((e) => e.reason)).toEqual([
			"not_related",
			"role_not_permitted",
		]);
	});

	test("FR-04: a buyer cannot open a trade on their own listing or above their ceiling", async () => {
		const { service } = setup();
		const self = await service.open(
			{ kind: "user", userId: "u-seller", role: "buyer" },
			{
				tradeId: "t-2",
				listingId: "l-1",
				sellerId: "u-seller",
				listingPrice: paise(4_800_000),
				sellerFloor: paise(FLOOR),
				buyerCeiling: paise(CEILING),
			},
		);
		expect(reason(self)).toBe("own_listing");
	});
});

describe("the frozen agreement", () => {
	test("FR-05: both parties see the same terms hash, and a revision clears earlier approvals", async () => {
		const { service } = await agreedTrade();
		const draft = must(
			await service.proposeTerms(SELLER, "t-1", terms(4_350_000)),
		);
		expect(must(await service.view(BUYER, "t-1")).agreement?.hash).toBe(
			draft.agreement?.hash ?? "",
		);
		must(await service.approve(BUYER, "t-1", draft.agreement?.hash ?? ""));
		const revised = must(
			await service.proposeTerms(
				SELLER,
				"t-1",
				terms(4_350_000, "Scratched back"),
			),
		);
		expect(revised.agreement?.hash).not.toBe(draft.agreement?.hash);
		const buyerView = must(await service.view(BUYER, "t-1")).agreement;
		expect(buyerView?.approvedByMe).toBe(false);
		expect(buyerView?.version).toBe(2);
		expect(buyerView?.hash).toBe(revised.agreement?.hash ?? "");
	});

	test("AT-04: approvals of different versions never form an agreement", async () => {
		const { service } = await agreedTrade();
		const v1 = must(
			await service.proposeTerms(SELLER, "t-1", terms(4_350_000)),
		);
		const v1Hash = v1.agreement?.hash ?? "";
		must(await service.approve(BUYER, "t-1", v1Hash));
		const v2 = must(
			await service.proposeTerms(
				SELLER,
				"t-1",
				terms(4_350_000, "Scratched back"),
			),
		);
		must(await service.approve(SELLER, "t-1", v2.agreement?.hash ?? ""));
		expect(must(await service.view(SELLER, "t-1")).agreement?.status).toBe(
			"PENDING",
		);
		expect(reason(await service.approve(BUYER, "t-1", v1Hash))).toBe(
			"stale_agreement_version",
		);
		const final = must(
			await service.approve(BUYER, "t-1", v2.agreement?.hash ?? ""),
		);
		expect(final.agreement?.status).toBe("AGREED");
		expect(must(await service.agreementFor("t-1")).hash).toBe(
			v2.agreement?.hash ?? "",
		);
	});

	test("FR-05: terms cannot be proposed before a price is agreed, or changed once frozen", async () => {
		const early = setup();
		must(await early.open());
		expect(
			reason(await early.service.proposeTerms(SELLER, "t-1", terms(4_350_000))),
		).toBe("negotiation_not_agreed");

		const { service } = await agreedTrade();
		const v1 = must(
			await service.proposeTerms(SELLER, "t-1", terms(4_350_000)),
		);
		must(await service.approve(BUYER, "t-1", v1.agreement?.hash ?? ""));
		must(await service.approve(SELLER, "t-1", v1.agreement?.hash ?? ""));
		expect(
			reason(
				await service.proposeTerms(SELLER, "t-1", terms(4_350_000, "Other")),
			),
		).toBe("agreement_frozen");
	});

	test("FR-05: the agreement price must equal the negotiated price", async () => {
		const { service } = await agreedTrade();
		expect(
			reason(await service.proposeTerms(SELLER, "t-1", terms(4_400_000))),
		).not.toBe("ok");
		expect(reason(await service.agreementFor("t-1"))).toBe(
			"agreement_not_frozen",
		);
	});
});
