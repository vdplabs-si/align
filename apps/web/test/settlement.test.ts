import { describe, expect, test } from "bun:test";
import { ORDER_STATUSES, transition } from "@align/domain";
import {
	BANNED_MONEY_WORDS,
	ORDER_STATUS_LABELS,
	PARTNER_SETTLED,
} from "../src/lib/settlement/labels";
import { REFUND_DISCLOSURE } from "../src/lib/settlement/settlement-service";
import {
	BUYER,
	must,
	ORDER,
	PRICE,
	REVIEWER,
	reason,
	SELLER,
	SYSTEM,
	TOPUP,
	world,
} from "./support/world";

describe("seller payout", () => {
	test("AT-07: a courier 'delivered' scan cannot release the payout", async () => {
		const w = await world();
		const o = await w.inTransit();
		const scan = must(
			transition(
				o,
				{ type: "REPORT_COURIER_DELIVERED" },
				{
					actor: { role: "system", userId: "svc-courier" },
					now: 0,
				},
			),
		);
		expect(scan.order.status).toBe("IN_TRANSIT");
		expect(scan.events[0]?.alert).toBe("operations");
		expect(await w.orders.save(scan.order, o.version)).toBe(true);
		expect(reason(await w.settlement.releasePayout(SYSTEM, ORDER))).toBe(
			"invalid_transition",
		);
		expect(w.rail.attempts).toBe(0);
		expect((await w.summary()).sellerPaid).toBe(0);
	});

	test("FR-13: payout is requested once after acceptance and shows pending until the partner confirms", async () => {
		const w = await world();
		await w.accepted();
		const first = must(await w.settlement.releasePayout(SYSTEM, ORDER));
		const again = must(await w.settlement.releasePayout(SYSTEM, ORDER));
		expect(first.status).toBe("PAYOUT_PENDING");
		expect(first.label.text).toBe("Payout pending");
		expect(again.status).toBe("PAYOUT_PENDING");
		expect(w.rail.calls).toHaveLength(1);
		expect(w.rail.calls[0]?.req.amount as number | undefined).toBe(PRICE);
		expect((await w.summary()).sellerPaid).toBe(0);

		const paid = must(await w.deliver("PAYOUT_CONFIRMED", ORDER, PRICE));
		expect(paid?.status).toBe("CLOSED_ACCEPTED");
		expect(paid?.label.provenance).toBe("Partner-confirmed");
		expect((await w.summary()).sellerPaid).toBe(PRICE);
	});

	test("FR-13: a failed payout webhook never marks the seller paid", async () => {
		const w = await world();
		await w.accepted();
		must(await w.settlement.releasePayout(SYSTEM, ORDER));
		const failed = must(await w.deliver("PAYOUT_FAILED", ORDER, undefined));
		expect(failed?.status).toBe("PAYOUT_EXCEPTION");
		expect(failed?.label.text).not.toMatch(/paid/i);
		expect((await w.summary()).sellerPaid).toBe(0);
		expect(w.alerts.list(ORDER).map((a) => a.kind)).toContain("payout_failed");
	});

	test("FR-13: no user, reviewer or seller can trigger a release", async () => {
		const w = await world();
		await w.accepted();
		for (const p of [BUYER, SELLER, REVIEWER])
			expect(reason(await w.settlement.releasePayout(p, ORDER))).toBe(
				"role_not_permitted",
			);
		expect(await w.status()).toBe("BUYER_ACCEPTED");
		expect(w.rail.calls).toHaveLength(0);
		expect(
			w.audit.entries(`order:${ORDER}`).filter((e) => !e.allowed),
		).toHaveLength(3);
	});
});

