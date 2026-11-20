/**
 * Negotiation and agreement service (W05–W07; FR-04, FR-05; AT-03, AT-04).
 *
 * The server holds both private limits. Every response goes through the domain's
 * `viewFor`, so the buyer never receives the seller's floor and the seller never receives
 * the buyer's ceiling. Audit entries and AI inputs are built from public offer data only.
 * Approval binds to one exact terms hash: a revision clears both approvals, and an
 * approval of an older hash is refused.
 */
import {
	type Agreement,
	type AgreementStatus,
	type AgreementTerms,
	acceptOffer,
	approveAgreement,
	type DomainError,
	declineNegotiation,
	draftAgreement,
	err,
	type Negotiation,
	type NegotiationView,
	ok,
	openNegotiation,
	type Paise,
	type Party,
	type Result,
	reviseAgreement,
	submitOffer,
	viewFor,
} from "@align/domain";
import { type AuditLog, auditActor } from "../audit/audit-log";
import { type Action, authorize, type Principal } from "../authz/policy";

export interface TradeRecord {
	readonly tradeId: string;
	readonly listingId: string;
	readonly negotiation: Negotiation;
	readonly agreement?: Agreement;
	/** Compare-and-swap version of the whole record. */
	readonly version: number;
}

export interface TradeRepository {
	load(tradeId: string): Promise<TradeRecord | undefined>;
	/** Saves only if the stored version still equals `expectedVersion` (-1: must not exist). */
	save(next: TradeRecord, expectedVersion: number): Promise<boolean>;
	all(): Promise<readonly TradeRecord[]>;
}

export class MemoryTradeRepository implements TradeRepository {
	private readonly rows = new Map<string, TradeRecord>();
	async load(tradeId: string) {
		return this.rows.get(tradeId);
	}
	async save(next: TradeRecord, expectedVersion: number) {
		if ((this.rows.get(next.tradeId)?.version ?? -1) !== expectedVersion)
			return false;
		this.rows.set(next.tradeId, next);
		return true;
	}
	async all() {
		return [...this.rows.values()];
	}
}

export type TradeError =
	| DomainError
	| {
			readonly code: "FORBIDDEN" | "NOT_FOUND" | "CONCURRENT_UPDATE";
			readonly reason: string;
	  };
type Out<T> = Promise<Result<T, TradeError>>;

export interface AgreementView {
	readonly version: number;
	readonly hash: string;
	readonly terms: AgreementTerms;
	readonly status: AgreementStatus;
	readonly approvedByMe: boolean;
	readonly approvedByOther: boolean;
}

/** What one party receives. Built only from `viewFor`, so it holds the caller's own limit and nothing else private. */
export interface TradeView {
	readonly tradeId: string;
	readonly listingId: string;
	readonly myRole: Party;
	readonly negotiation: NegotiationView;
	readonly agreement?: AgreementView;
}

/** Input for the A4 negotiation role: public offer history only, never either private limit. */
export interface NegotiationAiInput {
	readonly items: readonly { readonly id: string; readonly text: string }[];
}

export interface OpenTradeInput {
	readonly tradeId: string;
	readonly listingId: string;
	readonly sellerId: string;
	readonly listingPrice: Paise;
	/** Read by the server from the seller's private listing settings, never from the buyer's request. */
	readonly sellerFloor: Paise;
	readonly buyerCeiling: Paise;
}

const forbidden = (reason: string) =>
	err({ code: "FORBIDDEN" as const, reason });
const rupees = (p: number) => `Rs ${(p / 100).toLocaleString("en-IN")}`;

export class TradeService {
	private readonly now: () => number;
	constructor(
		private readonly deps: {
			readonly trades: TradeRepository;
			readonly audit: AuditLog;
			readonly clock?: () => number;
		},
	) {
		this.now = deps.clock ?? Date.now;
	}

	private audit(
		p: Principal,
		action: string,
		tradeId: string,
		allowed: boolean,
		reason?: string,
		detail?: Record<string, string | number | boolean>,
	) {
		this.deps.audit.record({
			at: this.now(),
			actor: auditActor(p),
			action,
			target: `trade:${tradeId}`,
			allowed,
			...(reason !== undefined ? { reason } : {}),
			...(detail !== undefined ? { detail } : {}),
		});
	}

