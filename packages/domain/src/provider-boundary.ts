/**
 * Payment-provider event boundary. Import ONLY from the provider-webhook module (`@align/domain/provider-boundary`);
 * it is not exported from `@align/domain`.
 *
 * `markVerified` is called after the webhook layer has (SECURITY.md "Money"):
 *   - checked the HMAC over the exact raw body in constant time, with a key id for rotation,
 *   - checked the signed timestamp is within tolerance,
 *   - inserted the provider event id into a durable inbox with a unique constraint and payload hash,
 *   - resolved the wallet and order from OUR stored provider reference, not the event's claims,
 *   - enforced currency INR and our merchant account.
 * It then validates the payload shape and amounts, freezes a copy and registers it. `applyProviderEvent` refuses any
 * event that did not pass through here, including objects cast with `as Verified<...>`.
 */
import { isPositivePaise, type Paise } from "./money";

export type ProviderEvent =
	| {
			readonly type: "TOPUP_CONFIRMED";
			readonly eventId: string;
			readonly providerTxnId: string;
			readonly amount: Paise;
	  }
	| {
			readonly type: "TOPUP_FAILED";
			readonly eventId: string;
			readonly providerTxnId: string;
	  }
	| {
			readonly type: "PAYOUT_CONFIRMED";
			readonly eventId: string;
			readonly orderId: string;
			readonly amount: Paise;
	  }
	| {
			readonly type: "PAYOUT_FAILED";
			readonly eventId: string;
			readonly orderId: string;
	  }
	| {
			readonly type: "REFUND_CONFIRMED";
			readonly eventId: string;
			readonly orderId: string;
			readonly amount: Paise;
	  }
	| {
			readonly type: "REFUND_FAILED";
			readonly eventId: string;
			readonly orderId: string;
	  };

declare const verifiedBrand: unique symbol;
export type Verified<T> = T & { readonly [verifiedBrand]: true };

const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const verified = new WeakSet<object>();

function assertValid(event: ProviderEvent): void {
	if (typeof event.eventId !== "string" || !ID.test(event.eventId))
		throw new TypeError("provider event: invalid eventId");
	const ref = "providerTxnId" in event ? event.providerTxnId : event.orderId;
	if (typeof ref !== "string" || !ID.test(ref))
		throw new TypeError("provider event: invalid reference id");
	if ("amount" in event && !isPositivePaise(event.amount))
		throw new RangeError(
			"provider event: amount must be positive integer paise",
		);
}

/** Validates, freezes and registers a provider event that the webhook layer has authenticated. Throws if malformed. */
export function markVerified<T extends ProviderEvent>(event: T): Verified<T> {
	assertValid(event);
	const frozen = Object.freeze({ ...event }) as Verified<T>;
	verified.add(frozen);
	return frozen;
}

export function isVerifiedEvent(value: unknown): boolean {
	return typeof value === "object" && value !== null && verified.has(value);
}
