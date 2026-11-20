/**
 * Payment provider selection and the sandbox provider (FR-06, FR-21, PRD §4.3 [GATE]).
 *
 * Live payments are not available in this prototype: no live adapter exists, and the
 * switch fails closed. The sandbox provider never moves money. Its confirmations arrive
 * only as signed webhooks, exactly like a real partner's, and a browser redirect after
 * "payment" never changes a balance (AT-05).
 */
import { err, ok, type Result } from "@align/domain";
import { signWebhook } from "./webhook";

export type PaymentMode = "sandbox";
export type ModeError = "live_payments_not_available";

/** Fails closed: anything other than an explicit, unset or "false" flag still yields sandbox or an error. */
export function selectPaymentMode(env: {
	readonly PAYMENTS_LIVE_ENABLED?: string | undefined;
	readonly PAYMENT_PROVIDER?: string | undefined;
}): Result<PaymentMode, ModeError> {
	const live =
		env.PAYMENTS_LIVE_ENABLED !== undefined &&
		env.PAYMENTS_LIVE_ENABLED !== "false";
	if (live || (env.PAYMENT_PROVIDER ?? "sandbox") !== "sandbox")
		return err("live_payments_not_available");
	return ok("sandbox");
}

/** What a browser redirect back from a payment page means: nothing about money. */
export function interpretPaymentRedirect(
	_query: Readonly<Record<string, string>>,
): "awaiting_provider_confirmation" {
	return "awaiting_provider_confirmation";
}

export interface SignedWebhook {
	readonly rawBody: string;
	readonly signature: string;
}

export class SandboxPaymentProvider {
	private counter = 0;

	constructor(
		private readonly merchantAccount: string,
		private readonly keyId: string,
		private readonly secret: string,
	) {}

	/** A top-up intent: returns the provider transaction id the wallet records as pending. */
	createTopupIntent(): string {
		this.counter += 1;
		return `sbx-txn-${this.counter}-${crypto.randomUUID().slice(0, 8)}`;
	}

	/** Simulates the partner's callback (the only way a sandbox confirmation enters the app). */
	async webhook(
		type:
			| "TOPUP_CONFIRMED"
			| "TOPUP_FAILED"
			| "PAYOUT_CONFIRMED"
			| "PAYOUT_FAILED"
			| "REFUND_CONFIRMED"
			| "REFUND_FAILED",
		reference: string,
		amount: number | undefined,
		nowMs: number,
		eventId = `sbx-evt-${crypto.randomUUID()}`,
	): Promise<SignedWebhook> {
		const body = {
			id: eventId,
			type,
			account: this.merchantAccount,
			currency: "INR",
			reference,
			...(amount !== undefined ? { amount } : {}),
		};
		const rawBody = JSON.stringify(body);
		return {
			rawBody,
			signature: await signWebhook(rawBody, this.keyId, this.secret, nowMs),
		};
	}
}
