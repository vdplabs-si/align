import { describe, expect, test } from "bun:test";
import {
	AttemptLimiter,
	DEMO_USERS,
	parseDemoPins,
	roleOf,
	SESSION_TTL_MS,
	sandboxAuthEnabled,
	signInDemo,
	stepUp,
} from "../src/lib/auth/demo-users";
import {
	clearSessionCookieHeader,
	isSameOriginRequest,
	isStepUpFresh,
	MemorySessionStore,
	openSession,
	resolveSession,
	type Session,
	sealSession,
	sessionCookieHeader,
} from "../src/lib/auth/session";

const SECRET = "test-session-secret-0123456789-abcdef";
const T0 = 1_800_000_000_000;
const PINS = {
	"demo-buyer": "24681012",
	"demo-agent": "97531135",
	"demo-payops": "11223344",
};
const session: Session = {
	sid: "0123456789abcdef0123456789abcdef",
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

	test("FR-01: a session with an edited role or user, or another secret, is rejected", async () => {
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
			(await openSession(token, "another-secret-0123456789-abcdefghij", T0)).ok,
		).toBe(false);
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

	test("FR-01: a revoked session or one whose role changed on the server is refused", async () => {
		const token = await sealSession(session, SECRET);
		const store = new MemorySessionStore();
		expect((await resolveSession(token, SECRET, T0, store, roleOf)).ok).toBe(
			true,
		);
		expect(
			await resolveSession(token, SECRET, T0, store, () => "seller"),
		).toEqual({ ok: false, error: "stale_role" });
		store.revoke(session.sid);
		expect(await resolveSession(token, SECRET, T0, store, roleOf)).toEqual({
			ok: false,
			error: "revoked",
		});
	});

	test("a short signing secret is refused", async () => {
		await expect(sealSession(session, "short")).rejects.toThrow(RangeError);
	});

	test("the cookie is __Host-, Secure, HttpOnly and SameSite=Lax", () => {
		expect(sessionCookieHeader("v", 60)).toBe(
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
	test("FR-01: demo users sign in with their own PIN and get their role from the server record", () => {
		const out = signInDemo(
			"demo-agent",
			PINS["demo-agent"],
			PINS,
			T0,
			new AttemptLimiter(),
		);
		if (!out.ok) throw new Error(out.error);
		expect(out.value).toMatchObject({
			userId: "demo-agent",
			role: "agent",
			authTime: T0,
		});
		expect(out.value.expiresAt).toBe(T0 + SESSION_TTL_MS.agent);
		expect(out.value.sid).toMatch(/^[0-9a-f]{32}$/);
		expect(DEMO_USERS.map((u) => u.role)).toEqual([
			"buyer",
			"seller",
			"agent",
			"reviewer",
			"payment_ops",
		]);
	});

	test("AT-08: the agent's PIN cannot sign in or step up as the buyer", () => {
		const limiter = new AttemptLimiter();
		expect(
			signInDemo("demo-buyer", PINS["demo-agent"], PINS, T0, limiter),
		).toEqual({ ok: false, error: "wrong_pin" });
		expect(stepUp(session, PINS["demo-agent"], PINS, T0, limiter)).toEqual({
			ok: false,
			error: "wrong_pin",
		});
		expect(
			stepUp(session, PINS["demo-buyer"], PINS, T0 + 9_000, limiter),
		).toEqual({
			ok: true,
			value: { ...session, authTime: T0 + 9_000 },
		});
	});

	test("repeated wrong PINs lock the user out for 15 minutes", () => {
		const limiter = new AttemptLimiter();
		for (let i = 0; i < 5; i++)
			signInDemo("demo-payops", "00000000", PINS, T0, limiter);
		expect(
			signInDemo("demo-payops", PINS["demo-payops"], PINS, T0, limiter),
		).toEqual({ ok: false, error: "locked" });
		expect(
			signInDemo(
				"demo-payops",
				PINS["demo-payops"],
				PINS,
				T0 + 15 * 60_000,
				limiter,
			).ok,
		).toBe(true);
	});

	test("sign-in fails for unknown users and for users without a configured PIN", () => {
		const limiter = new AttemptLimiter();
		expect(signInDemo("mallory", "12345678", PINS, T0, limiter)).toEqual({
			ok: false,
			error: "unknown_user",
		});
		expect(signInDemo("demo-seller", "12345678", PINS, T0, limiter)).toEqual({
			ok: false,
			error: "pin_not_configured",
		});
	});

	test("demo sign-in is off unless enabled, never in production, and PINs need 8+ digits", () => {
		expect(sandboxAuthEnabled({})).toBe(false);
		expect(sandboxAuthEnabled({ SANDBOX_AUTH_ENABLED: "true" })).toBe(true);
		expect(
			sandboxAuthEnabled({
				SANDBOX_AUTH_ENABLED: "true",
				ALIGN_ENV: "production",
			}),
		).toBe(false);
		expect(
			parseDemoPins('{"demo-buyer":"12345678","demo-agent":"123"}'),
		).toEqual({ "demo-buyer": "12345678" });
		expect(parseDemoPins(undefined)).toEqual({});
	});
});