	/** Authorizes the caller against THIS trade and resolves which party they are. */
	private async access(
		p: Principal,
		action: Action,
		tradeId: string,
	): Out<{ record: TradeRecord; party: Party; userId: string }> {
		const record = await this.deps.trades.load(tradeId);
		if (record === undefined)
			return err({ code: "NOT_FOUND", reason: "trade_not_found" });
		const n = record.negotiation;
		const decision = authorize(action, p, {
			buyerId: n.buyerId,
			sellerId: n.sellerId,
		});
		if (!decision.allowed || p.kind !== "user") {
			const why = decision.allowed ? "role_not_permitted" : decision.reason;
			this.audit(p, action, tradeId, false, why);
			return forbidden(why);
		}
		return ok({
			record,
			party: p.role === "buyer" ? "buyer" : "seller",
			userId: p.userId,
		});
	}

	private viewOf(record: TradeRecord, party: Party): TradeView {
		const a = record.agreement;
		const other: Party = party === "buyer" ? "seller" : "buyer";
		return {
			tradeId: record.tradeId,
			listingId: record.listingId,
			myRole: party,
			negotiation: viewFor(record.negotiation, party),
			...(a !== undefined
				? {
						agreement: {
							version: a.version,
							hash: a.hash,
							terms: a.terms,
							status: a.status,
							approvedByMe: a.approvals[party] === a.hash,
							approvedByOther: a.approvals[other] === a.hash,
						},
					}
				: {}),
		};
	}

	/** Applies a pure step to the record and writes it with compare-and-swap; retries on a lost race. */
	private async change(
		p: Principal,
		action: Action,
		tradeId: string,
		step: (
			r: TradeRecord,
			party: Party,
			userId: string,
		) => Result<TradeRecord, DomainError>,
		detail: (next: TradeRecord) => Record<string, string | number | boolean>,
	): Out<TradeView> {
		for (let attempt = 0; attempt < 3; attempt++) {
			const access = await this.access(p, action, tradeId);
			if (!access.ok) return access;
			const { record, party, userId } = access.value;
			const next = step(record, party, userId);
			if (!next.ok) {
				this.audit(p, action, tradeId, false, next.error.reason);
				return next;
			}
			const saved = { ...next.value, version: record.version + 1 };
			if (await this.deps.trades.save(saved, record.version)) {
				this.audit(p, action, tradeId, true, undefined, detail(saved));
				return ok(this.viewOf(saved, party));
			}
		}
		return err({ code: "CONCURRENT_UPDATE", reason: "retries_exhausted" });
	}

	async open(buyer: Principal, input: OpenTradeInput): Out<TradeView> {
		const refs = {
			buyerId: buyer.kind === "user" ? buyer.userId : "",
			sellerId: input.sellerId,
		};
		const decision = authorize("trade.offer", buyer, refs);
		if (!decision.allowed || buyer.kind !== "user" || buyer.role !== "buyer") {
			const why = decision.allowed ? "role_not_permitted" : decision.reason;
			this.audit(buyer, "trade.open", input.tradeId, false, why);
			return forbidden(why);
		}
		if (buyer.userId === input.sellerId) {
			this.audit(buyer, "trade.open", input.tradeId, false, "own_listing");
			return forbidden("own_listing");
		}
		let negotiation: Negotiation;
		try {
			negotiation = openNegotiation({
				tradeId: input.tradeId,
				buyerId: buyer.userId,
				sellerId: input.sellerId,
				listingPrice: input.listingPrice,
				buyerCeiling: input.buyerCeiling,
				sellerFloor: input.sellerFloor,
			});
		} catch {
			return err({
				code: "INVALID_AMOUNT",
				reason: "invalid_amount",
				message: "Enter a whole amount in rupees.",
			});
		}
		const record: TradeRecord = {
			tradeId: input.tradeId,
			listingId: input.listingId,
			negotiation,
			version: 0,
		};
		if (!(await this.deps.trades.save(record, -1)))
			return err({ code: "CONCURRENT_UPDATE", reason: "trade_exists" });
		this.audit(buyer, "trade.open", input.tradeId, true, undefined, {
			listingId: input.listingId,
		});
		return ok(this.viewOf(record, "buyer"));
	}