describe("buyer refund", () => {
	test("AT-16: an unconfirmed refund shows REFUND_PENDING, never refunded", async () => {
		const w = await world();
		await w.returned();
		const view = must(await w.settlement.requestRefund(SYSTEM, ORDER));
		expect(view.status).toBe("REFUND_PENDING");
		expect(view.label.text).toBe("Refund pending");
		expect(view.label.text).not.toMatch(/refunded/i);
		expect((await w.summary()).refunded).toBe(0);
		expect((await w.summary()).available).toBe(TOPUP - PRICE);
	});

	test("FR-16: the refund shows destination, fees and expected time, then completes only on the partner's word", async () => {
		const w = await world();
		await w.returned();
		const pending = must(await w.settlement.requestRefund(SYSTEM, ORDER));
		expect(pending.refundDisclosure).toEqual(REFUND_DISCLOSURE);
		expect(REFUND_DISCLOSURE.feesPaise).toBe(0);
		expect(REFUND_DISCLOSURE.destination).toMatch(/sandbox/);
		const done = must(
			await w.deliver("REFUND_CONFIRMED", ORDER, PRICE, "evt-r1"),
		);
		expect(done?.status).toBe("CLOSED_RETURNED");
		expect((await w.summary()).available).toBe(TOPUP);
	});

	test("FR-16: a duplicate refund confirmation does not settle twice", async () => {
		const w = await world();
		await w.returned();
		must(await w.settlement.requestRefund(SYSTEM, ORDER));
		must(await w.deliver("REFUND_CONFIRMED", ORDER, PRICE, "evt-r1"));
		expect(await w.deliver("REFUND_CONFIRMED", ORDER, PRICE, "evt-r1")).toEqual(
			{
				ok: false,
				error: "duplicate",
			},
		);
		must(await w.deliver("REFUND_CONFIRMED", ORDER, PRICE, "evt-r2"));
		expect((await w.summary()).available).toBe(TOPUP);
		expect((await w.summary()).refunded).toBe(PRICE);
	});

	test("FR-16: a refund pending past the SLA is flagged stale and stays pending", async () => {
		const w = await world();
		await w.returned();
		must(await w.settlement.requestRefund(SYSTEM, ORDER));
		w.advance(25 * 60 * 60_000);
		expect(await w.settlement.sweepStale()).toEqual([ORDER]);
		expect(await w.status()).toBe("REFUND_PENDING");
		expect(must(await w.settlement.view(ORDER)).settlement?.stale).toBe(true);
		expect(w.alerts.list(ORDER).map((a) => a.kind)).toContain(
			"stale_settlement",
		);
	});
});

describe("settlement conflicts fail closed", () => {
	test("AT-17: a refund after a payout request is refused and operations is alerted", async () => {
		const w = await world();
		await w.accepted();
		must(await w.settlement.releasePayout(SYSTEM, ORDER));
		expect(reason(await w.settlement.requestRefund(SYSTEM, ORDER))).toBe(
			"invalid_transition",
		);
		expect(w.alerts.list(ORDER).map((a) => a.kind)).toContain(
			"settlement_conflict",
		);
		expect(w.rail.calls.map((c) => c.kind)).toEqual(["PAYOUT"]);
	});

	test("AT-17: a partner refund for an order already paid out changes no balance and alerts operations", async () => {
		const w = await world();
		await w.accepted();
		must(await w.settlement.releasePayout(SYSTEM, ORDER));
		must(await w.deliver("PAYOUT_CONFIRMED", ORDER, PRICE));
		const before = await w.summary();
		must(await w.deliver("REFUND_CONFIRMED", ORDER, PRICE));
		expect(await w.summary()).toEqual(before);
		expect(await w.status()).toBe("CLOSED_ACCEPTED");
		expect(w.alerts.list(ORDER).map((a) => a.reason)).toContain(
			"settlement_conflict",
		);
	});

	test("AT-21: a refund amount that differs from the request needs reconciliation by a person", async () => {
		const w = await world();
		await w.returned();
		must(await w.settlement.requestRefund(SYSTEM, ORDER));
		const view = must(await w.deliver("REFUND_CONFIRMED", ORDER, PRICE - 100));
		expect(view?.status).toBe("RECONCILIATION_REQUIRED");
		expect(view?.label.text).not.toMatch(/refunded/i);
		expect((await w.summary()).refunded).toBe(0);
		expect(w.alerts.list(ORDER).map((a) => a.reason)).toContain(
			"refund_amount_mismatch",
		);
	});

	test("AT-21: a payout confirmation for a different amount also waits for a person", async () => {
		const w = await world();
		await w.accepted();
		must(await w.settlement.releasePayout(SYSTEM, ORDER));
		const view = must(await w.deliver("PAYOUT_CONFIRMED", ORDER, PRICE + 500));
		expect(view?.status).toBe("RECONCILIATION_REQUIRED");
		expect((await w.summary()).sellerPaid).toBe(0);
		expect(w.alerts.list(ORDER).map((x) => x.reason)).toContain(
			"payout_amount_mismatch",
		);
	});
});

