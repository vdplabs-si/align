/**
 * Web-side client for the stateless AI role service (D-06, FR-18, AT-18).
 *
 * AI output is advice to show, never a decision. This client re-validates the response
 * on our server: anything other than a well-formed, confident envelope for the role and
 * agreement version we asked about becomes the human path. It returns a value only; it
 * has no access to orders, wallets or the settlement service, and the buyer's accept and
 * return actions never wait for it.
 */
import type { Provenance } from "../settlement/labels";

export const AI_ROLES = [
	"buyer_intent",
	"listing_vision",
	"scam_risk",
	"negotiation",
	"receipt_extraction",
	"arrival_compare",
	"return_triage",
	"settlement_explain",
] as const;
export type AiRole = (typeof AI_ROLES)[number];

export const CONFIDENCE_HUMAN_THRESHOLD = 0.6;

export type FindingResult = "matched" | "mismatch" | "unmet" | "unverified";

export interface AdviceFinding {
	readonly requirementId: string;
	readonly result: FindingResult;
	readonly evidenceRefs: readonly string[];
	readonly reason: string;
}

export type HumanPathReason =
	| "low_confidence"
	| "untrusted_instruction_detected"
	| "unevidenced_claim"
	| "human_review"
	| "service_unavailable"
	| "invalid_response"
	| "version_mismatch";

export type AdviceOutcome =
	| {
			readonly kind: "advice";
			readonly provenance: Extract<Provenance, "AI-inferred">;
			readonly findings: readonly AdviceFinding[];
			readonly summary: string;
			readonly confidence: number;
			readonly modelId: string;
			readonly promptVersion: string;
	  }
	| {
			readonly kind: "human_path";
			readonly provenance: Extract<Provenance, "AI-inferred">;
			readonly reason: HumanPathReason;
			/** Findings the service still returned (already downgraded), shown as unverified hints. */
			readonly findings: readonly AdviceFinding[];
	  };

const RESULTS: ReadonlySet<string> = new Set([
	"matched",
	"mismatch",
	"unmet",
	"unverified",
]);
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;

const isObject = (v: unknown): v is Record<string, unknown> =>
	typeof v === "object" && v !== null && !Array.isArray(v);

/** The fields we read from a response; everything is unknown until checked. */
interface RawBody {
	readonly status?: unknown;
	readonly reasons?: unknown;
	readonly envelope?: unknown;
	readonly model_id?: unknown;
}
interface RawEnvelope {
	readonly role?: unknown;
	readonly agreement_version?: unknown;
	readonly findings?: unknown;
	readonly summary?: unknown;
	readonly confidence?: unknown;
	readonly prompt_version?: unknown;
}

function parseFindings(raw: unknown): AdviceFinding[] | null {
	if (!Array.isArray(raw) || raw.length > 200) return null;
	const out: AdviceFinding[] = [];
	for (const f of raw) {
		if (!isObject(f)) return null;
		const { requirement_id: id, result, evidence_refs: refs, reason } = f;
		if (typeof id !== "string" || !ID.test(id)) return null;
		if (typeof result !== "string" || !RESULTS.has(result)) return null;
		if (
			!Array.isArray(refs) ||
			!refs.every((r) => typeof r === "string" && ID.test(r))
		)
			return null;
		if (typeof reason !== "string" || reason.length > 280) return null;
		out.push({
			requirementId: id,
			result: result as FindingResult,
			evidenceRefs: refs as string[],
			reason,
		});
	}
	return out;
}

const human = (
	reason: HumanPathReason,
	findings: readonly AdviceFinding[] = [],
): AdviceOutcome => ({
	kind: "human_path",
	provenance: "AI-inferred",
	reason,
	// On the human path nothing counts as matched: show every hint as unverified.
	findings: findings.map((f) =>
		f.result === "matched" ? { ...f, result: "unverified" } : f,
	),
});

/** Validates one AI service response against what we asked for. Never throws. */
export function interpretAiResponse(
	body: unknown,
	asked: { role: AiRole; agreementVersion: string },
): AdviceOutcome {
	if (!isObject(body)) return human("invalid_response");
	const raw: RawBody = body;
	const { status, reasons, envelope } = raw;
	if (status !== "ok" && status !== "human_review")
		return human("invalid_response");
	const why = Array.isArray(reasons)
		? reasons.filter((r) => typeof r === "string")
		: [];

	let findings: AdviceFinding[] = [];
	let env: RawEnvelope | null = null;
	if (envelope !== null && envelope !== undefined) {
		if (!isObject(envelope)) return human("invalid_response");
		const e: RawEnvelope = envelope;
		const parsed = parseFindings(e.findings);
		if (parsed === null) return human("invalid_response");
		if (e.role !== asked.role || e.agreement_version !== asked.agreementVersion)
			return human("version_mismatch");
		findings = parsed;
		env = e;
	}

	if (status === "human_review") {
		for (const r of [
			"untrusted_instruction_detected",
			"low_confidence",
			"unevidenced_claim",
		] as const)
			if (why.includes(r)) return human(r, findings);
		return human("human_review", findings);
	}
	if (env === null) return human("invalid_response");
	const confidence = env.confidence;
	if (typeof confidence !== "number" || !(confidence >= 0 && confidence <= 1))
		return human("invalid_response");
	if (confidence < CONFIDENCE_HUMAN_THRESHOLD)
		return human("low_confidence", findings);
	const summary = env.summary;
	if (typeof summary !== "string" || summary.length > 500)
		return human("invalid_response");
	return {
		kind: "advice",
		provenance: "AI-inferred",
		findings,
		summary,
		confidence,
		modelId: typeof raw.model_id === "string" ? raw.model_id : "unknown",
		promptVersion:
			typeof env.prompt_version === "string" ? env.prompt_version : "unknown",
	};
}

export interface AiAdvisorConfig {
	readonly baseUrl: string;
	readonly callerToken: string;
	readonly fetch?: typeof fetch;
	readonly timeoutMs?: number;
}

export class AiAdvisor {
	constructor(private readonly config: AiAdvisorConfig) {}

	/** Asks one role. Network errors, timeouts and bad answers all return the human path. */
	async ask(
		role: AiRole,
		agreementVersion: string,
		data: unknown,
	): Promise<AdviceOutcome> {
		const doFetch = this.config.fetch ?? fetch;
		try {
			const res = await doFetch(`${this.config.baseUrl}/v1/roles/${role}`, {
				method: "POST",
				headers: {
					"content-type": "application/json",
					authorization: `Bearer ${this.config.callerToken}`,
				},
				body: JSON.stringify({ agreement_version: agreementVersion, data }),
				signal: AbortSignal.timeout(this.config.timeoutMs ?? 8_000),
			});
			if (!res.ok) return human("service_unavailable");
			return interpretAiResponse(await res.json(), { role, agreementVersion });
		} catch {
			return human("service_unavailable");
		}
	}
}
