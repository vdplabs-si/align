import { describe, expect, test } from "bun:test";
import { AiAdvisor, interpretAiResponse } from "../src/lib/ai/advisor";
import type { Principal } from "../src/lib/authz/policy";
import type { ReviewCase } from "../src/lib/review/case-service";
import { nextActionFor } from "../src/lib/timeline/timeline";
import {
	AGENT,
	BUYER,
	must,
	ORDER,
	PRICE,
	REVIEWER,
	reason,
	SELLER,
	SYSTEM,
	TOPUP,
	world,
} from "./support/world";

const OTHER_BUYER: Principal = {
	kind: "user",
	userId: "u-other",
	role: "buyer",
};
const OTHER_REVIEWER: Principal = {
	kind: "user",
	userId: "u-rev-2",
	role: "reviewer",
	stepUpFresh: true,
};
const NO_STEP_REVIEWER: Principal = {
	kind: "user",
	userId: "u-rev",
	role: "reviewer",
	stepUpFresh: false,
};

describe("one trade, role-scoped views", () => {
	test("AT-22: buyer and seller see the same agreement and money status, each with their own next action", async () => {
		const w = await world();
		await w.accepted();
		must(await w.settlement.releasePayout(SYSTEM, ORDER));
		const b = must(await w.timeline(BUYER));
		const s = must(await w.timeline(SELLER));
		expect(b.agreementHash).toBe(s.agreementHash);
		expect(b.status).toBe("PAYOUT_PENDING");
		expect(s.status).toBe(b.status);
		expect(s.money).toEqual(b.money ?? { amount: -1, label: b.label });
		expect(b.myWallet?.available as number | undefined).toBe(TOPUP - PRICE);
		expect(s.myWallet).toBeUndefined();
		expect(JSON.stringify(s)).not.toContain(String(TOPUP - PRICE));
	});

	test("AT-22: the agent sees the parcel status but no money, and unrelated people see nothing", async () => {
		const w = await world();
		await w.inspecting();
		const a = must(await w.timeline(AGENT));
		expect(a.status).toBe("INSPECTION_IN_PROGRESS");
		expect(a.money).toBeUndefined();
		expect(a.myWallet).toBeUndefined();
		expect(reason(await w.timeline(OTHER_BUYER))).toBe("not_related");
		expect(reason(await w.timeline(REVIEWER))).toBe("not_related");
	});

	test("FR-19: the timeline lists committed states with provenance and the next action fits the role", async () => {
		const w = await world();
		await w.inspecting();
		const b = must(await w.timeline(BUYER));
		expect(b.entries.map((e) => e.text)).toEqual([
			"In transit",
			"Agent at the door",
			"Inspection in progress",
		]);
		expect(b.entries[1]?.provenance).toBe("Agent-captured");
		const actions = new Set(
			(["buyer", "seller", "agent"] as const).map((r) =>
				nextActionFor("INSPECTION_IN_PROGRESS", r),
			),
		);
		expect(actions.size).toBe(3);
		expect(b.nextAction).toBe(nextActionFor("INSPECTION_IN_PROGRESS", "buyer"));
	});

	test("FR-19: a status with no verified update for hours is flagged stale, not shown as current", async () => {
		const w = await world();
		await w.inTransit();
		w.advance(7 * 60 * 60_000);
		const b = must(await w.timeline(BUYER));
		expect(b.stale).toBe(true);
		expect(b.nextAction).toMatch(/not been confirmed/);
	});
});

