import { describe, expect, test } from "bun:test";
import {
	applyProviderEvent,
	checkAllocationInvariants,
	checkWalletInvariants,
	type OrderAllocation,
	openWallet,
	requestPayout,
	requestRefund,
	requestTopup,
	reserve,
	type WalletMirror,
	walletSummary,
} from "../src/ledger";
import { type Paise, paise } from "../src/money";
import {
	markVerified,
	type ProviderEvent,
	type Verified,
} from "../src/provider-boundary";
import { must, mustFail, payoutAuth, refundAuth } from "./helpers";

const P = paise;

/** A wallet holding Rs 45,000 of provider-confirmed funds (the PRD §7.4 example). */
function fundedWallet(amount = 4_500_000): WalletMirror {
	const w = must(requestTopup(openWallet("w-1"), "txn-1", P(amount)));
	return must(
		applyProviderEvent(
			w,
			markVerified({
				type: "TOPUP_CONFIRMED",
				eventId: "evt-topup-1",
				providerTxnId: "txn-1",
				amount: P(amount),
			}),
		),
	).wallet;
}

const locked = () => must(reserve(fundedWallet(), "order-1", P(4_350_000)));
const payoutPending = () =>
	must(requestPayout(locked(), payoutAuth("order-1", P(4_350_000))));
const refundPending = () =>
	must(requestRefund(locked(), refundAuth("order-1", P(4_350_000))));

describe("wallet funding (provider-confirmed only)", () => {
	test("FR-06: a requested top-up is pending and not spendable", () => {
		const w = must(requestTopup(openWallet("w-1"), "txn-1", P(4_500_000)));
		expect(walletSummary(w)).toEqual({
			available: P(0),
			locked: P(0),
			pendingTopup: P(4_500_000),
			pendingRefund: P(0),
		});
		expect(mustFail(reserve(w, "order-1", P(100))).code).toBe(
			"INSUFFICIENT_FUNDS",
		);
	});

	test("FR-06: credits available balance only on a verified provider confirmation", () => {
		expect(walletSummary(fundedWallet())).toEqual({
			available: P(4_500_000),
			locked: P(0),
			pendingTopup: P(0),
			pendingRefund: P(0),
		});
	});

	test("FR-06: a replayed provider event creates no money", () => {
		const w = fundedWallet();
		const replay = must(
			applyProviderEvent(
				w,
				markVerified({
					type: "TOPUP_CONFIRMED",
					eventId: "evt-topup-1",
					providerTxnId: "txn-1",
					amount: P(4_500_000),
				}),
			),
		);
		expect(replay.duplicate).toBe(true);
		expect(replay.wallet).toBe(w);
	});

	test("rejects a duplicate top-up request for the same provider transaction", () => {
		const w = must(requestTopup(openWallet("w-1"), "txn-1", P(100)));
		expect(mustFail(requestTopup(w, "txn-1", P(100))).code).toBe("DUPLICATE");
		expect(mustFail(requestTopup(fundedWallet(), "txn-1", P(100))).code).toBe(
			"DUPLICATE",
		);
	});

	test("a top-up confirmation for a different amount is queued for reconciliation, not credited", () => {
		const w = must(requestTopup(openWallet("w-1"), "txn-1", P(4_500_000)));
		const out = must(
			applyProviderEvent(
				w,
				markVerified({
					type: "TOPUP_CONFIRMED",
					eventId: "evt-1",
					providerTxnId: "txn-1",
					amount: P(4_000_000),
				}),
			),
		).wallet;
		expect(walletSummary(out).available).toBe(P(0));
		expect(walletSummary(out).pendingTopup).toBe(P(4_500_000));
		expect(out.reconciliationQueue.map((i) => i.reason)).toEqual([
			"topup_amount_mismatch",
		]);
	});

	test("after a top-up mismatch, a later matching confirmation still credits nothing until an operator resolves it", () => {
		const w = must(requestTopup(openWallet("w-1"), "txn-1", P(1_000)));
		const mismatched = must(
			applyProviderEvent(
				w,
				markVerified({
					type: "TOPUP_CONFIRMED",
					eventId: "e1",
					providerTxnId: "txn-1",
					amount: P(400),
				}),
			),
		).wallet;
		const second = must(
			applyProviderEvent(
				mismatched,
				markVerified({
					type: "TOPUP_CONFIRMED",
					eventId: "e2",
					providerTxnId: "txn-1",
					amount: P(1_000),
				}),
			),
		).wallet;
		expect(second.available).toBe(P(0));
		expect(second.reconciliationQueue.map((i) => i.reason)).toEqual([
			"topup_amount_mismatch",
			"topup_conflict",
		]);
	});

	test("a failed top-up removes the pending amount without crediting", () => {
		const w = must(requestTopup(openWallet("w-1"), "txn-1", P(4_500_000)));
		const out = must(
			applyProviderEvent(
				w,
				markVerified({
					type: "TOPUP_FAILED",
					eventId: "evt-2",
					providerTxnId: "txn-1",
				}),
			),
		);
		expect(walletSummary(out.wallet)).toEqual({
			available: P(0),
			locked: P(0),
			pendingTopup: P(0),
			pendingRefund: P(0),
		});
	});

	test("a confirmation for an unknown top-up credits nothing and is recorded for reconciliation", () => {
		const out = must(
			applyProviderEvent(
				openWallet("w-1"),
				markVerified({
					type: "TOPUP_CONFIRMED",
					eventId: "evt-x",
					providerTxnId: "nope",
					amount: P(1),
				}),
			),
		).wallet;
		expect(out.available).toBe(P(0));
		expect(out.reconciliationQueue).toEqual([
			{ reason: "unknown_reference", eventId: "evt-x", providerTxnId: "nope" },
		]);
		expect(Object.hasOwn(out.appliedEvents, "evt-x")).toBe(true);
	});

	test("a top-up confirmation after the top-up failed is a recorded conflict, not a credit", () => {
		const w = must(requestTopup(openWallet("w-1"), "txn-1", P(100)));
		const failed = must(
			applyProviderEvent(
				w,
				markVerified({
					type: "TOPUP_FAILED",
					eventId: "e1",
					providerTxnId: "txn-1",
				}),
			),
		).wallet;
		const late = must(
			applyProviderEvent(
				failed,
				markVerified({
					type: "TOPUP_CONFIRMED",
					eventId: "e2",
					providerTxnId: "txn-1",
					amount: P(100),
				}),
			),
		).wallet;
		expect(late.available).toBe(P(0));
		expect(late.reconciliationQueue.at(-1)?.reason).toBe("topup_conflict");
	});
});

