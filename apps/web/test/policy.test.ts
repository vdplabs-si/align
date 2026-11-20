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
	sellerOwn: user("u-seller", "seller"),
	sellerOther: user("u-other-seller", "seller"),
	agentAssigned: user("u-agent", "agent"),
	agentOther: user("u-other-agent", "agent"),
	reviewerAssigned: user("u-rev", "reviewer"),
	reviewerOther: user("u-other-rev", "reviewer"),
	paymentOps: user("u-ops", "payment_ops"),
	system: { kind: "system" },
	provider: { kind: "provider" },
} satisfies Record<string, Principal>;

const RESOURCE: ResourceRefs = {
	sellerId: "u-seller",
	buyerId: "u-buyer",
	assignedAgentId: "u-agent",
	walletOwnerId: "u-buyer",
	caseAssigneeId: "u-rev",
	caseKind: "dispute",
	moneyAffecting: false,
};

/** Hand-written from docs/AUTH.md "Permission matrix" (not derived from the policy code). */
const EXPECTED_ALLOWED: Record<Action, string[]> = {
	"listing.browse": [
		"anonymous",
		"buyerOwn",
		"buyerNoStepUp",
		"buyerOther",
		"sellerOwn",
		"sellerOther",
		"reviewerAssigned",
		"reviewerOther",
	],
	"ai.intent": ["buyerOwn", "buyerNoStepUp", "buyerOther"],
	"listing.write": ["sellerOwn"],
	"trade.offer": ["buyerOwn", "buyerNoStepUp", "sellerOwn"],
	"trade.agreement.accept": ["buyerOwn", "buyerNoStepUp", "sellerOwn"],
	"wallet.topup": ["buyerOwn"],
	"wallet.statement": [
		"buyerOwn",
		"buyerNoStepUp",
		"reviewerAssigned",
		"paymentOps",
	],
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
};

describe("server-side authorization matrix", () => {
	test("FR-01: every action and principal matches the AUTH.md permission matrix", () => {
		const mismatches: string[] = [];
		for (const action of ACTIONS) {
			for (const [label, principal] of Object.entries(PRINCIPALS)) {
				const expected = EXPECTED_ALLOWED[action].includes(label);
				if (authorize(action, principal, RESOURCE).allowed !== expected)
					mismatches.push(`${action} / ${label}`);
			}
		}
		expect(mismatches).toEqual([]);
		expect(ACTIONS.length * Object.keys(PRINCIPALS).length).toBe(18 * 13);
	});

	test("FR-01: denials say why: not signed in, wrong role, not related or step-up needed", () => {
		expect(authorize("order.accept", PRINCIPALS.anonymous, RESOURCE)).toEqual({
			allowed: false,
			reason: "not_signed_in",
		});
		expect(
			authorize("order.accept", PRINCIPALS.agentAssigned, RESOURCE),
		).toEqual({
			allowed: false,
			reason: "role_not_permitted",
		});
		expect(authorize("order.accept", PRINCIPALS.buyerOther, RESOURCE)).toEqual({
			allowed: false,
			reason: "not_related",
		});
		expect(
			authorize("order.accept", PRINCIPALS.buyerNoStepUp, RESOURCE),
		).toEqual({
			allowed: false,
			reason: "step_up_required",
		});
	});

	test("FR-01: money-affecting reviewer decisions need a fresh step-up", () => {
		const money = { ...RESOURCE, moneyAffecting: true };
		expect(
			authorize("review.decision", user("u-rev", "reviewer", false), money)
				.allowed,
		).toBe(false);
		expect(
			authorize("review.decision", user("u-rev", "reviewer", true), money)
				.allowed,
		).toBe(true);
	});

	test("FR-01: payment operations decide reconciliation cases only", () => {
		const ops = PRINCIPALS.paymentOps;
		expect(
			authorize("review.decision", ops, {
				...RESOURCE,
				caseKind: "reconciliation",
			}).allowed,
		).toBe(true);
		expect(authorize("review.decision", ops, RESOURCE).allowed).toBe(false);
	});

	test("FR-01: a seller may create a listing but edit only their own", () => {
		expect(authorize("listing.write", PRINCIPALS.sellerOther, {}).allowed).toBe(
			true,
		);
		expect(
			authorize("listing.write", PRINCIPALS.sellerOther, {
				sellerId: "u-seller",
			}).allowed,
		).toBe(false);
	});

	test("never-grantable actions stay denied for the roles AUTH.md names", () => {
		const cases: Array<[Action, keyof typeof PRINCIPALS]> = [
			["order.accept", "agentAssigned"],
			["payout.request", "agentAssigned"],
			["payout.request", "sellerOwn"],
			["payout.request", "reviewerAssigned"],
			["refund.request", "paymentOps"],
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
		).toEqual({
			at: 2,
			action: "payout.request",
			principal: { kind: "system" },
			resource: {},
			allowed: true,
		});
	});
});
