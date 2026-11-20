/**
 * Human review and appeal cases (W17–W18; FR-20, PRD §6.5, §7.3).
 *
 * A case opens from an operations alert or from a buyer or seller appeal on a contested
 * order. Each case records its reason, timestamps, owner and every action in the audit
 * log. Reviewers decide through the same guards as everyone else: the only
 * money-affecting outcome asks the settlement service for a refund, which the order state
 * machine allows only after verified custody. No outcome releases a payout, edits a
 * balance or overrides the buyer's doorstep decision.
 */
import { err, type OrderStatus, ok, type Result } from "@align/domain";
import { type AuditLog, auditActor } from "../audit/audit-log";
import { type Action, authorize, type Principal } from "../authz/policy";
import type { OrderRepository } from "../doorstep/doorstep-service";
import type { OpsAlert } from "../ops/alerts";
import type { SettlementService } from "../settlement/settlement-service";

export type CaseKind = "dispute" | "reconciliation";
export type CaseStatus = "OPEN" | "ASSIGNED" | "RESOLVED";
export type CaseOutcome =
	/** Record a finding; no money moves. */
	| "NO_MONEY_CHANGE"
	/** Ask settlement for the refund; the order state machine decides if it is allowed. */
	| "REQUEST_REFUND_AFTER_VERIFIED_RETURN"
	/** Hand to the payment partner's operations (reconciliation). */
	| "REFER_TO_PARTNER";

export interface ReviewCase {
	readonly caseId: string;
	readonly orderId: string;
	readonly kind: CaseKind;
	readonly reason: string;
	readonly openedBy: "system" | "buyer" | "seller";
	readonly openedAt: number;
	readonly status: CaseStatus;
	readonly buyerId: string;
	readonly sellerId: string;
	readonly assigneeId?: string;
	readonly assignedAt?: number;
	/** Reviewer-only working notes. */
	readonly notes: readonly {
		readonly by: string;
		readonly at: number;
		readonly text: string;
	}[];
	/** What the parties told us (appeal text), shown to the parties and the reviewer. */
	readonly statements: readonly {
		readonly by: "buyer" | "seller";
		readonly at: number;
		readonly text: string;
	}[];
	readonly resolution?: {
		readonly by: string;
		readonly at: number;
		readonly outcome: CaseOutcome;
		readonly note: string;
	};
	readonly version: number;
}

/** What a buyer or seller sees: reason, times, owner and outcome; never reviewer notes. */
export interface PartyCaseView {
	readonly caseId: string;
	readonly orderId: string;
	readonly reason: string;
	readonly status: CaseStatus;
	readonly openedAt: number;
	readonly owner: string;
	readonly assignedAt?: number;
	readonly statements: ReviewCase["statements"];
	readonly resolution?: {
		readonly at: number;
		readonly outcome: CaseOutcome;
		readonly note: string;
	};
	readonly appealPath: string;
}

export interface CaseRepository {
	load(caseId: string): Promise<ReviewCase | undefined>;
	save(next: ReviewCase, expectedVersion: number): Promise<boolean>;
	all(): Promise<readonly ReviewCase[]>;
}

export class MemoryCaseRepository implements CaseRepository {
	private readonly rows = new Map<string, ReviewCase>();
	async load(caseId: string) {
		return this.rows.get(caseId);
	}
	async save(next: ReviewCase, expectedVersion: number) {
		if ((this.rows.get(next.caseId)?.version ?? -1) !== expectedVersion)
			return false;
		this.rows.set(next.caseId, next);
		return true;
	}
	async all() {
		return [...this.rows.values()];
	}
}

/** Order states a party may appeal (contested or stuck). */
export const CONTESTED: ReadonlySet<OrderStatus> = new Set([
	"HUMAN_REVIEW_REQUIRED",
	"RECONCILIATION_REQUIRED",
	"RETURN_EXCEPTION",
	"LOST_IN_RETURN",
	"PAYOUT_EXCEPTION",
	"REFUND_EXCEPTION",
	"INSPECTION_INTERRUPTED",
	"ACCEPTANCE_EVIDENCE_INVALID",
	"AGENT_NO_SHOW",
	"DELIVERY_FAILED",
	"MISROUTED",
	"RETURN_HANDOFF_PENDING",
	"REFUND_PENDING",
	"PAYOUT_PENDING",
]);

const APPEAL_PATH =
	"Add details or evidence from this page. A reviewer replies here; if you disagree with the outcome, appeal once more and a second reviewer looks at it.";

export type CaseError = {
	readonly code:
		| "FORBIDDEN"
		| "NOT_FOUND"
		| "INVALID_STATE"
		| "CONCURRENT_UPDATE"
		| "PRECONDITION_FAILED";
	readonly reason: string;
};
type Out<T> = Promise<Result<T, CaseError>>;

export interface CaseDeps {
	readonly cases: CaseRepository;
	readonly orders: OrderRepository;
	readonly settlement: SettlementService;
	readonly audit: AuditLog;
	readonly clock?: () => number;
}

const SYSTEM: Principal = { kind: "system" };
const MAX_TEXT = 1_000;