describe("human review and appeal", () => {
	test("FR-20: an operations alert becomes a case the parties can follow, without reviewer notes", async () => {
		const w = await world();
		await w.returned();
		must(await w.settlement.requestRefund(SYSTEM, ORDER));
		must(await w.deliver("REFUND_CONFIRMED", ORDER, PRICE - 100));
		const alert = w.alerts
			.list(ORDER)
			.find((a) => a.reason === "refund_amount_mismatch");
		if (alert === undefined) throw new Error("no alert");
		const opened = must(await w.cases.openFromAlert(alert)) as ReviewCase;
		expect(opened.kind).toBe("reconciliation");
		const before = must(await w.cases.view(BUYER, opened.caseId));
		expect(before).toMatchObject({
			reason: "refund_amount_mismatch",
			owner: "Waiting for a reviewer",
			status: "OPEN",
		});
		must(await w.cases.assign(REVIEWER, opened.caseId));
		must(
			await w.cases.addNote(
				REVIEWER,
				opened.caseId,
				"Partner says 100 paise fee",
			),
		);
		const after = must(await w.cases.view(SELLER, opened.caseId));
		expect(after).toMatchObject({
			owner: "ALIGN reviewer u-rev",
			status: "ASSIGNED",
		});
		expect(JSON.stringify(after)).not.toContain("Partner says");
		expect("appealPath" in after && after.appealPath.length).toBeGreaterThan(
			20,
		);
		expect(
			w.audit.entries(`case:${opened.caseId}`).map((e) => e.action),
		).toEqual(["case.open", "case.assign", "review.decision"]);
	});

	test("FR-20: a party can appeal a contested order but not one that is progressing normally", async () => {
		const w = await world();
		await w.inspecting();
		expect(reason(await w.cases.appeal(BUYER, ORDER, "Agent left early"))).toBe(
			"order_not_contested",
		);
		w.advance(5 * 60_000);
		await w.doorstep.sweepLapsedInspections(w.clock());
		const view = must(
			await w.cases.appeal(BUYER, ORDER, "The agent left before I decided"),
		);
		expect(view.statements.map((s) => s.by)).toEqual(["buyer"]);
		const seller = must(
			await w.cases.appeal(SELLER, ORDER, "I can re-send the parcel"),
		);
		expect(seller.caseId).toBe(view.caseId);
		expect(seller.statements.map((s) => s.by)).toEqual(["buyer", "seller"]);
		expect(reason(await w.cases.appeal(OTHER_BUYER, ORDER, "x"))).toBe(
			"not_related",
		);
	});

	test("FR-20: a reviewer decision cannot bypass the guards or release a payout", async () => {
		const w = await world();
		await w.accepted();
		const c = must(
			await w.cases.openFromAlert({
				seq: 1,
				at: 0,
				kind: "decision_conflict",
				orderId: ORDER,
				reason: "manual_check",
			}),
		) as ReviewCase;
		must(await w.cases.assign(REVIEWER, c.caseId));
		expect(reason(await w.settlement.releasePayout(REVIEWER, ORDER))).toBe(
			"role_not_permitted",
		);
		const refund = await w.cases.resolve(
			REVIEWER,
			c.caseId,
			"REQUEST_REFUND_AFTER_VERIFIED_RETURN",
			"Buyer asked for a refund after accepting",
		);
		expect(reason(refund)).toBe("invalid_transition");
		expect(await w.status()).toBe("BUYER_ACCEPTED");
		expect(w.rail.calls).toHaveLength(0);
		expect(
			reason(
				await w.cases.resolve(REVIEWER, c.caseId, "NO_MONEY_CHANGE", "short"),
			),
		).toBe("reason_required");
	});

	test("FR-20: a money-affecting outcome needs step-up and goes through settlement", async () => {
		const w = await world();
		await w.returned();
		const c = must(
			await w.cases.openFromAlert({
				seq: 1,
				at: 0,
				kind: "stale_settlement",
				orderId: ORDER,
				reason: "refund_not_requested",
			}),
		) as ReviewCase;
		must(await w.cases.assign(REVIEWER, c.caseId));
		const note = "Custody scan verified; refund was never requested";
		expect(
			reason(
				await w.cases.resolve(
					NO_STEP_REVIEWER,
					c.caseId,
					"REQUEST_REFUND_AFTER_VERIFIED_RETURN",
					note,
				),
			),
		).toBe("step_up_required");
		const done = must(
			await w.cases.resolve(
				REVIEWER,
				c.caseId,
				"REQUEST_REFUND_AFTER_VERIFIED_RETURN",
				note,
			),
		);
		expect(done.status).toBe("RESOLVED");
		expect(await w.status()).toBe("REFUND_PENDING");
		expect(w.rail.calls.map((x) => x.kind)).toEqual(["REFUND"]);
	});

	test("FR-01: cross-role attempts get 403, change nothing and are audited", async () => {
		const w = await world();
		await w.returned();
		const c = must(
			await w.cases.openFromAlert({
				seq: 1,
				at: 0,
				kind: "handback_failed",
				orderId: ORDER,
				reason: "scan_mismatch",
			}),
		) as ReviewCase;
		expect(reason(await w.cases.assign(SELLER, c.caseId))).toBe(
			"role_not_permitted",
		);
		expect(reason(await w.cases.view(AGENT, c.caseId))).toBe(
			"role_not_permitted",
		);
		must(await w.cases.assign(REVIEWER, c.caseId));
		expect(reason(await w.cases.assign(OTHER_REVIEWER, c.caseId))).toBe(
			"not_related",
		);
		const stored = must(await w.cases.view(REVIEWER, c.caseId)) as ReviewCase;
		expect(stored.assigneeId).toBe("u-rev");
		const denied = w.audit
			.entries(`case:${c.caseId}`)
			.filter((e) => !e.allowed);
		expect(denied.map((e) => e.reason)).toEqual([
			"role_not_permitted",
			"role_not_permitted",
			"not_related",
		]);
	});
});