describe("FR-07 atomic order reservation", () => {
	test("FR-07: reserving moves the exact amount from available to locked", () => {
		const w = locked();
		expect(walletSummary(w)).toEqual({
			available: P(150_000),
			locked: P(4_350_000),
			pendingTopup: P(0),
			pendingRefund: P(0),
		});
		expect(w.allocations["order-1"]?.status).toBe("LOCKED");
	});

	test("AT-06: two orders cannot spend the same balance; only one reservation succeeds", () => {
		const first = locked();
		expect(mustFail(reserve(first, "order-2", P(4_350_000))).code).toBe(
			"INSUFFICIENT_FUNDS",
		);
		expect(walletSummary(first).locked).toBe(P(4_350_000));
	});

	test("FR-07: a second reservation for the same order fails", () => {
		const w = must(reserve(fundedWallet(), "order-1", P(1_000)));
		expect(mustFail(reserve(w, "order-1", P(1_000))).code).toBe("DUPLICATE");
	});

	test("FR-07: insufficient funds is blocked and reports the exact shortfall", () => {
		const e = mustFail(
			reserve(fundedWallet(4_350_000), "order-1", P(4_400_000)),
		);
		expect(e.code).toBe("INSUFFICIENT_FUNDS");
		expect(e.detail?.shortfall).toBe(50_000);
	});

	test("every mutation increments the wallet version for compare-and-swap storage", () => {
		const w = fundedWallet();
		expect(must(reserve(w, "order-1", P(10))).version).toBe(w.version + 1);
	});
});