export class CaseService {
	private readonly now: () => number;
	private seq = 0;
	constructor(private readonly deps: CaseDeps) {
		this.now = deps.clock ?? Date.now;
	}

	private audit(
		p: Principal,
		action: string,
		caseId: string,
		allowed: boolean,
		reason?: string,
	) {
		this.deps.audit.record({
			at: this.now(),
			actor: auditActor(p),
			action,
			target: `case:${caseId}`,
			allowed,
			...(reason !== undefined ? { reason } : {}),
		});
	}

	private deny(
		p: Principal,
		action: string,
		caseId: string,
		reason: string,
	): Result<never, CaseError> {
		this.audit(p, action, caseId, false, reason);
		return err({ code: "FORBIDDEN", reason });
	}

	private refs(c: ReviewCase, moneyAffecting?: boolean) {
		return {
			buyerId: c.buyerId,
			sellerId: c.sellerId,
			caseKind: c.kind,
			caseSubjectUserIds: [c.buyerId, c.sellerId],
			...(c.assigneeId !== undefined ? { caseAssigneeId: c.assigneeId } : {}),
			...(moneyAffecting !== undefined ? { moneyAffecting } : {}),
		};
	}

	private async create(
		orderId: string,
		kind: CaseKind,
		reason: string,
		openedBy: ReviewCase["openedBy"],
	): Out<ReviewCase> {
		const o = await this.deps.orders.load(orderId);
		if (o === undefined)
			return err({ code: "NOT_FOUND", reason: "order_not_found" });
		this.seq += 1;
		const c: ReviewCase = {
			caseId: `case-${orderId}-${this.seq}`,
			orderId,
			kind,
			reason,
			openedBy,
			openedAt: this.now(),
			status: "OPEN",
			buyerId: o.buyerId,
			sellerId: o.sellerId,
			notes: [],
			statements: [],
			version: 0,
		};
		await this.deps.cases.save(c, -1);
		return ok(c);
	}

	/** Opens a case for an operations alert, once per order and reason. */
	async openFromAlert(alert: OpsAlert): Out<ReviewCase | null> {
		if (alert.orderId === undefined) return ok(null);
		const existing = (await this.deps.cases.all()).find(
			(c) =>
				c.orderId === alert.orderId &&
				c.reason === alert.reason &&
				c.status !== "RESOLVED",
		);
		if (existing) return ok(existing);
		const kind: CaseKind =
			alert.kind === "reconciliation_required" ||
			alert.kind === "settlement_conflict" ||
			alert.kind === "stale_settlement"
				? "reconciliation"
				: "dispute";
		const out = await this.create(alert.orderId, kind, alert.reason, "system");
		if (out.ok)
			this.audit(SYSTEM, "case.open", out.value.caseId, true, alert.reason);
		return out;
	}

	/** A buyer or seller asks for human review of a contested order (FR-20). */
	async appeal(
		p: Principal,
		orderId: string,
		text: string,
	): Out<PartyCaseView> {
		const o = await this.deps.orders.load(orderId);
		if (o === undefined)
			return err({ code: "NOT_FOUND", reason: "order_not_found" });
		const decision = authorize("case.appeal", p, {
			buyerId: o.buyerId,
			sellerId: o.sellerId,
		});
		if (!decision.allowed || p.kind !== "user")
			return this.deny(
				p,
				"case.appeal",
				`order:${orderId}`,
				decision.allowed ? "role_not_permitted" : decision.reason,
			);
		if (!CONTESTED.has(o.status))
			return err({ code: "INVALID_STATE", reason: "order_not_contested" });
		const statement = {
			by: p.role === "buyer" ? ("buyer" as const) : ("seller" as const),
			at: this.now(),
			text: text.slice(0, MAX_TEXT),
		};
		let c = (await this.deps.cases.all()).find(
			(x) => x.orderId === orderId && x.status !== "RESOLVED",
		);
		if (c === undefined) {
			const created = await this.create(
				orderId,
				"dispute",
				`appeal_by_${statement.by}`,
				statement.by,
			);
			if (!created.ok) return created;
			c = created.value;
		}
		const next = {
			...c,
			statements: [...c.statements, statement],
			version: c.version + 1,
		};
		if (!(await this.deps.cases.save(next, c.version)))
			return err({ code: "CONCURRENT_UPDATE", reason: "retries_exhausted" });
		this.audit(p, "case.appeal", next.caseId, true);
		return ok(this.partyView(next));
	}

	private partyView(c: ReviewCase): PartyCaseView {
		return {
			caseId: c.caseId,
			orderId: c.orderId,
			reason: c.reason,
			status: c.status,
			openedAt: c.openedAt,
			owner:
				c.assigneeId !== undefined
					? `ALIGN reviewer ${c.assigneeId}`
					: "Waiting for a reviewer",
			...(c.assignedAt !== undefined ? { assignedAt: c.assignedAt } : {}),
			statements: c.statements,
			...(c.resolution !== undefined
				? {
						resolution: {
							at: c.resolution.at,
							outcome: c.resolution.outcome,
							note: c.resolution.note,
						},
					}
				: {}),
			appealPath: APPEAL_PATH,
		};
	}

