import { describe, expect, test } from "bun:test";
import { transition } from "../src/order";
import {
	AGENT,
	acceptCommand,
	acceptCtx,
	accepted,
	arrived,
	BUYER,
	ctx,
	inspecting,
	inTransit,
	OTHER_BUYER,
	REVIEWER,
	rejected,
	SELLER,
	SESSION,
	SYSTEM,
	step,
	T0,
} from "./fixtures";
import { must, mustFail } from "./helpers";

const handback = (
	overrides: Partial<{
		parcelId: string;
		scanVerified: boolean;
		custodyEventSigned: boolean;
	}> = {},
) =>
	({
		type: "CONFIRM_HANDBACK",
		parcelId: "PCL-1",
		scanVerified: true,
		custodyEventSigned: true,
		receiptRef: "rcpt-1",
		...overrides,
	}) as const;

describe("check-in is presence, never acceptance", () => {
	test("AT-08: an agent check-in records presence only; the order is not accepted", () => {
		const out = must(
			transition(
				inTransit(),
				{
					type: "AGENT_CHECK_IN",
					parcelId: "PCL-1",
					checkInCodeVerified: true,
				},
				ctx(AGENT),
			),
		);
		expect(out.order.status).toBe("AGENT_ARRIVED");
		expect(out.order.decision).toBeUndefined();
		expect(
			mustFail(transition(out.order, { type: "REQUEST_PAYOUT" }, ctx(SYSTEM)))
				.code,
		).toBe("INVALID_STATE");
	});

	test("AT-08: check-in needs the verified check-in code and the assigned parcel", () => {
		expect(
			mustFail(
				transition(
					inTransit(),
					{
						type: "AGENT_CHECK_IN",
						parcelId: "PCL-1",
						checkInCodeVerified: false,
					},
					ctx(AGENT),
				),
			).reason,
		).toBe("check_in_code_invalid");
		expect(
			mustFail(
				transition(
					inTransit(),
					{
						type: "AGENT_CHECK_IN",
						parcelId: "PCL-X",
						checkInCodeVerified: true,
					},
					ctx(AGENT),
				),
			).reason,
		).toBe("parcel_mismatch");
	});

	test("AT-08: the agent can never accept on the buyer's behalf, even with the session nonce", () => {
		const o = inspecting();
		expect(
			mustFail(
				transition(
					o,
					acceptCommand(o),
					ctx(AGENT, { stepUpFresh: true, agentPresent: true }),
				),
			).code,
		).toBe("FORBIDDEN");
	});

	test("FR-12: nobody but the order's buyer can accept: not the seller, a reviewer, the system or another buyer", () => {
		const o = inspecting();
		for (const actor of [SELLER, REVIEWER, SYSTEM])
			expect(
				mustFail(
					transition(
						o,
						acceptCommand(o),
						ctx(actor, { stepUpFresh: true, agentPresent: true }),
					),
				).code,
			).toBe("FORBIDDEN");
		expect(
			mustFail(
				transition(
					o,
					acceptCommand(o),
					ctx(OTHER_BUYER, { stepUpFresh: true, agentPresent: true }),
				),
			).code,
		).toBe("NOT_PARTY");
	});

	test("an inspection can only start after the agent checked in", () => {
		expect(
			mustFail(
				transition(
					inTransit(),
					{ type: "START_INSPECTION", ...SESSION, ttlMs: 60_000 },
					ctx(AGENT),
				),
			).code,
		).toBe("INVALID_STATE");
		expect(
			step(
				arrived(),
				{ type: "START_INSPECTION", ...SESSION, ttlMs: 60_000 },
				ctx(AGENT),
			).inspection?.expiresAt,
		).toBe(T0 + 60_000);
	});
});

