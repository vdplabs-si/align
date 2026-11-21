/**
 * Money and text formatting for the UI. Amounts are integer paise everywhere; the UI
 * shows rupees and parses rupee input back to paise without floating-point drift.
 */

/** "Rs 43,500" or "Rs 43,500.50" from integer paise. */
export function rupees(paise: number): string {
	const sign = paise < 0 ? "-" : "";
	const abs = Math.abs(Math.trunc(paise));
	const whole = Math.floor(abs / 100).toLocaleString("en-IN");
	const fraction = abs % 100;
	return `${sign}Rs ${whole}${fraction === 0 ? "" : `.${String(fraction).padStart(2, "0")}`}`;
}

/**
 * Parses what a person types ("43500", "43,500", "Rs 43,500.5") into integer paise.
 * Returns null for anything else, including negative, zero or absurd amounts.
 */
export function parseRupees(text: string | null | undefined): number | null {
	if (typeof text !== "string") return null;
	const cleaned = text.replace(/rs\.?|₹|,|\s/gi, "");
	const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(cleaned);
	if (m === null) return null;
	const paise = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
	return paise > 0 ? paise : null;
}

/** Human time like "21 Nov, 14:05". */
export function when(ms: number): string {
	return new Date(ms).toLocaleString("en-IN", {
		day: "numeric",
		month: "short",
		hour: "2-digit",
		minute: "2-digit",
		hour12: false,
	});
}

/** Plain-language text for error reason codes; never echoes private values. */
const MESSAGES: Readonly<Record<string, string>> = {
	not_signed_in: "Sign in to do that.",
	sign_in_disabled:
		"Sandbox sign-in is off. Set SANDBOX_AUTH_ENABLED=true and SESSION_SECRET in apps/web/.env.local.",
	pin_not_configured:
		"No PIN is configured for this demo user (SANDBOX_DEMO_PINS).",
	wrong_pin: "That PIN is not right.",
	step_up_failed: "That PIN is not right. Nothing was accepted.",
	locked: "Too many wrong PINs. Try again in 15 minutes.",
	unknown_user: "Choose one of the demo users.",
	role_not_permitted: "Your role cannot do that.",
	not_related: "That belongs to someone else.",
	step_up_required: "Confirm your PIN again for this step.",
	invalid_amount: "Enter an amount in rupees, for example 43500.",
	round_limit_reached:
		"All 4 rounds are used. Accept or decline the last offer.",
	not_your_turn: "Wait for the other party to respond.",
	above_your_ceiling: "That is above the private maximum you set.",
	below_your_floor: "That is below the private minimum you set.",
	no_offer_to_accept: "There is no offer from the other party to accept.",
	negotiation_closed: "This negotiation is closed.",
	negotiation_not_agreed: "Agree on a price first.",
	stale_agreement_version:
		"The terms changed. Review the latest version and approve that one.",
	agreement_frozen: "The agreement is frozen and cannot change.",
	agreement_not_frozen: "Both of you must approve the same terms first.",
	no_agreement_draft: "The seller has not prepared the terms yet.",
	insufficient_funds: "Not enough available balance. Add funds first.",
	own_listing: "You cannot buy your own listing.",
	check_in_code_invalid: "That check-in code is not right.",
	agent_not_present: "The agent must still be at the door to accept.",
	attestation_required:
		"Tick the box to confirm you inspected the item with the agent.",
	session_expired: "The inspection window ended. Nothing was accepted.",
	invalid_transition: "That step is not possible in the current state.",
	order_not_contested:
		"This order is progressing normally; there is nothing to appeal yet.",
	reason_required: "Write a short reason (at least 10 characters).",
	case_resolved: "This case is already resolved.",
	settlement_state_mismatch:
		"Held for reconciliation by a person. Nothing was sent.",
	floor_above_price: "Your private minimum cannot be above the listing price.",
	photo_count: "Add 3 to 8 photos.",
	unconfirmed_ai_field:
		"Confirm or correct every AI suggestion before publishing.",
};

export function errorText(reason: string | undefined | null): string | null {
	if (!reason) return null;
	return (
		MESSAGES[reason] ??
		`That did not work (${reason.replace(/[^a-z0-9_]/gi, "")}).`
	);
}