describe("amounts are validated at runtime, not just by the type", () => {
	const forged = [
		-500,
		Number.NaN,
		0.5,
		Number.POSITIVE_INFINITY,
		"4350000",
		0,
	] as unknown as Paise[];

	test("FR-07: reserve rejects negative, NaN, fractional, infinite, string and zero amounts without changing balances", () => {
		const w = fundedWallet(1_000);
		for (const amount of forged) {
			expect(mustFail(reserve(w, "o", amount)).code).toBe("INVALID_AMOUNT");
		}
		expect(walletSummary(w).available).toBe(P(1_000));
	});

	test("FR-06: requestTopup rejects the same forged amounts", () => {
		for (const amount of forged)
			expect(mustFail(requestTopup(openWallet("w"), "t", amount)).code).toBe(
				"INVALID_AMOUNT",
			);
	});

	test("markVerified refuses provider events with forged amounts or ids", () => {
		const bad: ProviderEvent[] = [
			{
				type: "TOPUP_CONFIRMED",
				eventId: "e",
				providerTxnId: "t",
				amount: -1 as unknown as Paise,
			},
			{
				type: "TOPUP_CONFIRMED",
				eventId: "e",
				providerTxnId: "t",
				amount: 0.5 as unknown as Paise,
			},
			{ type: "PAYOUT_CONFIRMED", eventId: "", orderId: "o", amount: P(1) },
			{
				type: "PAYOUT_CONFIRMED",
				eventId: "e",
				orderId: "__proto__",
				amount: P(1),
			},
		];
		for (const event of bad) expect(() => markVerified(event)).toThrow();
	});
});

describe("locked funds move only with an authorization from the order machine", () => {
	test("AT-07: a forged payout authorization literal is refused and alerts operations", () => {
		const forgedAuth = {
			kind: "PAYOUT",
			orderId: "order-1",
			amount: P(4_350_000),
			agreementHash: "h",
			inspectionSessionId: "s",
			acceptedAt: 0,
		} as const;
		const e = mustFail(requestPayout(locked(), forgedAuth));
		expect(e.code).toBe("FORBIDDEN");
		expect(e.alert).toBe("operations");
	});

	test("a forged refund authorization literal is refused", () => {
		const forgedAuth = {
			kind: "REFUND",
			orderId: "order-1",
			amount: P(4_350_000),
			basis: "RETURN_CUSTODY",
		} as const;
		expect(mustFail(requestRefund(locked(), forgedAuth)).code).toBe(
			"FORBIDDEN",
		);
	});

	test("an authorization for a different amount than locked is an invariant violation", () => {
		expect(
			mustFail(requestPayout(locked(), payoutAuth("order-1", P(1)))).reason,
		).toBe("authorization_amount_mismatch");
		expect(
			mustFail(requestRefund(locked(), refundAuth("order-1", P(1)))).reason,
		).toBe("authorization_amount_mismatch");
	});

	test("an authorization of the wrong kind is refused", () => {
		const asRefund = refundAuth(
			"order-1",
			P(4_350_000),
		) as unknown as Parameters<typeof requestPayout>[1];
		expect(mustFail(requestPayout(locked(), asRefund)).code).toBe("FORBIDDEN");
	});

	test("payout and refund requests for an unknown order are rejected", () => {
		expect(
			mustFail(requestPayout(fundedWallet(), payoutAuth("nope", P(1)))).reason,
		).toBe("unknown_order");
		expect(
			mustFail(requestRefund(fundedWallet(), refundAuth("nope", P(1)))).reason,
		).toBe("unknown_order");
	});
});

