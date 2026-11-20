/**
 * Buyer wallet mirror and per-order allocations (PRD §7.1, §12.1 WalletAccountMirror / FundingEvent / Reservation).
 *
 * The licensed payment partner holds the money and is authoritative. This is an auditable mirror:
 *  - balances change only on provider events that passed the provider boundary (`isVerifiedEvent`);
 *  - each event id applies at most once, and a different payload reusing an id is queued, never applied;
 *  - unknown, conflicting or mismatched events are recorded and queued for reconciliation, never guessed or dropped;
 *  - locked funds move only with an authorization minted by the order state machine;
 *  - every mutation is checked against the invariants (incl. money conservation) and discarded if it breaks one.
 */
import { createHash } from "node:crypto";
import { canonicalJson } from "./agreement";
import {
	isIssuedAuthorization,
	type PayoutAuthorization,
	type RefundAuthorization,
} from "./authorization";
import { type DomainError, fail } from "./errors";
import {
	addPaise,
	isPaise,
	isPositivePaise,
	type Paise,
	subPaise,
	sumPaise,
	toPositivePaise,
	ZERO_PAISE,
} from "./money";
import {
	isVerifiedEvent,
	type ProviderEvent,
	type Verified,
} from "./provider-boundary";
import { ok, type Result } from "./result";

export type AllocationStatus =
	| "LOCKED"
	| "PAYOUT_PENDING"
	| "SELLER_PAID"
	| "PAYOUT_EXCEPTION"
	| "REFUND_PENDING"
	| "REFUNDED"
	| "REFUND_EXCEPTION"
	| "RECONCILIATION_REQUIRED";

const TERMINAL: ReadonlySet<AllocationStatus> = new Set([
	"SELLER_PAID",
	"REFUNDED",
]);

export interface OrderAllocation {
	readonly orderId: string;
	/** prior_order_locked in PRD §7.1 */
	readonly locked: Paise;
	readonly status: AllocationStatus;
	readonly payoutRequested: boolean;
	readonly refundRequested: boolean;
	/** provider-confirmed */
	readonly sellerPaid: Paise;
	/** provider-confirmed */
	readonly refundConfirmed: Paise;
}

export type ReconciliationReason =
	| "topup_amount_mismatch"
	| "topup_conflict"
	| "payout_amount_mismatch"
	| "refund_amount_mismatch"
	| "settlement_conflict"
	| "event_id_reused"
	| "unknown_reference";

export interface ReconciliationItem {
	readonly reason: ReconciliationReason;
	readonly eventId: string;
	readonly orderId?: string;
	readonly providerTxnId?: string;
	readonly expected?: Paise;
	readonly actual?: Paise;
}

export interface WalletMirror {
	readonly walletId: string;
	/** Incremented on every mutation; storage applies writes with compare-and-swap on this value. */
	readonly version: number;
	readonly available: Paise;
	/** Sum of provider-confirmed top-ups ever credited; anchors the conservation invariant. */
	readonly creditedTotal: Paise;
	readonly pendingTopups: Readonly<Record<string, Paise>>;
	/** Top-ups whose confirmation disagreed with the request; only an operator resolution may credit them. */
	readonly reconcilingTopups: Readonly<Record<string, Paise>>;
	readonly closedTopupTxnIds: readonly string[];
	readonly allocations: Readonly<Record<string, OrderAllocation>>;
	/** Provider event id -> SHA-256 fingerprint of the applied payload. */
	readonly appliedEvents: Readonly<Record<string, string>>;
	readonly reconciliationQueue: readonly ReconciliationItem[];
}

export interface WalletSummary {
	readonly available: Paise;
	readonly locked: Paise;
	readonly pendingTopup: Paise;
	readonly pendingRefund: Paise;
}

export interface ApplyOutcome {
	readonly wallet: WalletMirror;
	/** True when this exact event was already applied; the wallet is returned unchanged. */
	readonly duplicate: boolean;
}

type LedgerResult<T> = Result<T, DomainError>;

export function openWallet(walletId: string): WalletMirror {
	return {
		walletId,
		version: 0,
		available: ZERO_PAISE,
		creditedTotal: ZERO_PAISE,
		pendingTopups: {},
		reconcilingTopups: {},
		closedTopupTxnIds: [],
		allocations: {},
		appliedEvents: {},
		reconciliationQueue: [],
	};
}

/** Own-property lookup: ids such as "toString" or "constructor" must never resolve through Object.prototype. */
const own = <V>(
	record: Readonly<Record<string, V>>,
	key: string,
): V | undefined => (Object.hasOwn(record, key) ? record[key] : undefined);

const bump = (
	w: WalletMirror,
	patch: Partial<Omit<WalletMirror, "version">>,
): WalletMirror => ({ ...w, ...patch, version: w.version + 1 });

