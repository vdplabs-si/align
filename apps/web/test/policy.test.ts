import { describe, expect, test } from "bun:test";
import {
	ACTIONS,
	type Action,
	auditDecision,
	authorize,
	type Principal,
	type ResourceRefs,
} from "../src/lib/authz/policy";

const user = (
	userId: string,
	role: Extract<Principal, { kind: "user" }>["role"],
	stepUpFresh = true,
): Principal => ({
	kind: "user",
	userId,
	role,
	stepUpFresh,
});

const PRINCIPALS = {
	anonymous: { kind: "anonymous" },
	buyerOwn: user("u-buyer", "buyer"),
	buyerNoStepUp: user("u-buyer", "buyer", false),
	buyerOther: user("u-other", "buyer"),
	walletOwner: user("u-wallet", "buyer"),
	sellerOwn: user("u-seller", "seller"),
	sellerOther: user("u-other-seller", "seller"),
	agentAssigned: user("u-agent", "agent"),
	agentOther: user("u-other-agent", "agent"),
	reviewerAssigned: user("u-rev", "reviewer"),
	reviewerOther: user("u-other-rev", "reviewer"),
	paymentOps: user("u-ops", "payment_ops"),
	system: { kind: "system" },
	provider: { kind: "provider" },
	aiService: { kind: "ai_service" },
} satisfies Record<string, Principal>;
type Label = keyof typeof PRINCIPALS;

/** Every relationship uses a different id, so a rule that checks the wrong field fails. */
const RESOURCE: ResourceRefs = {
	sellerId: "u-seller",
	buyerId: "u-buyer",
	assignedAgentId: "u-agent",
	walletOwnerId: "u-wallet",
	caseAssigneeId: "u-rev",
	caseSubjectUserIds: ["u-wallet"],
	caseKind: "dispute",
	moneyAffecting: false,
};

const BROWSERS: Label[] = [
	"anonymous",
	"buyerOwn",
	"buyerNoStepUp",
	"buyerOther",
	"walletOwner",
	"sellerOwn",
	"sellerOther",
	"reviewerAssigned",
	"reviewerOther",
];
const BUYERS: Label[] = [
	"buyerOwn",
	"buyerNoStepUp",
	"buyerOther",
	"walletOwner",
];
const SELLERS: Label[] = ["sellerOwn", "sellerOther"];

/** Hand-written from docs/AUTH.md "Permission matrix" (not derived from the policy code). */
const EXPECTED: Record<Action, Label[]> = {
	"listing.browse": BROWSERS,
	"ai.intent": BUYERS,
	"listing.create": SELLERS,
	"listing.edit": ["sellerOwn"],
	"trade.view": ["buyerOwn", "buyerNoStepUp", "sellerOwn"],
	"trade.offer": ["buyerOwn", "buyerNoStepUp", "sellerOwn"],
	"trade.agreement.propose": ["buyerOwn", "buyerNoStepUp", "sellerOwn"],
	"trade.agreement.accept": ["buyerOwn", "buyerNoStepUp", "sellerOwn"],
	"wallet.topup": ["walletOwner"],
	"wallet.statement": ["walletOwner", "reviewerAssigned", "paymentOps"],
	"order.place": ["buyerOwn", "buyerNoStepUp"],
	"order.dispatch": ["sellerOwn"],
	"agent.checkin": ["agentAssigned"],
	"inspection.start": ["agentAssigned"],
	"inspection.evidence": ["buyerOwn", "buyerNoStepUp", "agentAssigned"],
	"order.accept": ["buyerOwn"],
	"order.handback": ["buyerOwn", "buyerNoStepUp", "agentAssigned"],
	"payout.request": ["system"],
	"refund.request": ["system"],
	"provider.webhook": ["provider"],
	"review.decision": ["reviewerAssigned"],
	"order.view": [
		"buyerOwn",
		"buyerNoStepUp",
		"sellerOwn",
		"agentAssigned",
		"reviewerAssigned",
	],
	"case.view": [
		"buyerOwn",
		"buyerNoStepUp",
		"sellerOwn",
		"reviewerAssigned",
		"reviewerOther",
	],
	"case.appeal": ["buyerOwn", "buyerNoStepUp", "sellerOwn"],
	"case.assign": ["reviewerAssigned"],
};

/** With no resource at all, only actions that need no relationship may pass (deny by default). */
const EXPECTED_WITHOUT_RESOURCE: Record<Action, Label[]> = {
	...(Object.fromEntries(ACTIONS.map((a) => [a, []])) as unknown as Record<
		Action,
		Label[]
	>),
	"listing.browse": BROWSERS,
	"ai.intent": BUYERS,
	"listing.create": SELLERS,
	"wallet.statement": ["paymentOps"],
	"payout.request": ["system"],
	"refund.request": ["system"],
	"provider.webhook": ["provider"],
	"case.view": ["reviewerAssigned", "reviewerOther"],
	"case.assign": ["reviewerAssigned", "reviewerOther"],
};