describe("FR-12 explicit, authenticated buyer acceptance", () => {
	test("FR-12: a buyer acceptance that meets every precondition moves to BUYER_ACCEPTED and stores the consent", () => {
		const o = accepted();
		expect(o.status).toBe("BUYER_ACCEPTED");
		expect(o.decision).toEqual({
			kind: "ACCEPT",
			sessionId: "insp-1",
			nonce: "nonce-abc",
			at: T0,
		});
	});

	test("AT-09: acceptance is rejected when the agent is not present", () => {
		const o = inspecting();
		expect(
			mustFail(
				transition(o, acceptCommand(o), acceptCtx({ agentPresent: false })),
			).reason,
		).toBe("agent_not_present");
	});

	test("AT-09: acceptance without server-verified agent presence fails closed", () => {
		const o = inspecting();
		expect(
			mustFail(
				transition(o, acceptCommand(o), ctx(BUYER, { stepUpFresh: true })),
			).reason,
		).toBe("agent_not_present");
	});

	test("FR-12: acceptance requires a fresh step-up authentication", () => {
		const o = inspecting();
		expect(
			mustFail(
				transition(o, acceptCommand(o), acceptCtx({ stepUpFresh: false })),
			).reason,
		).toBe("step_up_required");
	});

	test("FR-12: acceptance requires the explicit attestation", () => {
		const o = inspecting();
		expect(
			mustFail(
				transition(o, { ...acceptCommand(o), attestation: false }, acceptCtx()),
			).reason,
		).toBe("attestation_required");
	});

	test("FR-12: acceptance with a wrong nonce or session is rejected", () => {
		const o = inspecting();
		expect(
			mustFail(
				transition(o, { ...acceptCommand(o), nonce: "guess" }, acceptCtx()),
			).reason,
		).toBe("invalid_nonce");
		expect(
			mustFail(
				transition(o, { ...acceptCommand(o), sessionId: "other" }, acceptCtx()),
			).reason,
		).toBe("no_active_session");
	});

	test("FR-12: acceptance against a different agreement version is rejected", () => {
		const o = inspecting();
		const e = mustFail(
			transition(
				o,
				{ ...acceptCommand(o), agreementHash: "f".repeat(64) },
				acceptCtx(),
			),
		);
		expect(e.code).toBe("STALE_VERSION");
		expect(e.reason).toBe("agreement_changed");
	});

	test("FR-17: acceptance after the inspection session expired is rejected", () => {
		const o = inspecting();
		expect(
			mustFail(
				transition(
					o,
					acceptCommand(o),
					acceptCtx({ now: T0 + 15 * 60_000 + 1 }),
				),
			).reason,
		).toBe("session_expired");
	});

	test("FR-12: a double press of accept is idempotent", () => {
		const o = accepted();
		const again = must(transition(o, acceptCommand(o), acceptCtx()));
		expect(again.duplicate).toBe(true);
		expect(again.order).toBe(o);
	});
});

describe("doorstep rejection and immediate handback", () => {
	test("AT-11: the buyer can reject as 'not satisfied' regardless of any AI match", () => {
		const o = step(
			inspecting(),
			{
				type: "RECORD_AI_FINDING",
				role: "arrival_compare",
				confidence: 0.97,
				allRequirementsMatched: true,
			},
			ctx(SYSTEM),
		);
		const out = step(
			o,
			{ type: "REJECT_ITEM", ...SESSION, reason: "NOT_SATISFIED" },
			ctx(BUYER),
		);
		expect(out.status).toBe("BUYER_REJECTED");
		expect(out.decision).toEqual({
			kind: "REJECT",
			sessionId: "insp-1",
			nonce: "nonce-abc",
			at: T0,
			reason: "NOT_SATISFIED",
		});
	});

	test("FR-14: rejection is only available when the order was disclosed as eligible for doorstep return", () => {
		const e = mustFail(
			transition(
				inspecting({ doorstepRejectionEligible: false }),
				{ type: "REJECT_ITEM", ...SESSION, reason: "MISMATCH" },
				ctx(BUYER),
			),
		);
		expect(e.reason).toBe("not_eligible_for_doorstep_return");
	});

	test("FR-14: only the order's buyer can reject, with the session nonce", () => {
		expect(
			mustFail(
				transition(
					inspecting(),
					{ type: "REJECT_ITEM", ...SESSION, reason: "DAMAGE" },
					ctx(AGENT),
				),
			).code,
		).toBe("FORBIDDEN");
		expect(
			mustFail(
				transition(
					inspecting(),
					{ type: "REJECT_ITEM", ...SESSION, nonce: "x", reason: "DAMAGE" },
					ctx(BUYER),
				),
			).reason,
		).toBe("invalid_nonce");
	});

	test("AT-12: a valid agent handback scan sets custody and issues a receipt; the seller stays unpaid", () => {
		const out = must(transition(rejected(), handback(), ctx(AGENT)));
		expect(out.order.status).toBe("RETURN_IN_AGENT_CUSTODY");
		expect(out.order.handback).toEqual({
			parcelId: "PCL-1",
			receiptRef: "rcpt-1",
			at: T0,
		});
		expect(out.events).toEqual([{ type: "HANDBACK_RECEIPT_ISSUED" }]);
	});

	test("FR-15: only the assigned agent can confirm handback custody", () => {
		expect(mustFail(transition(rejected(), handback(), ctx(BUYER))).code).toBe(
			"FORBIDDEN",
		);
		expect(
			mustFail(
				transition(
					rejected(),
					handback(),
					ctx({ role: "agent", userId: "agent-9" }),
				),
			).code,
		).toBe("NOT_PARTY");
	});

	test("AT-13: a failed handback scan opens a RETURN_EXCEPTION and alerts operations", () => {
		const out = must(
			transition(rejected(), handback({ scanVerified: false }), ctx(AGENT)),
		);
		expect(out.order.status).toBe("RETURN_EXCEPTION");
		expect(out.events).toEqual([
			{
				type: "HANDBACK_FAILED",
				alert: "operations",
				detail: "scan_not_verified",
			},
		]);
		expect(
			mustFail(transition(out.order, { type: "REQUEST_PAYOUT" }, ctx(SYSTEM)))
				.code,
		).toBe("INVALID_STATE");
	});

	test("AT-13: scanning the wrong parcel on return opens a RETURN_EXCEPTION", () => {
		const out = must(
			transition(rejected(), handback({ parcelId: "PCL-X" }), ctx(AGENT)),
		);
		expect(out.order.status).toBe("RETURN_EXCEPTION");
		expect(out.events[0]?.detail).toBe("parcel_mismatch");
	});

	test("AT-13: an agent refusing the handback is a RETURN_EXCEPTION; payout stays blocked", () => {
		const out = step(
			rejected(),
			{ type: "REPORT_HANDBACK_PROBLEM", problem: "AGENT_REFUSED" },
			ctx(BUYER),
		);
		expect(out.status).toBe("RETURN_EXCEPTION");
		expect(
			mustFail(transition(out, { type: "REQUEST_PAYOUT" }, ctx(SYSTEM))).code,
		).toBe("INVALID_STATE");
	});

	test("FR-15: an unsigned offline custody event waits in RETURN_HANDOFF_PENDING until a signed event syncs", () => {
		const pendingSync = step(
			rejected(),
			handback({ custodyEventSigned: false }),
			ctx(AGENT),
		);
		expect(pendingSync.status).toBe("RETURN_HANDOFF_PENDING");
		expect(
			mustFail(transition(pendingSync, { type: "REQUEST_REFUND" }, ctx(SYSTEM)))
				.code,
		).toBe("INVALID_STATE");
		expect(step(pendingSync, handback(), ctx(AGENT)).status).toBe(
			"RETURN_IN_AGENT_CUSTODY",
		);
	});
});

