import { describe, expect, test } from "bun:test";
import { paise, walletSummary } from "@align/domain";
import {
	interpretPaymentRedirect,
	SandboxPaymentProvider,
	selectPaymentMode,
} from "../src/lib/payments/provider";
import {
	MemoryWalletRepository,
	WalletService,
} from "../src/lib/payments/wallet-service";
import {
	MemoryWebhookInbox,
	signWebhook,
	verifyWebhook,
	type WebhookConfig,
} from "../src/lib/payments/webhook";

const T0 = 1_800_000_000_000;
const SECRET = "sandbox-webhook-secret-0123456789abcdef";
const CONFIG: WebhookConfig = {
	secrets: new Map([["k1", SECRET]]),
	merchantAccount: "align-merchant",
};
const provider = () =>
	new SandboxPaymentProvider("align-merchant", "k1", SECRET);

async function fundedWallet(amount = 4_500_000) {
	const service = new WalletService(new MemoryWalletRepository());
	const sbx = provider();
	const txn = sbx.createTopupIntent();
	await service.requestTopup("w-1", txn, paise(amount));
	const hook = await sbx.webhook("TOPUP_CONFIRMED", txn, amount, T0);
	const verified = await verifyWebhook(
		hook.rawBody,
		hook.signature,
		CONFIG,
		new MemoryWebhookInbox(),
		T0,
	);
	if (!verified.ok) throw new Error(verified.error);
	await service.applyVerifiedEvent("w-1", verified.value);
	return service;
}

describe("top-ups become spendable only on a verified provider callback", () => {
	test("AT-05: a browser redirect saying 'success' leaves the top-up pending and not spendable", async () => {
		const service = new WalletService(new MemoryWalletRepository());
		const txn = provider().createTopupIntent();
		await service.requestTopup("w-1", txn, paise(100_000));
		expect(interpretPaymentRedirect({ status: "success", txn })).toBe(
			"awaiting_provider_confirmation",
		);
		const w = await service.open("w-1");
		expect(walletSummary(w)).toMatchObject({
			available: 0,
			pendingTopup: 100_000,
		});
		const reserve = await service.reserveForOrder("w-1", "o-1", paise(1_000));
		expect(reserve.ok).toBe(false);
	});

	test("FR-06: a signed provider confirmation makes the funds available", async () => {
		const w = await (await fundedWallet()).open("w-1");
		expect(walletSummary(w).available).toBe(paise(4_500_000));
	});

	test("AT-15: a forged signature, unknown key or tampered body is rejected", async () => {
		const sbx = provider();
		const hook = await sbx.webhook("TOPUP_CONFIRMED", "txn-1", 100, T0);
		const inbox = new MemoryWebhookInbox();
		const forged = await signWebhook(
			hook.rawBody,
			"k1",
			"attacker-secret-0123456789abcdefghij",
			T0,
		);
		expect(
			await verifyWebhook(hook.rawBody, forged, CONFIG, inbox, T0),
		).toEqual({ ok: false, error: "bad_signature" });
		const otherKey = hook.signature.replace("kid=k1", "kid=k9");
		expect(
			await verifyWebhook(hook.rawBody, otherKey, CONFIG, inbox, T0),
		).toEqual({ ok: false, error: "unknown_key" });
		const tampered = hook.rawBody.replace('"amount":100', '"amount":100000');
		expect(
			await verifyWebhook(tampered, hook.signature, CONFIG, inbox, T0),
		).toEqual({ ok: false, error: "bad_signature" });
		expect(await verifyWebhook(hook.rawBody, null, CONFIG, inbox, T0)).toEqual({
			ok: false,
			error: "missing_signature",
		});
	});

	test("AT-15: a replayed callback is a duplicate and creates no money", async () => {
		const inbox = new MemoryWebhookInbox();
		const hook = await provider().webhook(
			"TOPUP_CONFIRMED",
			"txn-1",
			100,
			T0,
			"evt-fixed",
		);
		expect(
			(await verifyWebhook(hook.rawBody, hook.signature, CONFIG, inbox, T0)).ok,
		).toBe(true);
		expect(
			await verifyWebhook(hook.rawBody, hook.signature, CONFIG, inbox, T0),
		).toEqual({ ok: false, error: "duplicate" });
	});

	test("AT-15: a different payload reusing an event id is a conflict, never applied", async () => {
		const inbox = new MemoryWebhookInbox();
		const first = await provider().webhook(
			"TOPUP_CONFIRMED",
			"txn-1",
			100,
			T0,
			"evt-fixed",
		);
		const second = await provider().webhook(
			"TOPUP_CONFIRMED",
			"txn-2",
			900,
			T0,
			"evt-fixed",
		);
		await verifyWebhook(first.rawBody, first.signature, CONFIG, inbox, T0);
		expect(
			await verifyWebhook(second.rawBody, second.signature, CONFIG, inbox, T0),
		).toEqual({
			ok: false,
			error: "event_id_conflict",
		});
	});

	test("AT-15: stale callbacks, other currencies, other accounts and malformed bodies are rejected", async () => {
		const sbx = provider();
		const inbox = new MemoryWebhookInbox();
		const hook = await sbx.webhook("TOPUP_CONFIRMED", "txn-1", 100, T0);
		expect(
			await verifyWebhook(
				hook.rawBody,
				hook.signature,
				CONFIG,
				inbox,
				T0 + 6 * 60_000,
			),
		).toEqual({
			ok: false,
			error: "stale_timestamp",
		});
		const sign = async (body: object) => {
			const raw = JSON.stringify(body);
			return verifyWebhook(
				raw,
				await signWebhook(raw, "k1", SECRET, T0),
				CONFIG,
				inbox,
				T0,
			);
		};
		const base = {
			id: "e1",
			type: "TOPUP_CONFIRMED",
			account: "align-merchant",
			currency: "INR",
			reference: "t1",
			amount: 5,
		};
		expect(await sign({ ...base, currency: "USD" })).toEqual({
			ok: false,
			error: "wrong_currency",
		});
		expect(await sign({ ...base, account: "someone-else" })).toEqual({
			ok: false,
			error: "wrong_account",
		});
		expect(await sign({ ...base, amount: 5.5 })).toEqual({
			ok: false,
			error: "malformed_payload",
		});
		expect(await sign({ ...base, amount: -5 })).toEqual({
			ok: false,
			error: "malformed_payload",
		});
		expect(await sign({ ...base, release: true })).toEqual({
			ok: false,
			error: "malformed_payload",
		});
		const { amount: _omit, ...noAmount } = base;
		expect(await sign(noAmount)).toEqual({
			ok: false,
			error: "malformed_payload",
		});
	});

	test("FR-06: rotated keys keep working while both are configured", async () => {
		const rotated: WebhookConfig = {
			secrets: new Map([
				["k1", SECRET],
				["k2", "next-webhook-secret-0123456789abcdefgh"],
			]),
			merchantAccount: "align-merchant",
		};
		const sbx = new SandboxPaymentProvider(
			"align-merchant",
			"k2",
			"next-webhook-secret-0123456789abcdefgh",
		);
		const hook = await sbx.webhook("TOPUP_FAILED", "txn-1", undefined, T0);
		expect(
			(
				await verifyWebhook(
					hook.rawBody,
					hook.signature,
					rotated,
					new MemoryWebhookInbox(),
					T0,
				)
			).ok,
		).toBe(true);
	});
});

