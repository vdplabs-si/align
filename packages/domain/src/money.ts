import { type DomainError, fail } from "./errors";
import { ok, type Result } from "./result";

declare const paiseBrand: unique symbol;

/**
 * A non-negative integer amount in paise (INR minor units). Never a float, never client-supplied for payouts.
 * The brand is compile-time only, so every exported money operation also validates at runtime: a value cast with
 * `as Paise` (or NaN from `Number(body.amount)`) is rejected, never trusted.
 */
export type Paise = number & { readonly [paiseBrand]: "Paise" };

export const isPaise = (value: unknown): value is Paise =>
	typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export const isPositivePaise = (value: unknown): value is Paise =>
	isPaise(value) && value > 0;

/** For trusted, literal amounts. Throws on programmer error. */
export function paise(value: number): Paise {
	if (!isPaise(value))
		throw new RangeError(
			`not a non-negative safe integer amount of paise: ${value}`,
		);
	return value;
}

/** For untrusted input: returns INVALID_AMOUNT instead of throwing. */
export function toPaise(value: unknown): Result<Paise, DomainError> {
	return isPaise(value)
		? ok(value)
		: fail(
				"INVALID_AMOUNT",
				"not_integer_paise",
				"Amount must be a whole, non-negative number of paise.",
			);
}

/** For untrusted amounts that must be greater than zero (top-ups, reservations, offers). */
export function toPositivePaise(value: unknown): Result<Paise, DomainError> {
	if (!isPaise(value)) return toPaise(value);
	return value > 0
		? ok(value)
		: fail(
				"INVALID_AMOUNT",
				"zero_amount",
				"Amount must be greater than zero.",
			);
}

export const ZERO_PAISE: Paise = paise(0);

const invalidOperand = () =>
	fail(
		"INVALID_AMOUNT",
		"not_integer_paise",
		"Amount must be a whole, non-negative number of paise.",
	);

export function addPaise(a: Paise, b: Paise): Result<Paise, DomainError> {
	if (!isPaise(a) || !isPaise(b)) return invalidOperand();
	return toPaise(a + b);
}

export function subPaise(a: Paise, b: Paise): Result<Paise, DomainError> {
	if (!isPaise(a) || !isPaise(b)) return invalidOperand();
	if (b > a)
		return fail(
			"INSUFFICIENT_FUNDS",
			"insufficient_funds",
			"Not enough available funds.",
			{
				detail: { shortfall: b - a },
			},
		);
	return ok((a - b) as Paise);
}

export function sumPaise(amounts: Iterable<Paise>): Paise {
	let total = 0;
	for (const amount of amounts) total += amount;
	return paise(total);
}