describe("fail closed: interruptions and conflicting decisions", () => {
	test("FR-17: an agent leaving, a timeout or lost connectivity interrupts the inspection and never accepts", () => {
		for (const reason of [
			"AGENT_LEFT",
			"TIMEOUT",
			"CONNECTIVITY_LOST",
		] as const) {
			const out = step(
				inspecting(),
				{ type: "INTERRUPT_INSPECTION", reason },
				ctx(SYSTEM),
			);
			expect(out.status).toBe("INSPECTION_INTERRUPTED");
			expect(out.decision).toBeUndefined();
			const o = inspecting();
			expect(
				mustFail(transition(out, acceptCommand(o), acceptCtx())).code,
			).toBe("INVALID_STATE");
		}
	});

	test("AT-14: accept then reject on the same session fails closed to HUMAN_REVIEW_REQUIRED", () => {
		const out = must(
			transition(
				accepted(),
				{ type: "REJECT_ITEM", ...SESSION, reason: "MISMATCH" },
				ctx(BUYER),
			),
		);
		expect(out.order.status).toBe("HUMAN_REVIEW_REQUIRED");
		expect(out.events).toEqual([
			{ type: "DECISION_CONFLICT", alert: "operations" },
		]);
		expect(
			mustFail(transition(out.order, { type: "REQUEST_PAYOUT" }, ctx(SYSTEM)))
				.code,
		).toBe("INVALID_STATE");
	});

	test("AT-14: reject then accept on the same session fails closed to HUMAN_REVIEW_REQUIRED", () => {
		const r = rejected();
		const o = inspecting();
		const out = must(transition(r, acceptCommand(o), acceptCtx()));
		expect(out.order.status).toBe("HUMAN_REVIEW_REQUIRED");
		expect(
			mustFail(transition(out.order, { type: "REQUEST_REFUND" }, ctx(SYSTEM)))
				.code,
		).toBe("INVALID_STATE");
	});

	test("AT-14: a conflicting decision after payout was requested is refused and alerts operations", () => {
		const pending = step(accepted(), { type: "REQUEST_PAYOUT" }, ctx(SYSTEM));
		const e = mustFail(
			transition(
				pending,
				{ type: "REJECT_ITEM", ...SESSION, reason: "MISMATCH" },
				ctx(BUYER),
			),
		);
		expect(e.code).toBe("CONFLICT");
		expect(e.alert).toBe("operations");
	});

	test("AT-14: a repeated identical rejection is idempotent", () => {
		const r = rejected();
		const again = must(
			transition(
				r,
				{ type: "REJECT_ITEM", ...SESSION, reason: "NOT_SATISFIED" },
				ctx(BUYER),
			),
		);
		expect(again.duplicate).toBe(true);
		expect(again.order).toBe(r);
	});
});