describe("settlement exclusivity: one order, one outcome", () => {
	test("AT-17: a refund cannot be requested after payout was requested, and alerts operations", () => {
		const e = mustFail(
			requestRefund(payoutPending(), refundAuth("order-1", P(4_350_000))),
		);
		expect(e.code).toBe("INVARIANT_VIOLATION");
		expect(e.alert).toBe("operations");
	});

	test("AT-17: a payout cannot be requested after a refund was requested, and alerts operations", () => {
		const e = mustFail(
			requestPayout(refundPending(), payoutAuth("order-1", P(4_350_000))),
		);
		expect(e.code).toBe("INVARIANT_VIOLATION");
		expect(e.alert).toBe("operations");
	});

	test("AT-17: a provider refund confirmation for a payout-pending order moves no money and needs reconciliation", () => {
		const out = must(
			applyProviderEvent(
				payoutPending(),
				markVerified({
					type: "REFUND_CONFIRMED",
					eventId: "evt-r",
					orderId: "order-1",
					amount: P(4_350_000),
				}),
			),
		).wallet;
		expect(walletSummary(out).available).toBe(P(150_000));
		expect(out.allocations["order-1"]?.status).toBe("RECONCILIATION_REQUIRED");
		expect(out.reconciliationQueue.at(-1)?.reason).toBe("settlement_conflict");
	});

	test("a payout confirmed for the locked amount marks the seller paid and releases the lock", () => {
		const out = must(
			applyProviderEvent(
				payoutPending(),
				markVerified({
					type: "PAYOUT_CONFIRMED",
					eventId: "evt-p",
					orderId: "order-1",
					amount: P(4_350_000),
				}),
			),
		).wallet;
		const a = out.allocations["order-1"] as OrderAllocation;
		expect(a.status).toBe("SELLER_PAID");
		expect(a.sellerPaid).toBe(P(4_350_000));
		expect(walletSummary(out).locked).toBe(P(0));
		expect(checkAllocationInvariants(a)).toEqual([]);
	});

	test("a payout confirmation for a different amount requires reconciliation and pays nothing", () => {
		const out = must(
			applyProviderEvent(
				payoutPending(),
				markVerified({
					type: "PAYOUT_CONFIRMED",
					eventId: "evt-p",
					orderId: "order-1",
					amount: P(1),
				}),
			),
		).wallet;
		expect(out.allocations["order-1"]?.status).toBe("RECONCILIATION_REQUIRED");
		expect(out.allocations["order-1"]?.sellerPaid).toBe(P(0));
	});

	test("a failed payout leaves the funds locked as PAYOUT_EXCEPTION", () => {
		const out = must(
			applyProviderEvent(
				payoutPending(),
				markVerified({
					type: "PAYOUT_FAILED",
					eventId: "evt-pf",
					orderId: "order-1",
				}),
			),
		).wallet;
		expect(out.allocations["order-1"]?.status).toBe("PAYOUT_EXCEPTION");
		expect(walletSummary(out).locked).toBe(P(4_350_000));
	});

	test("a conflicting event on a settled order keeps its terminal status and is never double counted", () => {
		const refunded = must(
			applyProviderEvent(
				refundPending(),
				markVerified({
					type: "REFUND_CONFIRMED",
					eventId: "r1",
					orderId: "order-1",
					amount: P(4_350_000),
				}),
			),
		).wallet;
		const again = must(
			applyProviderEvent(
				refunded,
				markVerified({
					type: "REFUND_CONFIRMED",
					eventId: "r2",
					orderId: "order-1",
					amount: P(4_350_000),
				}),
			),
		).wallet;
		expect(again.allocations["order-1"]?.status).toBe("REFUNDED");
		expect(walletSummary(again)).toEqual(walletSummary(refunded));
		expect(again.reconciliationQueue.at(-1)?.reason).toBe(
			"settlement_conflict",
		);
		expect(checkWalletInvariants(again)).toEqual([]);
	});

	test("a provider event for an unknown order is recorded for reconciliation, not dropped", () => {
		const out = must(
			applyProviderEvent(
				fundedWallet(),
				markVerified({
					type: "PAYOUT_CONFIRMED",
					eventId: "p9",
					orderId: "ghost",
					amount: P(5),
				}),
			),
		).wallet;
		expect(out.reconciliationQueue.at(-1)).toEqual({
			reason: "unknown_reference",
			eventId: "p9",
			orderId: "ghost",
		});
	});
});

describe("refunds are honest about pending state", () => {
	test("AT-16: a requested refund shows REFUND_PENDING and moves no money until the provider confirms", () => {
		const w = refundPending();
		expect(w.allocations["order-1"]?.status).toBe("REFUND_PENDING");
		expect(w.allocations["order-1"]?.refundConfirmed).toBe(P(0));
		expect(walletSummary(w)).toEqual({
			available: P(150_000),
			locked: P(0),
			pendingTopup: P(0),
			pendingRefund: P(4_350_000),
		});
	});

	test("AT-16: a provider-confirmed refund credits the wallet and marks REFUNDED", () => {
		const out = must(
			applyProviderEvent(
				refundPending(),
				markVerified({
					type: "REFUND_CONFIRMED",
					eventId: "evt-r",
					orderId: "order-1",
					amount: P(4_350_000),
				}),
			),
		).wallet;
		expect(out.allocations["order-1"]?.status).toBe("REFUNDED");
		expect(walletSummary(out)).toEqual({
			available: P(4_500_000),
			locked: P(0),
			pendingTopup: P(0),
			pendingRefund: P(0),
		});
	});

	test("AT-21: a refund amount that differs from the provider response requires reconciliation and credits nothing", () => {
		const out = must(
			applyProviderEvent(
				refundPending(),
				markVerified({
					type: "REFUND_CONFIRMED",
					eventId: "evt-r",
					orderId: "order-1",
					amount: P(4_000_000),
				}),
			),
		).wallet;
		expect(out.allocations["order-1"]?.status).toBe("RECONCILIATION_REQUIRED");
		expect(walletSummary(out).available).toBe(P(150_000));
		expect(out.reconciliationQueue.at(-1)?.reason).toBe(
			"refund_amount_mismatch",
		);
	});

	test("a failed refund is a REFUND_EXCEPTION and is never shown as refunded", () => {
		const out = must(
			applyProviderEvent(
				refundPending(),
				markVerified({
					type: "REFUND_FAILED",
					eventId: "evt-rf",
					orderId: "order-1",
				}),
			),
		).wallet;
		expect(out.allocations["order-1"]?.status).toBe("REFUND_EXCEPTION");
		expect(walletSummary(out).available).toBe(P(150_000));
	});

	test("a duplicate refund confirmation is idempotent", () => {
		const evt = markVerified({
			type: "REFUND_CONFIRMED",
			eventId: "evt-r",
			orderId: "order-1",
			amount: P(4_350_000),
		} as const);
		const once = must(applyProviderEvent(refundPending(), evt)).wallet;
		const twice = must(applyProviderEvent(once, evt));
		expect(twice.duplicate).toBe(true);
		expect(walletSummary(twice.wallet).available).toBe(P(4_500_000));
	});
});