const withAllocation = (
	w: WalletMirror,
	a: OrderAllocation,
): Readonly<Record<string, OrderAllocation>> => ({
	...w.allocations,
	[a.orderId]: a,
});

const withoutKey = <V>(
	record: Readonly<Record<string, V>>,
	key: string,
): Readonly<Record<string, V>> =>
	Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));

const unknownOrder = (orderId: string) =>
	fail(
		"PRECONDITION_FAILED",
		"unknown_order",
		`No funds are reserved for order ${orderId}.`,
	);

/** Every mutation goes through here: a state that breaks an invariant is discarded and escalated. */
function commit(next: WalletMirror): LedgerResult<WalletMirror> {
	const violations = checkWalletInvariants(next);
	if (violations.length > 0)
		return fail(
			"INVARIANT_VIOLATION",
			"invariant_violation",
			"This change would break a balance invariant and was discarded.",
			{ alert: "operations", detail: { actual: violations.join(",") } },
		);
	return ok(next);
}

const fingerprint = (event: ProviderEvent): string =>
	createHash("sha256").update(canonicalJson(event)).digest("hex");

/** Creates a provider top-up intent. The amount is not spendable until the provider confirms it. */
export function requestTopup(
	w: WalletMirror,
	providerTxnId: string,
	amount: Paise,
): LedgerResult<WalletMirror> {
	const valid = toPositivePaise(amount);
	if (!valid.ok) return valid;
	if (
		own(w.pendingTopups, providerTxnId) !== undefined ||
		own(w.reconcilingTopups, providerTxnId) !== undefined ||
		w.closedTopupTxnIds.includes(providerTxnId)
	)
		return fail(
			"DUPLICATE",
			"duplicate_topup",
			"This top-up was already requested.",
		);
	return commit(
		bump(w, {
			pendingTopups: { ...w.pendingTopups, [providerTxnId]: valid.value },
		}),
	);
}

/** Atomically moves the exact order total from available to locked (D-03, FR-07). */
export function reserve(
	w: WalletMirror,
	orderId: string,
	amount: Paise,
): LedgerResult<WalletMirror> {
	const valid = toPositivePaise(amount);
	if (!valid.ok) return valid;
	if (own(w.allocations, orderId) !== undefined)
		return fail(
			"DUPLICATE",
			"already_reserved",
			"Funds are already reserved for this order.",
		);
	const available = subPaise(w.available, valid.value);
	if (!available.ok) return available;
	const allocation: OrderAllocation = {
		orderId,
		locked: valid.value,
		status: "LOCKED",
		payoutRequested: false,
		refundRequested: false,
		sellerPaid: ZERO_PAISE,
		refundConfirmed: ZERO_PAISE,
	};
	return commit(
		bump(w, {
			available: available.value,
			allocations: withAllocation(w, allocation),
		}),
	);
}

/** Requests the partner release of locked funds. Needs the authorization minted by a verified buyer acceptance. */
export function requestPayout(
	w: WalletMirror,
	auth: PayoutAuthorization,
): LedgerResult<WalletMirror> {
	if (!isIssuedAuthorization(auth) || auth.kind !== "PAYOUT")
		return fail(
			"FORBIDDEN",
			"unauthorized_payout",
			"Payout needs an authorization from a verified buyer acceptance.",
			{ alert: "operations" },
		);
	const a = own(w.allocations, auth.orderId);
	if (a === undefined) return unknownOrder(auth.orderId);
	if (auth.amount !== a.locked)
		return fail(
			"INVARIANT_VIOLATION",
			"authorization_amount_mismatch",
			"The authorization does not match the locked amount.",
			{ alert: "operations" },
		);
	if (a.refundRequested)
		return fail(
			"INVARIANT_VIOLATION",
			"refund_already_requested",
			"A refund is already in progress for this order.",
			{ alert: "operations" },
		);
	if (a.status !== "LOCKED")
		return fail(
			"INVALID_STATE",
			"not_locked",
			`Payout cannot be requested from ${a.status}.`,
		);
	return commit(
		bump(w, {
			allocations: withAllocation(w, {
				...a,
				status: "PAYOUT_PENDING",
				payoutRequested: true,
			}),
		}),
	);
}

