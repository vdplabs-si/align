/**
 * Server-side authorization (docs/AUTH.md "Permission matrix", FR-01).
 *
 * Deny by default. A role alone is never enough: each rule also names the relationship
 * the caller must have to the resource (the buyer of THIS order, the assigned agent...).
 * Order state is checked separately by the domain state machine; this layer answers
 * "may this principal attempt this action on this resource at all".
 */
import type { Role } from "../auth/session";

export type Principal =
	| { readonly kind: "anonymous" }
	| {
			readonly kind: "user";
			readonly userId: string;
			readonly role: Role;
			readonly stepUpFresh?: boolean;
	  }
	| { readonly kind: "system" }
	| { readonly kind: "provider" }
	/** services/ai: advisory only, so it is denied every action here (D-06). */
	| { readonly kind: "ai_service" };

export interface ResourceRefs {
	readonly sellerId?: string;
	readonly buyerId?: string;
	readonly assignedAgentId?: string;
	readonly walletOwnerId?: string;
	readonly caseAssigneeId?: string;
	/** Users the case is about; a reviewer may read only their wallets. */
	readonly caseSubjectUserIds?: readonly string[];
	readonly caseKind?: "dispute" | "reconciliation";
	readonly moneyAffecting?: boolean;
}

export const ACTIONS = [
	"listing.browse",
	"ai.intent",
	"listing.create",
	"listing.edit",
	"trade.view",
	"trade.offer",
	"trade.agreement.propose",
	"trade.agreement.accept",
	"wallet.topup",
	"wallet.statement",
	"order.place",
	"order.dispatch",
	"agent.checkin",
	"inspection.start",
	"inspection.evidence",
	"order.accept",
	"order.handback",
	"payout.request",
	"refund.request",
	"provider.webhook",
	"review.decision",
	"order.view",
	"case.view",
	"case.appeal",
	"case.assign",
] as const;
export type Action = (typeof ACTIONS)[number];

export type Decision =
	| { readonly allowed: true }
	| { readonly allowed: false; readonly reason: DenyReason };
export type DenyReason =
	| "not_signed_in"
	| "role_not_permitted"
	| "not_related"
	| "step_up_required";

const ALLOW: Decision = { allowed: true };
const deny = (reason: DenyReason): Decision => ({ allowed: false, reason });

type UserPrincipal = Extract<Principal, { kind: "user" }>;
type Rule = (p: UserPrincipal, r: ResourceRefs) => Decision;

const own = (id: string | undefined, p: UserPrincipal): Decision =>
	id !== undefined && id === p.userId ? ALLOW : deny("not_related");
const withStepUp = (d: Decision, p: UserPrincipal): Decision =>
	d.allowed && p.stepUpFresh !== true ? deny("step_up_required") : d;
const party: Rule = (p, r) =>
	p.role === "buyer" ? own(r.buyerId, p) : own(r.sellerId, p);

