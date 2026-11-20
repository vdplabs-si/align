/**
 * Proof objects that let the ledger move locked funds. Only the order state machine mints them, on its verified
 * REQUEST_PAYOUT / REQUEST_REFUND transitions. `issueAuthorization` is deliberately NOT exported from the package
 * entry point (`@align/domain`), so application code can hold and pass an authorization but never create one.
 * A forged object literal of the same shape is rejected because it is not in the registry.
 */
import type { Paise } from "./money";

export interface PayoutAuthorization {
	readonly kind: "PAYOUT";
	readonly orderId: string;
	readonly amount: Paise;
	readonly agreementHash: string;
	readonly inspectionSessionId: string;
	readonly acceptedAt: number;
}

export interface RefundAuthorization {
	readonly kind: "REFUND";
	readonly orderId: string;
	readonly amount: Paise;
	readonly basis: "RETURN_CUSTODY" | "CANCELLED_BEFORE_DISPATCH";
}

const issued = new WeakSet<object>();

/** INTERNAL to the domain package. Returns a frozen, registered copy. */
export function issueAuthorization<
	T extends PayoutAuthorization | RefundAuthorization,
>(auth: T): T {
	const copy: T = { ...auth };
	Object.freeze(copy);
	issued.add(copy);
	return copy;
}

export function isIssuedAuthorization(value: unknown): boolean {
	return typeof value === "object" && value !== null && issued.has(value);
}
