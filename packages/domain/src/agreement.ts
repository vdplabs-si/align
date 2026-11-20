/**
 * Frozen agreement (PRD §6.1 step 3, D-07, FR-05, W07). Buyer, seller and agent compare against one immutable
 * terms snapshot identified by a canonical SHA-256 hash. Any change creates a new version and clears approvals;
 * the agreement is AGREED only when both parties approved the current hash, and is frozen from then on.
 */
import { createHash } from "node:crypto";
import { type DomainError, fail } from "./errors";
import type { Paise } from "./money";
import type { Negotiation, Party } from "./negotiation";
import { ok, type Result } from "./result";

/** How a requirement is checked at the doorstep. `unverified` marks a claim with no reliable doorstep test (§3 rule 8). */
export type InspectionMethod =
	| "visual"
	| "functional_test"
	| "count_items"
	| "document"
	| "unverified";

export interface InspectionCheck {
	readonly id: string;
	readonly requirement: string;
	readonly method: InspectionMethod;
}

export interface AgreementTerms {
	readonly tradeId: string;
	/** Immutable published listing version the promise is based on. */
	readonly listingVersion: string;
	readonly item: {
		readonly title: string;
		readonly identity: string;
		readonly condition: string;
		readonly color?: string;
	};
	readonly price: Paise;
	readonly accessories: readonly string[];
	readonly exclusions: readonly string[];
	readonly inspectionChecklist: readonly InspectionCheck[];
	/** Opaque evidence ids, never paths or URLs. */
	readonly evidenceRefs: readonly string[];
	/** Whether this order/carrier allows rejection and immediate handback at the doorstep (D-05). */
	readonly doorstepRejectionEligible: boolean;
	readonly deliveryCity: string;
}

export type AgreementStatus = "PENDING" | "AGREED";

export interface Agreement {
	readonly tradeId: string;
	readonly version: number;
	readonly terms: AgreementTerms;
	readonly hash: string;
	/** Party -> the hash that party approved. */
	readonly approvals: Readonly<Partial<Record<Party, string>>>;
	readonly status: AgreementStatus;
}

type AgreementResult = Result<Agreement, DomainError>;

/** Deterministic JSON: object keys sorted at every depth, array order kept, undefined properties dropped. */
export function canonicalJson(value: unknown): string {
	if (Array.isArray(value))
		return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
	if (value !== null && typeof value === "object") {
		const entries = Object.entries(value)
			.filter(([, v]) => v !== undefined)
			.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
		return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
	}
	return JSON.stringify(value);
}

export function hashTerms(terms: AgreementTerms): string {
	return createHash("sha256").update(canonicalJson(terms)).digest("hex");
}

function validateTerms(
	terms: AgreementTerms,
	negotiation: Negotiation,
): Result<true, DomainError> {
	if (negotiation.status !== "AGREED")
		return fail(
			"INVALID_STATE",
			"negotiation_not_agreed",
			"Both parties must agree on a price first.",
		);
	if (terms.tradeId !== negotiation.tradeId)
		return fail(
			"PRECONDITION_FAILED",
			"trade_mismatch",
			"These terms belong to a different trade.",
		);
	if (terms.price !== negotiation.agreedPrice)
		return fail(
			"PRECONDITION_FAILED",
			"price_differs_from_agreed",
			"The price must equal the negotiated price.",
		);
	if (terms.inspectionChecklist.length === 0)
		return fail(
			"PRECONDITION_FAILED",
			"empty_checklist",
			"Add at least one doorstep inspection check.",
		);
	const ids = terms.inspectionChecklist.map((c) => c.id);
	if (new Set(ids).size !== ids.length)
		return fail(
			"PRECONDITION_FAILED",
			"duplicate_requirement_id",
			"Each inspection check needs a unique id.",
		);
	return ok(true);
}

export function draftAgreement(
	terms: AgreementTerms,
	negotiation: Negotiation,
): AgreementResult {
	const valid = validateTerms(terms, negotiation);
	if (!valid.ok) return valid;
	return ok({
		tradeId: terms.tradeId,
		version: 1,
		terms,
		hash: hashTerms(terms),
		approvals: {},
		status: "PENDING",
	});
}

/** Replaces the terms with a new version. Clears all approvals. Rejected once the agreement is frozen. */
export function reviseAgreement(
	a: Agreement,
	terms: AgreementTerms,
	negotiation: Negotiation,
): AgreementResult {
	if (a.status === "AGREED")
		return fail(
			"INVALID_STATE",
			"agreement_frozen",
			"The agreement is frozen.",
		);
	if (terms.tradeId !== a.tradeId)
		return fail(
			"PRECONDITION_FAILED",
			"trade_mismatch",
			"These terms belong to a different trade.",
		);
	const valid = validateTerms(terms, negotiation);
	if (!valid.ok) return valid;
	const hash = hashTerms(terms);
	if (hash === a.hash) return ok(a);
	return ok({
		...a,
		version: a.version + 1,
		terms,
		hash,
		approvals: {},
		status: "PENDING",
	});
}

/** A party approves one exact version, identified by its hash. */
export function approveAgreement(
	a: Agreement,
	party: Party,
	hash: string,
): AgreementResult {
	if (a.status === "AGREED")
		return fail(
			"INVALID_STATE",
			"agreement_frozen",
			"The agreement is frozen.",
		);
	if (hash !== a.hash)
		return fail(
			"STALE_VERSION",
			"stale_agreement_version",
			"These terms changed. Review the latest version.",
			{
				detail: { expected: a.hash, actual: hash },
			},
		);
	const approvals = { ...a.approvals, [party]: hash };
	const both = approvals.buyer === a.hash && approvals.seller === a.hash;
	return ok({ ...a, approvals, status: both ? "AGREED" : "PENDING" });
}