/** Requests a refund of locked funds. Needs the authorization minted by a verified return or cancellation. */
export function requestRefund(
	w: WalletMirror,
	auth: RefundAuthorization,
): LedgerResult<WalletMirror> {
	if (!isIssuedAuthorization(auth) || auth.kind !== "REFUND")
		return fail(
			"FORBIDDEN",
			"unauthorized_refund",
			"A refund needs an authorization from a verified return or cancellation.",
			{ alert: "operations" },
		);
	const a = own(w.allocations, auth.orderId);
	if (a === undefined) return unknownOrder(auth.orderId);
	if (auth.amount !== a.locked)
		return fail(
			"INVARIANT_VIOLATION",
			"authorization_amount_mismatch",
			"The authorization does not match the locked amount.",
			{ alert: "operations" },
		);
	if (a.payoutRequested)
		return fail(
			"INVARIANT_VIOLATION",
			"payout_already_requested",
			"A seller payout is already in progress for this order.",
			{ alert: "operations" },
		);
	if (a.status !== "LOCKED")
		return fail(
			"INVALID_STATE",
			"not_locked",
			`Refund cannot be requested from ${a.status}.`,
		);
	return commit(
		bump(w, {
			allocations: withAllocation(w, {
				...a,
				status: "REFUND_PENDING",
				refundRequested: true,
			}),
		}),
	);
}

/** Applies one provider event that passed the provider boundary, exactly once. */
export function applyProviderEvent(
	w: WalletMirror,
	event: Verified<ProviderEvent>,
): LedgerResult<ApplyOutcome> {
	if (!isVerifiedEvent(event))
		return fail(
			"FORBIDDEN",
			"unverified_provider_event",
			"Provider events must pass the provider boundary.",
			{ alert: "operations" },
		);
	const fp = fingerprint(event);
	const outcome = (next: WalletMirror): LedgerResult<ApplyOutcome> => {
		const committed = commit(next);
		return committed.ok
			? ok({ wallet: committed.value, duplicate: false })
			: committed;
	};

	const seen = own(w.appliedEvents, event.eventId);
	if (seen === fp) return ok({ wallet: w, duplicate: true });
	if (seen !== undefined)
		return outcome(
			bump(w, {
				reconciliationQueue: [
					...w.reconciliationQueue,
					{ reason: "event_id_reused", eventId: event.eventId },
				],
			}),
		);

	const appliedEvents = { ...w.appliedEvents, [event.eventId]: fp };
	const queue = (
		item: ReconciliationItem,
		patch: Partial<Omit<WalletMirror, "version">> = {},
	) =>
		outcome(
			bump(w, {
				...patch,
				appliedEvents,
				reconciliationQueue: [...w.reconciliationQueue, item],
			}),
		);
	const done = (patch: Partial<Omit<WalletMirror, "version">>) =>
		outcome(bump(w, { ...patch, appliedEvents }));

	switch (event.type) {
		case "TOPUP_CONFIRMED":
		case "TOPUP_FAILED": {
			const txn = event.providerTxnId;
			const pending = own(w.pendingTopups, txn);
			if (pending === undefined) {
				const known =
					own(w.reconcilingTopups, txn) !== undefined ||
					w.closedTopupTxnIds.includes(txn);
				return queue({
					reason: known ? "topup_conflict" : "unknown_reference",
					eventId: event.eventId,
					providerTxnId: txn,
				});
			}
			const pendingTopups = withoutKey(w.pendingTopups, txn);
			if (event.type === "TOPUP_FAILED")
				return done({
					pendingTopups,
					closedTopupTxnIds: [...w.closedTopupTxnIds, txn],
				});
			if (event.amount !== pending)
				return queue(
					{
						reason: "topup_amount_mismatch",
						eventId: event.eventId,
						providerTxnId: txn,
						expected: pending,
						actual: event.amount,
					},
					{
						pendingTopups,
						reconcilingTopups: { ...w.reconcilingTopups, [txn]: pending },
					},
				);
			const available = addPaise(w.available, event.amount);
			const credited = addPaise(w.creditedTotal, event.amount);
			if (!available.ok) return available;
			if (!credited.ok) return credited;
			return done({
				available: available.value,
				creditedTotal: credited.value,
				pendingTopups,
				closedTopupTxnIds: [...w.closedTopupTxnIds, txn],
			});
		}
		case "PAYOUT_CONFIRMED":
		case "PAYOUT_FAILED":
		case "REFUND_CONFIRMED":
		case "REFUND_FAILED": {
			const a = own(w.allocations, event.orderId);
			if (a === undefined)
				return queue({
					reason: "unknown_reference",
					eventId: event.eventId,
					orderId: event.orderId,
				});
			const isPayout =
				event.type === "PAYOUT_CONFIRMED" || event.type === "PAYOUT_FAILED";
			const hold = {
				allocations: withAllocation(w, {
					...a,
					status: "RECONCILIATION_REQUIRED",
				}),
			};
			if (a.status !== (isPayout ? "PAYOUT_PENDING" : "REFUND_PENDING"))
				// A settled allocation keeps its terminal status; anything still open is held for reconciliation.
				return queue(
					{
						reason: "settlement_conflict",
						eventId: event.eventId,
						orderId: a.orderId,
					},
					TERMINAL.has(a.status) ? {} : hold,
				);
			if (event.type === "PAYOUT_FAILED")
				return done({
					allocations: withAllocation(w, { ...a, status: "PAYOUT_EXCEPTION" }),
				});
			if (event.type === "REFUND_FAILED")
				return done({
					allocations: withAllocation(w, { ...a, status: "REFUND_EXCEPTION" }),
				});
			if (event.amount !== a.locked)
				return queue(
					{
						reason: isPayout
							? "payout_amount_mismatch"
							: "refund_amount_mismatch",
						eventId: event.eventId,
						orderId: a.orderId,
						expected: a.locked,
						actual: event.amount,
					},
					hold,
				);
			if (event.type === "PAYOUT_CONFIRMED")
				return done({
					allocations: withAllocation(w, {
						...a,
						status: "SELLER_PAID",
						sellerPaid: event.amount,
					}),
				});
			// Prototype refund destination: back to the wallet's available balance (PRD §16 open decision).
			const available = addPaise(w.available, event.amount);
			if (!available.ok) return available;
			return done({
				available: available.value,
				allocations: withAllocation(w, {
					...a,
					status: "REFUNDED",
					refundConfirmed: event.amount,
				}),
			});
		}
	}
}