/** Per action: which user roles may try it, and the relationship each role must have. */
const USER_RULES: Readonly<Record<Action, Partial<Record<Role, Rule>>>> = {
	"listing.browse": {
		buyer: () => ALLOW,
		seller: () => ALLOW,
		reviewer: () => ALLOW,
	},
	"ai.intent": { buyer: () => ALLOW },
	"listing.create": { seller: () => ALLOW },
	"listing.edit": { seller: (p, r) => own(r.sellerId, p) },
	"trade.view": { buyer: party, seller: party },
	"trade.offer": { buyer: party, seller: party },
	"trade.agreement.propose": { buyer: party, seller: party },
	"trade.agreement.accept": { buyer: party, seller: party },
	"wallet.topup": { buyer: (p, r) => withStepUp(own(r.walletOwnerId, p), p) },
	"wallet.statement": {
		buyer: (p, r) => own(r.walletOwnerId, p),
		reviewer: (p, r) => {
			const assigned = own(r.caseAssigneeId, p);
			const subject =
				r.walletOwnerId !== undefined &&
				(r.caseSubjectUserIds ?? []).includes(r.walletOwnerId);
			return assigned.allowed && !subject ? deny("not_related") : assigned;
		},
		payment_ops: () => ALLOW,
	},
	"order.place": { buyer: (p, r) => own(r.buyerId, p) },
	"order.dispatch": { seller: (p, r) => own(r.sellerId, p) },
	"agent.checkin": { agent: (p, r) => own(r.assignedAgentId, p) },
	"inspection.start": { agent: (p, r) => own(r.assignedAgentId, p) },
	"inspection.evidence": {
		buyer: (p, r) => own(r.buyerId, p),
		agent: (p, r) => own(r.assignedAgentId, p),
	},
	"order.accept": { buyer: (p, r) => withStepUp(own(r.buyerId, p), p) },
	"order.handback": {
		buyer: (p, r) => own(r.buyerId, p),
		agent: (p, r) => own(r.assignedAgentId, p),
	},
	"payout.request": {},
	"refund.request": {},
	"provider.webhook": {},
	"review.decision": {
		reviewer: (p, r) => {
			// Step-up unless the server explicitly classified the decision as not money-affecting.
			const assigned = own(r.caseAssigneeId, p);
			return r.moneyAffecting === false ? assigned : withStepUp(assigned, p);
		},
		payment_ops: (p, r) =>
			withStepUp(
				r.caseKind === "reconciliation" ? ALLOW : deny("not_related"),
				p,
			),
	},
	"order.view": {
		buyer: (p, r) => own(r.buyerId, p),
		seller: (p, r) => own(r.sellerId, p),
		agent: (p, r) => own(r.assignedAgentId, p),
		reviewer: (p, r) => own(r.caseAssigneeId, p),
	},
	"case.view": {
		buyer: party,
		seller: party,
		reviewer: () => ALLOW,
		payment_ops: (_p, r) =>
			r.caseKind === "reconciliation" ? ALLOW : deny("not_related"),
	},
	"case.appeal": { buyer: party, seller: party },
	"case.assign": {
		reviewer: (p, r) =>
			r.caseAssigneeId === undefined ? ALLOW : own(r.caseAssigneeId, p),
		payment_ops: (p, r) =>
			r.caseKind !== "reconciliation"
				? deny("not_related")
				: r.caseAssigneeId === undefined
					? ALLOW
					: own(r.caseAssigneeId, p),
	},
};

const SYSTEM_ACTIONS: ReadonlySet<Action> = new Set([
	"payout.request",
	"refund.request",
]);
const ANONYMOUS_ACTIONS: ReadonlySet<Action> = new Set(["listing.browse"]);

export function authorize(
	action: Action,
	principal: Principal,
	resource: ResourceRefs = {},
): Decision {
	switch (principal.kind) {
		case "anonymous":
			return ANONYMOUS_ACTIONS.has(action) ? ALLOW : deny("not_signed_in");
		case "system":
			return SYSTEM_ACTIONS.has(action) ? ALLOW : deny("role_not_permitted");
		case "provider":
			return action === "provider.webhook" ? ALLOW : deny("role_not_permitted");
		case "ai_service":
			return deny("role_not_permitted");
		case "user": {
			const rule = USER_RULES[action][principal.role];
			return rule === undefined
				? deny("role_not_permitted")
				: rule(principal, resource);
		}
	}
}

/** An audit entry for every decision, allowed or denied. Contains ids only, never secrets. */
export function auditDecision(
	action: Action,
	principal: Principal,
	resource: ResourceRefs,
	decision: Decision,
	at: number,
) {
	return {
		at,
		action,
		principal:
			principal.kind === "user"
				? { kind: "user", userId: principal.userId, role: principal.role }
				: { kind: principal.kind },
		resource,
		allowed: decision.allowed,
		...(decision.allowed ? {} : { reason: decision.reason }),
	};
}
