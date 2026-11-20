import { err, type Result } from "./result";

export type DomainErrorCode =
	| "FORBIDDEN"
	| "NOT_PARTY"
	| "INVALID_STATE"
	| "PRECONDITION_FAILED"
	| "CONFLICT"
	| "LIMIT_EXCEEDED"
	| "INSUFFICIENT_FUNDS"
	| "DUPLICATE"
	| "INVALID_AMOUNT"
	| "INVARIANT_VIOLATION"
	| "STALE_VERSION";

export interface DomainErrorDetail {
	readonly shortfall?: number;
	readonly round?: number;
	readonly expected?: string;
	readonly actual?: string;
}

/**
 * `reason` is a stable machine-readable code for APIs, tests and audit logs.
 * `message` is safe to show the acting user: it never contains a counterparty's private limits.
 */
export interface DomainError {
	readonly code: DomainErrorCode;
	readonly reason: string;
	readonly message: string;
	/** Set when the attempt itself must be escalated to the operations queue (PRD §13 incident handling). */
	readonly alert?: "operations";
	readonly detail?: DomainErrorDetail;
}

export function fail(
	code: DomainErrorCode,
	reason: string,
	message: string,
	extra: { alert?: "operations"; detail?: DomainErrorDetail } = {},
): Result<never, DomainError> {
	return err({ code, reason, message, ...extra });
}