	async view(p: Principal, tradeId: string): Out<TradeView> {
		const access = await this.access(p, "trade.view", tradeId);
		if (!access.ok) return access;
		return ok(this.viewOf(access.value.record, access.value.party));
	}

	offer(p: Principal, tradeId: string, amount: Paise): Out<TradeView> {
		return this.change(
			p,
			"trade.offer",
			tradeId,
			(r, party, userId) => {
				const n = submitOffer(r.negotiation, { party, userId }, amount);
				return n.ok ? ok({ ...r, negotiation: n.value }) : n;
			},
			(next) => ({
				round: next.negotiation.offers.length,
				// Offer amounts are shared with both parties; private limits are never logged.
				amount: next.negotiation.offers.at(-1)?.amount ?? 0,
			}),
		);
	}

	acceptOffer(p: Principal, tradeId: string): Out<TradeView> {
		return this.change(
			p,
			"trade.offer",
			tradeId,
			(r, party, userId) => {
				const n = acceptOffer(r.negotiation, { party, userId });
				return n.ok ? ok({ ...r, negotiation: n.value }) : n;
			},
			(next) => ({ agreedPrice: next.negotiation.agreedPrice ?? 0 }),
		);
	}

	decline(p: Principal, tradeId: string): Out<TradeView> {
		return this.change(
			p,
			"trade.offer",
			tradeId,
			(r, party, userId) => {
				const n = declineNegotiation(r.negotiation, { party, userId });
				return n.ok ? ok({ ...r, negotiation: n.value }) : n;
			},
			() => ({ declined: true }),
		);
	}

	/** Drafts or revises the item promise. Any change makes a new version and clears both approvals. */
	proposeTerms(
		p: Principal,
		tradeId: string,
		terms: AgreementTerms,
	): Out<TradeView> {
		return this.change(
			p,
			"trade.agreement.propose",
			tradeId,
			(r) => {
				const next =
					r.agreement === undefined
						? draftAgreement(terms, r.negotiation)
						: reviseAgreement(r.agreement, terms, r.negotiation);
				return next.ok ? ok({ ...r, agreement: next.value }) : next;
			},
			(next) => ({
				agreementVersion: next.agreement?.version ?? 0,
				hash: next.agreement?.hash ?? "",
			}),
		);
	}

	/** Approves one exact version, named by its hash (AT-04). */
	approve(p: Principal, tradeId: string, hash: string): Out<TradeView> {
		return this.change(
			p,
			"trade.agreement.accept",
			tradeId,
			(r, party) => {
				if (r.agreement === undefined)
					return err({
						code: "INVALID_STATE",
						reason: "no_agreement_draft",
						message: "There are no terms to approve yet.",
					});
				const next = approveAgreement(r.agreement, party, hash);
				return next.ok ? ok({ ...r, agreement: next.value }) : next;
			},
			(next) => ({
				hash,
				status: next.agreement?.status ?? "PENDING",
			}),
		);
	}

	/** The frozen agreement, for placing the order. Server-internal: no principal. */
	async agreementFor(tradeId: string): Out<Agreement> {
		const record = await this.deps.trades.load(tradeId);
		if (record?.agreement?.status !== "AGREED")
			return err({
				code: "INVALID_STATE",
				reason: "agreement_not_frozen",
				message: "Both parties must approve the same terms first.",
			});
		return ok(record.agreement);
	}

	/** The A4 negotiation-coach input: listing price and offer history. Neither private limit is included. */
	async negotiationAiInput(
		p: Principal,
		tradeId: string,
	): Out<NegotiationAiInput> {
		const access = await this.access(p, "trade.view", tradeId);
		if (!access.ok) return access;
		const n = access.value.record.negotiation;
		return ok({
			items: [
				{
					id: "listing-price",
					text: `Listing price ${rupees(n.listingPrice)}`,
				},
				...n.offers.map((o) => ({
					id: `round-${o.round}`,
					text: `Round ${o.round}: ${o.by} offered ${rupees(o.amount)}`,
				})),
			],
		});
	}
}