describe("partial failures fail closed", () => {
	const crashAfterOrderWrite = async (
		w: Awaited<ReturnType<typeof world>>,
		withRecord: boolean,
	) => {
		const o = await w.accepted();
		const t = must(
			transition(
				o,
				{ type: "REQUEST_PAYOUT" },
				{ actor: { role: "system", userId: "svc" }, now: w.clock() },
			),
		);
		if (withRecord)
			await w.settlements.put({
				orderId: ORDER,
				kind: "PAYOUT",
				amount: o.lockedAmount,
				idempotencyKey: "payout:o-1:crash",
				requestedAt: w.clock(),
			});
		expect(await w.orders.save(t.order, o.version)).toBe(true);
	};

	test("FR-13: a crash between the order write and the ledger is held for a person, never sent", async () => {
		const w = await world();
		await crashAfterOrderWrite(w, true);
		expect(reason(await w.settlement.releasePayout(SYSTEM, ORDER))).toBe(
			"settlement_state_mismatch",
		);
		expect(await w.status()).toBe("RECONCILIATION_REQUIRED");
		expect(w.rail.attempts).toBe(0);
		expect(w.alerts.list(ORDER).map((a) => a.reason)).toContain(
			"ledger_disagrees_with_request",
		);
	});

	test("FR-13: a pending order with no request record is found by the sweep and held", async () => {
		const w = await world();
		await crashAfterOrderWrite(w, false);
		expect(await w.settlement.sweepStale()).toEqual([ORDER]);
		expect(await w.status()).toBe("RECONCILIATION_REQUIRED");
		expect(w.rail.attempts).toBe(0);
		expect(w.alerts.list(ORDER).map((a) => a.reason)).toContain(
			"pending_without_request_record",
		);
	});

	test("FR-13: a retry re-sends the same keyed request only while the ledger agrees", async () => {
		const w = await world();
		await w.accepted();
		must(await w.settlement.releasePayout(SYSTEM, ORDER));
		must(await w.settlement.releasePayout(SYSTEM, ORDER));
		expect(w.rail.attempts).toBe(2);
		expect(w.rail.calls).toHaveLength(1);
		expect(new Set(w.rail.calls.map((c) => c.req.idempotencyKey)).size).toBe(1);
	});

	test("FR-13: a lost order write while applying a webhook is retried; repeated losses alert operations", async () => {
		const w = await world();
		await w.accepted();
		must(await w.settlement.releasePayout(SYSTEM, ORDER));
		w.flaky.failNext = 1;
		expect(
			must(await w.deliver("PAYOUT_CONFIRMED", ORDER, PRICE))?.status,
		).toBe("CLOSED_ACCEPTED");

		const v = await world();
		await v.accepted();
		must(await v.settlement.releasePayout(SYSTEM, ORDER));
		v.flaky.failNext = 10;
		const view = must(await v.deliver("PAYOUT_CONFIRMED", ORDER, PRICE));
		expect(view?.status).toBe("PAYOUT_PENDING");
		expect(view?.settlement?.confirmedAt).toBeUndefined();
		expect(v.alerts.list(ORDER).map((a) => a.reason)).toContain(
			"order_update_lost",
		);
	});

	test("AT-21: a partner event for an unknown order is alerted and changes nothing", async () => {
		const w = await world();
		await w.accepted();
		expect(
			must(await w.deliver("PAYOUT_CONFIRMED", "o-404", PRICE)),
		).toBeNull();
		expect(w.alerts.list("o-404").map((a) => a.kind)).toEqual([
			"unknown_reference",
		]);
		expect((await w.summary()).sellerPaid).toBe(0);
	});
});

describe("honest status labels", () => {
	test("FR-16: only partner-confirmed statuses say paid or refunded, and no label promises escrow", () => {
		for (const status of ORDER_STATUSES) {
			const label = ORDER_STATUS_LABELS[status];
			const words = `${label.text} ${label.detail}`.toLowerCase();
			if (!PARTNER_SETTLED.has(status))
				expect(label.detail).not.toMatch(
					/\b(is|was|been|has been) (paid|refunded)\b/i,
				);
			for (const banned of BANNED_MONEY_WORDS)
				expect(words).not.toContain(banned);
			expect(label.icon.length).toBeGreaterThan(0);
			if (!PARTNER_SETTLED.has(status))
				expect(label.text).not.toMatch(/\bpaid\b|\brefunded\b/i);
			else expect(label.provenance).toBe("Partner-confirmed");
		}
		const disclosure = Object.values(REFUND_DISCLOSURE).join(" ").toLowerCase();
		for (const banned of BANNED_MONEY_WORDS)
			expect(disclosure).not.toContain(banned);
	});
});