const LOCKED_STATUSES: ReadonlySet<AllocationStatus> = new Set([
	"LOCKED",
	"PAYOUT_PENDING",
	"PAYOUT_EXCEPTION",
	"RECONCILIATION_REQUIRED",
]);
const REFUND_STATUSES: ReadonlySet<AllocationStatus> = new Set([
	"REFUND_PENDING",
	"REFUND_EXCEPTION",
]);

/** The buyer-facing money view: available / locked / pending top-up / pending refund (PRD §11.3 locked-funds strip). */
export function walletSummary(w: WalletMirror): WalletSummary {
	const allocations = Object.values(w.allocations);
	return {
		available: w.available,
		locked: sumPaise(
			allocations
				.filter((a) => LOCKED_STATUSES.has(a.status))
				.map((a) => a.locked),
		),
		pendingTopup: sumPaise([
			...Object.values(w.pendingTopups),
			...Object.values(w.reconcilingTopups),
		]),
		pendingRefund: sumPaise(
			allocations
				.filter((a) => REFUND_STATUSES.has(a.status))
				.map((a) => a.locked),
		),
	};
}

/** PRD §7.1 per-order invariants. Returns violation codes; an empty array means the allocation is consistent. */
export function checkAllocationInvariants(a: OrderAllocation): string[] {
	const violations: string[] = [];
	if (!isPositivePaise(a.locked))
		violations.push("locked_not_positive_integer");
	if (!isPaise(a.sellerPaid) || !isPaise(a.refundConfirmed))
		violations.push("amounts_not_integer");
	if (a.sellerPaid > a.locked) violations.push("seller_paid_exceeds_locked");
	if (a.refundConfirmed > a.locked) violations.push("refund_exceeds_locked");
	if (a.sellerPaid > 0 && a.refundConfirmed > 0)
		violations.push("refund_confirmed_and_payout_both_present");
	if (a.sellerPaid + a.refundConfirmed > a.locked)
		violations.push("paid_plus_refunded_exceeds_locked");
	if (a.payoutRequested && a.refundRequested)
		violations.push("payout_and_refund_both_requested");
	const paidMismatch =
		a.status === "SELLER_PAID" ? a.sellerPaid !== a.locked : a.sellerPaid > 0;
	const refundMismatch =
		a.status === "REFUNDED"
			? a.refundConfirmed !== a.locked
			: a.refundConfirmed > 0;
	if (paidMismatch || refundMismatch) violations.push("status_amount_mismatch");
	return violations;
}

/** Wallet-wide invariants, including conservation: credited = available + every non-refunded locked amount. */
export function checkWalletInvariants(w: WalletMirror): string[] {
	const violations: string[] = [];
	if (!isPaise(w.available))
		violations.push("available_not_non_negative_integer");
	if (!isPaise(w.creditedTotal))
		violations.push("credited_not_non_negative_integer");
	if (
		![
			...Object.values(w.pendingTopups),
			...Object.values(w.reconcilingTopups),
		].every(isPositivePaise)
	)
		violations.push("pending_topup_invalid");
	const allocations = Object.values(w.allocations);
	for (const a of allocations)
		for (const v of checkAllocationInvariants(a))
			violations.push(`${a.orderId}:${v}`);
	const held = allocations
		.filter((a) => a.status !== "REFUNDED")
		.reduce((total, a) => total + a.locked, 0);
	if (w.creditedTotal !== w.available + held)
		violations.push("money_not_conserved");
	return violations;
}