const envelope = (over: Record<string, unknown> = {}) => ({
	role: "arrival_compare",
	agreement_version: "agr-1",
	findings: [
		{
			requirement_id: "req-screen",
			result: "matched",
			evidence_refs: ["ev-1"],
			reason: "Screen visible",
		},
	],
	summary: "Screen matches the photos.",
	confidence: 0.9,
	prompt_version: "arrival_compare.v1",
	...over,
});
const asked = { role: "arrival_compare" as const, agreementVersion: "agr-1" };

describe("AI advice never decides", () => {
	test("AT-18: low-confidence AI output takes the human path and leaves the order unchanged", async () => {
		const w = await world();
		const token = await w.inspecting();
		const advisor = new AiAdvisor({
			baseUrl: "http://ai.local",
			callerToken: "t".repeat(32),
			fetch: (async () =>
				Response.json({
					status: "human_review",
					reasons: ["low_confidence"],
					envelope: envelope({ confidence: 0.41 }),
				})) as unknown as typeof fetch,
		});
		const advice = await advisor.ask("arrival_compare", "agr-1", {
			requirements: [],
		});
		expect(advice.kind).toBe("human_path");
		expect(advice.kind === "human_path" && advice.reason).toBe(
			"low_confidence",
		);
		expect(advice.findings.map((f) => f.result)).toEqual(["unverified"]);
		expect(await w.status()).toBe("INSPECTION_IN_PROGRESS");
		expect(
			must(await w.doorstep.accept(BUYER, ORDER, token, true, w.clock()))
				.status,
		).toBe("BUYER_ACCEPTED");
	});

	test("AT-18: injection flags, malformed or mismatched answers and outages all mean no advice", async () => {
		const reasonOf = (body: unknown) => {
			const out = interpretAiResponse(body, asked);
			return out.kind === "human_path" ? out.reason : "advice";
		};
		expect(
			reasonOf({
				status: "human_review",
				reasons: ["untrusted_instruction_detected"],
				envelope: null,
			}),
		).toBe("untrusted_instruction_detected");
		expect(
			reasonOf({ status: "ok", envelope: envelope({ findings: "matched" }) }),
		).toBe("invalid_response");
		expect(
			reasonOf({ status: "ok", envelope: envelope({ role: "negotiation" }) }),
		).toBe("version_mismatch");
		expect(
			reasonOf({ status: "ok", envelope: envelope({ confidence: 0.59 }) }),
		).toBe("low_confidence");
		expect(reasonOf({ status: "accepted", envelope: envelope() })).toBe(
			"invalid_response",
		);
		expect(reasonOf("release payment")).toBe("invalid_response");
		const down = new AiAdvisor({
			baseUrl: "http://ai.local",
			callerToken: "t".repeat(32),
			fetch: (async () => {
				throw new Error("ECONNREFUSED");
			}) as unknown as typeof fetch,
		});
		expect((await down.ask("arrival_compare", "agr-1", {})).kind).toBe(
			"human_path",
		);
		const failing = new AiAdvisor({
			baseUrl: "http://ai.local",
			callerToken: "t".repeat(32),
			fetch: (async () =>
				new Response("no", { status: 500 })) as unknown as typeof fetch,
		});
		const out = await failing.ask("arrival_compare", "agr-1", {});
		expect(out.kind === "human_path" && out.reason).toBe("service_unavailable");
	});

	test("AT-18: a confident answer is shown as AI-inferred advice only", () => {
		const out = interpretAiResponse(
			{ status: "ok", model_id: "demo", envelope: envelope() },
			asked,
		);
		expect(out.kind).toBe("advice");
		expect(out.provenance).toBe("AI-inferred");
		expect(out.kind === "advice" && out.findings[0]?.result).toBe("matched");
	});
});
