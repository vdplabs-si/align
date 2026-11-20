import { describe, expect, test } from "bun:test";
import {
	DEMO_USERS,
	SESSION_TTL_MS,
	signInDemo,
	stepUp,
} from "../src/lib/auth/demo-users";
import {
	clearSessionCookieHeader,
	isSameOriginRequest,
	isStepUpFresh,
	openSession,
	type Session,
	sealSession,
	sessionCookieHeader,
} from "../src/lib/auth/session";

const SECRET = "test-session-secret-0123456789-abcdef";
const T0 = 1_800_000_000_000;
const PIN = "246810";
const session: Session = {
	userId: "demo-buyer",
	role: "buyer",
	authTime: T0,
	expiresAt: T0 + 3_600_000,
};

describe("signed session cookies", () => {
	test("FR-01: a sealed session opens with the same secret", async () => {
		const token = await sealSession(session, SECRET);
		expect(await openSession(token, SECRET, T0)).toEqual({
			ok: true,
			value: session,
		});
	});

	test("FR-01: a session with an edited role or user is rejected", async () => {
		const token = await sealSession(session, SECRET);
		const [, sig] = token.split(".");
		const forged = btoa(
			JSON.stringify({ ...session, role: "reviewer" }),
		).replace(/=+$/, "");
		expect(await openSession(`${forged}.${sig}`, SECRET, T0)).toEqual({
			ok: false,
			error: "bad_signature",
		});
		expect(
			await openSession(token, "another-secret-0123456789-abcdefghij", T0),
		).toEqual({
			ok: false,
			error: "bad_signature",
		});
	});

	test("FR-01: expired, malformed and extra-field sessions are rejected", async () => {
		const token = await sealSession(session, SECRET);
		expect(await openSession(token, SECRET, session.expiresAt)).toEqual({
			ok: false,
			error: "expired",
		});
		for (const bad of ["", "abc", "a.b.c", "!!.??"])
			expect((await openSession(bad, SECRET, T0)).ok).toBe(false);
		const extra = await sealSession(
			{ ...session, admin: true } as Session,
			SECRET,
		);
		expect(await openSession(extra, SECRET, T0)).toEqual({
			ok: false,
			error: "malformed",
		});
	});

	test("a short signing secret is refused", async () => {
		await expect(sealSession(session, "short")).rejects.toThrow(RangeError);
	});

	test("the cookie is __Host-, Secure, HttpOnly and SameSite=Lax", () => {
		const header = sessionCookieHeader("v", 60);
		expect(header).toBe(
			"__Host-align_session=v; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=60",
		);
		expect(clearSessionCookieHeader()).toContain("Max-Age=0");
	});
});

describe("step-up and request origin", () => {
	test("step-up is fresh for 5 minutes after the last interactive sign-in", () => {
		expect(isStepUpFresh(session, T0 + 300_000)).toBe(true);
		expect(isStepUpFresh(session, T0 + 300_001)).toBe(false);
		expect(isStepUpFresh(session, T0 - 1)).toBe(false);
	});

	test("state-changing requests must come from our own origin", () => {
		expect(isSameOriginRequest("GET", null, "https://align.test")).toBe(true);
		expect(
			isSameOriginRequest("POST", "https://align.test", "https://align.test"),
		).toBe(true);
		expect(
			isSameOriginRequest("POST", "https://evil.test", "https://align.test"),
		).toBe(false);
		expect(isSameOriginRequest("post", null, "https://align.test")).toBe(false);
	});
});

describe("sandbox identity provider", () => {
	test("FR-01: demo users sign in with the demo PIN and get their role from the server record", () => {
		const out = signInDemo("demo-agent", PIN, PIN, T0);
		expect(out).toEqual({
			ok: true,
			value: {
				userId: "demo-agent",
				role: "agent",
				authTime: T0,
				expiresAt: T0 + SESSION_TTL_MS.agent,
			},
		});
		expect(DEMO_USERS.map((u) => u.role)).toEqual([
			"buyer",
			"seller",
			"agent",
			"reviewer",
			"payment_ops",
		]);
	});

	test("sign-in fails for an unknown user, a wrong PIN or an unconfigured PIN", () => {
		expect(signInDemo("mallory", PIN, PIN, T0)).toEqual({
			ok: false,
			error: "unknown_user",
		});
		expect(signInDemo("demo-buyer", "000000", PIN, T0)).toEqual({
			ok: false,
			error: "wrong_pin",
		});
		expect(signInDemo("demo-buyer", "", "", T0)).toEqual({
			ok: false,
			error: "pin_not_configured",
		});
	});

	test("step-up refreshes authTime only with the correct PIN", () => {
		expect(stepUp(session, PIN, PIN, T0 + 9_000)).toEqual({
			ok: true,
			value: { ...session, authTime: T0 + 9_000 },
		});
		expect(stepUp(session, "111111", PIN, T0 + 9_000)).toEqual({
			ok: false,
			error: "wrong_pin",
		});
	});
});