describe("the provider boundary", () => {
	test("an event cast to Verified without passing markVerified is refused", () => {
		const cast = {
			type: "TOPUP_CONFIRMED",
			eventId: "e",
			providerTxnId: "txn-1",
			amount: P(1),
		} as Verified<ProviderEvent>;
		const e = mustFail(
			applyProviderEvent(
				must(requestTopup(openWallet("w"), "txn-1", P(1))),
				cast,
			),
		);
		expect(e.reason).toBe("unverified_provider_event");
	});

	test("a verified event is frozen, so its amount cannot be changed after verification", () => {
		const evt = markVerified({
			type: "TOPUP_CONFIRMED",
			eventId: "e",
			providerTxnId: "t",
			amount: P(1),
		});
		expect(Object.isFrozen(evt)).toBe(true);
	});

	test("a different payload reusing an applied event id is queued for reconciliation, never applied or dropped", () => {
		const w = must(requestTopup(fundedWallet(), "txn-2", P(500)));
		const reused = must(
			applyProviderEvent(
				w,
				markVerified({
					type: "TOPUP_CONFIRMED",
					eventId: "evt-topup-1",
					providerTxnId: "txn-2",
					amount: P(500),
				}),
			),
		);
		expect(reused.duplicate).toBe(false);
		expect(reused.wallet.available).toBe(w.available);
		expect(reused.wallet.reconciliationQueue.at(-1)).toEqual({
			reason: "event_id_reused",
			eventId: "evt-topup-1",
		});
	});

	test("ids that collide with Object.prototype names never resolve to inherited properties", () => {
		const w = must(requestTopup(openWallet("w"), "constructor", P(10)));
		expect(walletSummary(w).pendingTopup).toBe(P(10));
		const out = must(
			applyProviderEvent(
				fundedWallet(),
				markVerified({
					type: "PAYOUT_CONFIRMED",
					eventId: "p",
					orderId: "toString",
					amount: P(1),
				}),
			),
		).wallet;
		expect(out.reconciliationQueue.at(-1)?.reason).toBe("unknown_reference");
		expect(() => walletSummary(out)).not.toThrow();
	});
});

