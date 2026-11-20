import {
	issueAuthorization,
	type PayoutAuthorization,
	type RefundAuthorization,
} from "../src/authorization";
import type { DomainError } from "../src/errors";
import type { Paise } from "../src/money";
import type { Result } from "../src/result";

/**
 * White-box helpers: mint authorizations directly so ledger tests don't depend on the order machine.
 * Application code can't do this; `issueAuthorization` is not exported from the package entry point.
 */
export const payoutAuth = (
	orderId: string,
	amount: Paise,
): PayoutAuthorization =>
	issueAuthorization({
		kind: "PAYOUT",
		orderId,
		amount,
		agreementHash: "h".repeat(64),
		inspectionSessionId: "insp-test",
		acceptedAt: 0,
	});

export const refundAuth = (
	orderId: string,
	amount: Paise,
): RefundAuthorization =>
	issueAuthorization({
		kind: "REFUND",
		orderId,
		amount,
		basis: "RETURN_CUSTODY",
	});

/** Unwraps an ok Result or fails the test with the domain error reason. */
export function must<T>(result: Result<T, DomainError>): T {
	if (!result.ok)
		throw new Error(
			`expected ok, got ${result.error.code}/${result.error.reason}: ${result.error.message}`,
		);
	return result.value;
}

/** Unwraps an error Result or fails the test. */
export function mustFail<T>(result: Result<T, DomainError>): DomainError {
	if (result.ok) throw new Error("expected an error result, got ok");
	return result.error;
}