	/** Buyer or seller of the order: the party view. Reviewer: the full case. */
	async view(p: Principal, caseId: string): Out<PartyCaseView | ReviewCase> {
		const c = await this.deps.cases.load(caseId);
		if (c === undefined)
			return err({ code: "NOT_FOUND", reason: "case_not_found" });
		const decision = authorize("case.view", p, this.refs(c));
		if (!decision.allowed || p.kind !== "user")
			return this.deny(
				p,
				"case.view",
				caseId,
				decision.allowed ? "role_not_permitted" : decision.reason,
			);
		return ok(
			p.role === "reviewer" || p.role === "payment_ops" ? c : this.partyView(c),
		);
	}

	/** The reviewer queue: open and assigned cases, oldest first. */
	async queue(p: Principal): Out<readonly ReviewCase[]> {
		const decision = authorize("case.view", p, {});
		if (!decision.allowed)
			return this.deny(p, "case.queue", "queue", decision.reason);
		const all = await this.deps.cases.all();
		return ok(
			all
				.filter((c) => c.status !== "RESOLVED")
				.sort((a, b) => a.openedAt - b.openedAt),
		);
	}

	async casesForOrder(orderId: string): Promise<readonly ReviewCase[]> {
		return (await this.deps.cases.all()).filter((c) => c.orderId === orderId);
	}

	private async change(
		p: Principal,
		action: Action,
		caseId: string,
		moneyAffecting: boolean | undefined,
		step: (c: ReviewCase, userId: string) => Result<ReviewCase, CaseError>,
	): Out<ReviewCase> {
		const c = await this.deps.cases.load(caseId);
		if (c === undefined)
			return err({ code: "NOT_FOUND", reason: "case_not_found" });
		const decision = authorize(action, p, this.refs(c, moneyAffecting));
		if (!decision.allowed || p.kind !== "user")
			return this.deny(
				p,
				action,
				caseId,
				decision.allowed ? "role_not_permitted" : decision.reason,
			);
		const next = step(c, p.userId);
		if (!next.ok) {
			this.audit(p, action, caseId, false, next.error.reason);
			return next;
		}
		const saved = { ...next.value, version: c.version + 1 };
		if (!(await this.deps.cases.save(saved, c.version)))
			return err({ code: "CONCURRENT_UPDATE", reason: "retries_exhausted" });
		this.audit(p, action, caseId, true);
		return ok(saved);
	}

	/** A reviewer takes ownership of an unassigned case. */
	assign(p: Principal, caseId: string): Out<ReviewCase> {
		return this.change(p, "case.assign", caseId, undefined, (c, userId) =>
			c.status === "RESOLVED"
				? err({ code: "INVALID_STATE", reason: "case_resolved" })
				: ok({
						...c,
						status: "ASSIGNED",
						assigneeId: userId,
						assignedAt: this.now(),
					}),
		);
	}

	addNote(p: Principal, caseId: string, text: string): Out<ReviewCase> {
		return this.change(p, "review.decision", caseId, false, (c, userId) =>
			ok({
				...c,
				notes: [
					...c.notes,
					{ by: userId, at: this.now(), text: text.slice(0, MAX_TEXT) },
				],
			}),
		);
	}

	/**
	 * Resolves the case. A reason is required. The refund outcome is money-affecting, so it
	 * needs step-up, and it only asks the settlement service; if the order state machine
	 * refuses, the case stays open.
	 */
	async resolve(
		p: Principal,
		caseId: string,
		outcome: CaseOutcome,
		note: string,
	): Out<ReviewCase> {
		if (note.trim().length < 10)
			return err({ code: "PRECONDITION_FAILED", reason: "reason_required" });
		const moneyAffecting = outcome === "REQUEST_REFUND_AFTER_VERIFIED_RETURN";
		const c = await this.deps.cases.load(caseId);
		if (c === undefined)
			return err({ code: "NOT_FOUND", reason: "case_not_found" });
		const decision = authorize(
			"review.decision",
			p,
			this.refs(c, moneyAffecting),
		);
		if (!decision.allowed || p.kind !== "user")
			return this.deny(
				p,
				"review.decision",
				caseId,
				decision.allowed ? "role_not_permitted" : decision.reason,
			);
		if (c.status === "RESOLVED")
			return err({ code: "INVALID_STATE", reason: "case_resolved" });
		if (moneyAffecting) {
			const refund = await this.deps.settlement.requestRefund(
				SYSTEM,
				c.orderId,
			);
			if (!refund.ok) {
				this.audit(p, "review.decision", caseId, false, refund.error.reason);
				return err({
					code: "PRECONDITION_FAILED",
					reason: refund.error.reason,
				});
			}
		}
		return this.change(
			p,
			"review.decision",
			caseId,
			moneyAffecting,
			(cur, userId) =>
				ok({
					...cur,
					status: "RESOLVED",
					resolution: {
						by: userId,
						at: this.now(),
						outcome,
						note: note.slice(0, MAX_TEXT),
					},
				}),
		);
	}
}