describe("§7.1 balance invariants", () => {
	test("hold across a full accept path and a full return path", () => {
		const base = must(
			reserve(
				must(reserve(fundedWallet(), "order-a", P(2_000_000))),
				"order-r",
				P(2_000_000),
			),
		);
		let w = must(requestPayout(base, payoutAuth("order-a", P(2_000_000))));
		w = must(
			applyProviderEvent(
				w,
				markVerified({
					type: "PAYOUT_CONFIRMED",
					eventId: "e1",
					orderId: "order-a",
					amount: P(2_000_000),
				}),
			),
		).wallet;
		w = must(requestRefund(w, refundAuth("order-r", P(2_000_000))));
		w = must(
			applyProviderEvent(
				w,
				markVerified({
					type: "REFUND_CONFIRMED",
					eventId: "e2",
					orderId: "order-r",
					amount: P(2_000_000),
				}),
			),
		).wallet;
		expect(checkWalletInvariants(w)).toEqual([]);
		expect(walletSummary(w).available).toBe(P(2_500_000));
	});

	test("checkAllocationInvariants flags every broken rule on an inconsistent allocation", () => {
		const broken: OrderAllocation = {
			orderId: "x",
			locked: P(100),
			status: "SELLER_PAID",
			payoutRequested: true,
			refundRequested: true,
			sellerPaid: P(100),
			refundConfirmed: P(50),
		};
		expect(checkAllocationInvariants(broken)).toEqual([
			"refund_confirmed_and_payout_both_present",
			"paid_plus_refunded_exceeds_locked",
			"payout_and_refund_both_requested",
			"status_amount_mismatch",
		]);
	});

	test("checkWalletInvariants reports broken allocations and money that is not conserved", () => {
		const broken: WalletMirror = {
			...fundedWallet(),
			allocations: {
				x: {
					orderId: "x",
					locked: P(100),
					status: "SELLER_PAID",
					payoutRequested: true,
					refundRequested: false,
					sellerPaid: P(200),
					refundConfirmed: P(0),
				},
			},
		};
		expect(checkWalletInvariants(broken)).toEqual([
			"x:seller_paid_exceeds_locked",
			"x:paid_plus_refunded_exceeds_locked",
			"x:status_amount_mismatch",
			"money_not_conserved",
		]);
	});

	test("a mutation on a wallet that breaks an invariant is discarded and escalated", () => {
		const broken: WalletMirror = { ...fundedWallet(), creditedTotal: P(1) };
		const e = mustFail(reserve(broken, "order-1", P(10)));
		expect(e.code).toBe("INVARIANT_VIOLATION");
		expect(e.alert).toBe("operations");
	});

	test("random sequences of operations and provider events never break an invariant", () => {
		// Deterministic PRNG (mulberry32) so a failure is reproducible from its seed.
		const rng = (seed: number) => () => {
			seed = (seed + 0x6d2b79f5) | 0;
			let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
			t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
			return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
		};
		let checkedStates = 0;
		for (let seed = 1; seed <= 30; seed++) {
			const r = rng(seed);
			const pick = <T>(xs: readonly T[]): T =>
				xs[Math.floor(r() * xs.length)] as T;
			const amount = () => P(1 + Math.floor(r() * 5_000));
			let w = openWallet("w");
			const events: Verified<ProviderEvent>[] = [];
			for (let i = 0; i < 250; i++) {
				const txns = [...Object.keys(w.pendingTopups), "txn-ghost"];
				const orders = [...Object.keys(w.allocations), "ord-ghost"];
				const ev = (e: ProviderEvent) => {
					const v = markVerified(e);
					events.push(v);
					return applyProviderEvent(w, v);
				};
				const lockedAmount = (o: string) => w.allocations[o]?.locked ?? P(1);
				const op = pick([
					() => requestTopup(w, `txn-${i}`, amount()),
					() => {
						const t = pick(txns);
						const exact = w.pendingTopups[t] ?? amount();
						return ev({
							type: "TOPUP_CONFIRMED",
							eventId: `e-${i}`,
							providerTxnId: t,
							amount: r() < 0.8 ? exact : amount(),
						});
					},
					() =>
						ev({
							type: "TOPUP_FAILED",
							eventId: `e-${i}`,
							providerTxnId: pick(txns),
						}),
					() => reserve(w, `ord-${i}`, amount()),
					() => {
						const o = pick(orders);
						return requestPayout(w, payoutAuth(o, lockedAmount(o)));
					},
					() => {
						const o = pick(orders);
						return requestRefund(w, refundAuth(o, lockedAmount(o)));
					},
					() => {
						const o = pick(orders);
						return ev({
							type: "PAYOUT_CONFIRMED",
							eventId: `e-${i}`,
							orderId: o,
							amount: r() < 0.8 ? lockedAmount(o) : amount(),
						});
					},
					() => {
						const o = pick(orders);
						return ev({
							type: "REFUND_CONFIRMED",
							eventId: `e-${i}`,
							orderId: o,
							amount: r() < 0.8 ? lockedAmount(o) : amount(),
						});
					},
					() =>
						ev({
							type: "PAYOUT_FAILED",
							eventId: `e-${i}`,
							orderId: pick(orders),
						}),
					() =>
						events.length > 0
							? applyProviderEvent(w, pick(events))
							: requestTopup(w, `txn-r${i}`, amount()),
				]);
				const result = op();
				if (result.ok)
					w = "wallet" in result.value ? result.value.wallet : result.value;
				const violations = checkWalletInvariants(w);
				if (violations.length > 0)
					throw new Error(`seed ${seed} step ${i}: ${violations.join(", ")}`);
				checkedStates++;
			}
		}
		expect(checkedStates).toBe(30 * 250);
	});
});