function mismatches(
	expected: Record<Action, Label[]>,
	resource: ResourceRefs,
): string[] {
	const out: string[] = [];
	for (const action of ACTIONS)
		for (const [label, principal] of Object.entries(PRINCIPALS) as Array<
			[Label, Principal]
		>)
			if (
				authorize(action, principal, resource).allowed !==
				expected[action].includes(label)
			)
				out.push(`${action} / ${label}`);
	return out;
}

describe("server-side authorization matrix", () => {
	test("FR-01: every action and principal matches the AUTH.md permission matrix", () => {
		expect(mismatches(EXPECTED, RESOURCE)).toEqual([]);
		expect(ACTIONS.length * Object.keys(PRINCIPALS).length).toBe(25 * 15);
	});

	test("FR-01: with an empty resource every relationship-bound action is denied", () => {
		expect(mismatches(EXPECTED_WITHOUT_RESOURCE, {})).toEqual([]);
	});

	test("FR-01: the AI service is denied every action", () => {
		for (const action of ACTIONS)
			expect(authorize(action, PRINCIPALS.aiService, RESOURCE).allowed).toBe(
				false,
			);
	});

	test("FR-01: denials say why: not signed in, wrong role, not related or step-up needed", () => {
		const reason = (p: Principal) => {
			const d = authorize("order.accept", p, RESOURCE);
			return d.allowed ? "allowed" : d.reason;
		};
		expect(reason(PRINCIPALS.anonymous)).toBe("not_signed_in");
		expect(reason(PRINCIPALS.agentAssigned)).toBe("role_not_permitted");
		expect(reason(PRINCIPALS.buyerOther)).toBe("not_related");
		expect(reason(PRINCIPALS.buyerNoStepUp)).toBe("step_up_required");
	});

	test("FR-01: reviewer decisions need step-up unless the server marked them not money-affecting", () => {
		const reviewer = user("u-rev", "reviewer", false);
		expect(
			authorize("review.decision", reviewer, {
				...RESOURCE,
				moneyAffecting: true,
			}).allowed,
		).toBe(false);
		const { moneyAffecting: _omitted, ...unflagged } = RESOURCE;
		expect(authorize("review.decision", reviewer, unflagged).allowed).toBe(
			false,
		);
		expect(authorize("review.decision", reviewer, RESOURCE).allowed).toBe(true);
	});

	test("FR-01: payment operations decide reconciliation cases only, always with step-up", () => {
		const recon = { ...RESOURCE, caseKind: "reconciliation" as const };
		expect(
			authorize("review.decision", PRINCIPALS.paymentOps, recon).allowed,
		).toBe(true);
		expect(
			authorize("review.decision", user("u-ops", "payment_ops", false), recon)
				.allowed,
		).toBe(false);
		expect(
			authorize("review.decision", PRINCIPALS.paymentOps, RESOURCE).allowed,
		).toBe(false);
	});

	test("FR-01: a reviewer reads only the wallets of people their assigned case is about", () => {
		expect(
			authorize("wallet.statement", PRINCIPALS.reviewerAssigned, {
				...RESOURCE,
				walletOwnerId: "u-victim",
			}).allowed,
		).toBe(false);
		expect(
			authorize("wallet.statement", PRINCIPALS.reviewerAssigned, RESOURCE)
				.allowed,
		).toBe(true);
	});

	test("never-grantable actions stay denied for the roles AUTH.md names", () => {
		const cases: Array<[Action, Label]> = [
			["order.accept", "agentAssigned"],
			["payout.request", "agentAssigned"],
			["payout.request", "sellerOwn"],
			["payout.request", "reviewerAssigned"],
			["refund.request", "paymentOps"],
			["refund.request", "reviewerAssigned"],
			["wallet.topup", "reviewerAssigned"],
			["order.dispatch", "buyerOwn"],
		];
		for (const [action, label] of cases)
			expect(authorize(action, PRINCIPALS[label], RESOURCE).allowed).toBe(
				false,
			);
	});

	test("the audit entry for a decision holds ids and the outcome only", () => {
		const decision = authorize("order.accept", PRINCIPALS.buyerOther, RESOURCE);
		expect(
			auditDecision(
				"order.accept",
				PRINCIPALS.buyerOther,
				{ buyerId: "u-buyer" },
				decision,
				1,
			),
		).toEqual({
			at: 1,
			action: "order.accept",
			principal: { kind: "user", userId: "u-other", role: "buyer" },
			resource: { buyerId: "u-buyer" },
			allowed: false,
			reason: "not_related",
		});
		expect(
			auditDecision(
				"payout.request",
				{ kind: "system" },
				{},
				{ allowed: true },
				2,
			),
		).toMatchObject({ allowed: true });
	});
});