describe("atomic reservation with compare-and-swap", () => {
	test("AT-06: two orders racing for the same balance: exactly one reservation succeeds", async () => {
		const service = await fundedWallet(4_500_000);
		const [a, b] = await Promise.all([
			service.reserveForOrder("w-1", "o-1", paise(4_350_000)),
			service.reserveForOrder("w-1", "o-2", paise(4_350_000)),
		]);
		expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
		const w = await service.open("w-1");
		expect(walletSummary(w)).toMatchObject({
			available: 150_000,
			locked: 4_350_000,
		});
	});

	test("FR-07: a stale write is refused by the repository", async () => {
		const repo = new MemoryWalletRepository();
		const service = new WalletService(repo);
		const w = await service.open("w-2");
		await service.requestTopup("w-2", "txn-a", paise(10));
		expect(await repo.save({ ...w, version: w.version + 1 }, w.version)).toBe(
			false,
		);
	});

	test("FR-07: reservations against an empty wallet are refused without changing it", async () => {
		const service = new WalletService(new MemoryWalletRepository());
		const out = await service.reserveForOrder("w-3", "o-1", paise(1));
		expect(out.ok ? "ok" : out.error.code).toBe("INSUFFICIENT_FUNDS");
		expect((await service.open("w-3")).version).toBe(0);
	});
});

describe("live payments stay off", () => {
	test("FR-21: only the sandbox is available; any live flag or provider fails closed", () => {
		expect(selectPaymentMode({})).toEqual({ ok: true, value: "sandbox" });
		expect(
			selectPaymentMode({
				PAYMENTS_LIVE_ENABLED: "false",
				PAYMENT_PROVIDER: "sandbox",
			}),
		).toEqual({ ok: true, value: "sandbox" });
		for (const env of [
			{ PAYMENTS_LIVE_ENABLED: "true" },
			{ PAYMENTS_LIVE_ENABLED: "1" },
			{ PAYMENT_PROVIDER: "razorpay" },
		])
			expect(selectPaymentMode(env)).toEqual({
				ok: false,
				error: "live_payments_not_available",
			});
	});
});
