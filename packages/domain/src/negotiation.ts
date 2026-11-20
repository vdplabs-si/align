/**
 * Guarded negotiation (PRD §4.1, FR-04, W06): at most four alternating offers; the buyer's ceiling and the seller's
 * floor are private to their owner and the server. Anything sent to a party must come from `viewFor`, which is
 * built field by field so a private limit cannot leak through a spread. Error messages never contain amounts.
 */
import { type DomainError, fail } from "./errors";
import { type Paise, paise, toPositivePaise } from "./money";
import { ok, type Result } from "./result";

export const MAX_ROUNDS = 4;

export type Party = "buyer" | "seller";

export interface Actor {
	readonly party: Party;
	readonly userId: string;
}

export interface Offer {
	readonly round: number;
	readonly by: Party;
	readonly amount: Paise;
}

export type NegotiationStatus = "OPEN" | "AGREED" | "DECLINED";

export interface Negotiation {
	readonly tradeId: string;
	readonly buyerId: string;
	readonly sellerId: string;
	readonly listingPrice: Paise;
	/** PRIVATE to the buyer and the server. Never send to the seller, logs, analytics or AI prompts. */
	readonly buyerCeiling: Paise;
	/** PRIVATE to the seller and the server. Never send to the buyer, logs, analytics or AI prompts. */
	readonly sellerFloor: Paise;
	readonly offers: readonly Offer[];
	readonly status: NegotiationStatus;
	readonly agreedPrice?: Paise;
	readonly version: number;
}

/** What one party may see. Contains their own private limit and nothing of the counterparty's. */
export interface NegotiationView {
	readonly tradeId: string;
	readonly listingPrice: Paise;
	readonly offers: readonly Offer[];
	readonly status: NegotiationStatus;
	readonly agreedPrice?: Paise;
	readonly roundsUsed: number;
	readonly roundsLeft: number;
	readonly nextTurn: Party | null;
	readonly myPrivateLimit: Paise;
}

type NegotiationResult = Result<Negotiation, DomainError>;

export function openNegotiation(input: {
	tradeId: string;
	buyerId: string;
	sellerId: string;
	listingPrice: Paise;
	buyerCeiling: Paise;
	sellerFloor: Paise;
}): Negotiation {
	// Limits come from user input: validate at runtime (throws RangeError), never trust the Paise brand alone.
	for (const amount of [
		input.listingPrice,
		input.buyerCeiling,
		input.sellerFloor,
	])
		paise(amount);
	return { ...input, offers: [], status: "OPEN", version: 0 };
}

const isParty = (n: Negotiation, actor: Actor): boolean =>
	actor.userId === (actor.party === "buyer" ? n.buyerId : n.sellerId);

function nextTurn(n: Negotiation): Party | null {
	if (n.status !== "OPEN") return null;
	const last = n.offers.at(-1);
	if (last === undefined) return "buyer";
	return last.by === "buyer" ? "seller" : "buyer";
}

function guardOpenAndParty(
	n: Negotiation,
	actor: Actor,
): Result<true, DomainError> {
	if (n.status !== "OPEN")
		return fail(
			"INVALID_STATE",
			"negotiation_closed",
			"This negotiation is closed.",
		);
	if (!isParty(n, actor))
		return fail(
			"NOT_PARTY",
			"not_a_party",
			"Only the buyer and seller of this trade can act.",
		);
	return ok(true);
}

/** Your own limit, checked for the actor only. The message names your limit, never the counterparty's. */
function guardOwnLimit(
	n: Negotiation,
	party: Party,
	amount: Paise,
): Result<true, DomainError> {
	if (party === "buyer" && amount > n.buyerCeiling)
		return fail(
			"PRECONDITION_FAILED",
			"above_your_ceiling",
			"This amount is above the private maximum you set.",
		);
	if (party === "seller" && amount < n.sellerFloor)
		return fail(
			"PRECONDITION_FAILED",
			"below_your_floor",
			"This amount is below the private minimum you set.",
		);
	return ok(true);
}

export function submitOffer(
	n: Negotiation,
	actor: Actor,
	amount: Paise,
): NegotiationResult {
	const guard = guardOpenAndParty(n, actor);
	if (!guard.ok) return guard;
	if (n.offers.length >= MAX_ROUNDS)
		return fail(
			"LIMIT_EXCEEDED",
			"round_limit_reached",
			`All ${MAX_ROUNDS} rounds are used. Accept or decline the last offer.`,
			{ detail: { round: n.offers.length + 1 } },
		);
	if (nextTurn(n) !== actor.party)
		return fail(
			"INVALID_STATE",
			"not_your_turn",
			"Wait for the other party to respond.",
		);
	const valid = toPositivePaise(amount);
	if (!valid.ok) return valid;
	const limit = guardOwnLimit(n, actor.party, valid.value);
	if (!limit.ok) return limit;
	const offer: Offer = {
		round: n.offers.length + 1,
		by: actor.party,
		amount: valid.value,
	};
	return ok({ ...n, offers: [...n.offers, offer], version: n.version + 1 });
}

/** Accepts the counterparty's latest offer. */
export function acceptOffer(n: Negotiation, actor: Actor): NegotiationResult {
	const guard = guardOpenAndParty(n, actor);
	if (!guard.ok) return guard;
	const last = n.offers.at(-1);
	if (last === undefined || last.by === actor.party)
		return fail(
			"PRECONDITION_FAILED",
			"no_offer_to_accept",
			"There is no offer from the other party to accept.",
		);
	const limit = guardOwnLimit(n, actor.party, last.amount);
	if (!limit.ok) return limit;
	return ok({
		...n,
		status: "AGREED",
		agreedPrice: last.amount,
		version: n.version + 1,
	});
}

export function declineNegotiation(
	n: Negotiation,
	actor: Actor,
): NegotiationResult {
	const guard = guardOpenAndParty(n, actor);
	if (!guard.ok) return guard;
	return ok({ ...n, status: "DECLINED", version: n.version + 1 });
}

export function viewFor(n: Negotiation, party: Party): NegotiationView {
	return {
		tradeId: n.tradeId,
		listingPrice: n.listingPrice,
		offers: n.offers.map((o) => ({
			round: o.round,
			by: o.by,
			amount: o.amount,
		})),
		status: n.status,
		...(n.agreedPrice !== undefined ? { agreedPrice: n.agreedPrice } : {}),
		roundsUsed: n.offers.length,
		roundsLeft: Math.max(0, MAX_ROUNDS - n.offers.length),
		nextTurn: nextTurn(n),
		myPrivateLimit: party === "buyer" ? n.buyerCeiling : n.sellerFloor,
	};
}
