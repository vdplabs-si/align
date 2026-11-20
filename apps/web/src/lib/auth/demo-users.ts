/**
 * Sandbox identity provider (runbook §6). Seeded demo users per role, each with their OWN
 * PIN, used for sign-in and step-up. Off unless SANDBOX_AUTH_ENABLED=true and never in
 * production. Failed attempts lock a user out for 15 minutes (network-level rate limits
 * sit in front, e.g. Cloud Armor). Replaced by Identity Platform before a real deployment.
 */
import { err, ok, type Result } from "@align/domain";
import type { Role, Session } from "./session";

export interface DemoUser {
	readonly userId: string;
	readonly role: Role;
	readonly displayName: string;
}

export const DEMO_USERS: readonly DemoUser[] = [
	{ userId: "demo-buyer", role: "buyer", displayName: "Asha (demo buyer)" },
	{ userId: "demo-seller", role: "seller", displayName: "Ravi (demo seller)" },
	{ userId: "demo-agent", role: "agent", displayName: "Courier agent (demo)" },
	{ userId: "demo-reviewer", role: "reviewer", displayName: "Reviewer (demo)" },
	{
		userId: "demo-payops",
		role: "payment_ops",
		displayName: "Payment operations (demo)",
	},
];

/** The server-side role record; authorization reads this, never the role inside a token. */
export const roleOf = (userId: string): Role | undefined =>
	DEMO_USERS.find((u) => u.userId === userId)?.role;

export const SESSION_TTL_MS: Readonly<Record<Role, number>> = {
	buyer: 7 * 24 * 3_600_000,
	seller: 7 * 24 * 3_600_000,
	agent: 12 * 3_600_000,
	reviewer: 8 * 3_600_000,
	payment_ops: 8 * 3_600_000,
};

export function sandboxAuthEnabled(env: {
	readonly SANDBOX_AUTH_ENABLED?: string | undefined;
	readonly ALIGN_ENV?: string | undefined;
}): boolean {
	return env.SANDBOX_AUTH_ENABLED === "true" && env.ALIGN_ENV !== "production";
}

/** userId -> that user's PIN (at least 8 digits), e.g. from SANDBOX_DEMO_PINS as JSON. */
export type DemoPins = Readonly<Record<string, string>>;

export function parseDemoPins(raw: string | undefined): DemoPins {
	if (!raw) return {};
	const parsed: unknown = JSON.parse(raw);
	if (typeof parsed !== "object" || parsed === null) return {};
	return Object.fromEntries(
		Object.entries(parsed).filter(
			([, pin]) => typeof pin === "string" && /^\d{8,}$/.test(pin),
		),
	) as DemoPins;
}

const MAX_FAILURES = 5;
const LOCK_WINDOW_MS = 15 * 60_000;

/** Counts failed PIN attempts per user. In-memory for the sandbox. */
export class AttemptLimiter {
	private readonly failures = new Map<string, number[]>();

	isLocked(key: string, now: number): boolean {
		return this.recent(key, now).length >= MAX_FAILURES;
	}

	fail(key: string, now: number): void {
		this.failures.set(key, [...this.recent(key, now), now]);
	}

	reset(key: string): void {
		this.failures.delete(key);
	}

	private recent(key: string, now: number): number[] {
		return (this.failures.get(key) ?? []).filter(
			(t) => now - t < LOCK_WINDOW_MS,
		);
	}
}

/** Constant-time comparison over the longer of the two inputs. */
function sameText(a: string, b: string): boolean {
	const x = new TextEncoder().encode(a);
	const y = new TextEncoder().encode(b);
	let diff = x.length ^ y.length;
	for (let i = 0; i < Math.max(x.length, y.length); i++)
		diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
	return diff === 0;
}

export type SignInError =
	| "unknown_user"
	| "wrong_pin"
	| "pin_not_configured"
	| "locked";

function checkPin(
	userId: string,
	pin: string,
	pins: DemoPins,
	limiter: AttemptLimiter,
	now: number,
): Result<true, SignInError> {
	const expected = pins[userId];
	if (expected === undefined || !/^\d{8,}$/.test(expected))
		return err("pin_not_configured");
	if (limiter.isLocked(userId, now)) return err("locked");
	if (!sameText(pin, expected)) {
		limiter.fail(userId, now);
		return err("wrong_pin");
	}
	limiter.reset(userId);
	return ok(true);
}

const newSessionId = (): string =>
	Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
		b.toString(16).padStart(2, "0"),
	).join("");

export function signInDemo(
	userId: string,
	pin: string,
	pins: DemoPins,
	now: number,
	limiter: AttemptLimiter,
): Result<Session, SignInError> {
	const role = roleOf(userId);
	if (role === undefined) return err("unknown_user");
	const pinOk = checkPin(userId, pin, pins, limiter, now);
	if (!pinOk.ok) return pinOk;
	return ok({
		sid: newSessionId(),
		userId,
		role,
		authTime: now,
		expiresAt: now + SESSION_TTL_MS[role],
	});
}

/** Step-up re-authentication with the session owner's own PIN, on their own device. */
export function stepUp(
	session: Session,
	pin: string,
	pins: DemoPins,
	now: number,
	limiter: AttemptLimiter,
): Result<Session, SignInError> {
	const pinOk = checkPin(session.userId, pin, pins, limiter, now);
	if (!pinOk.ok) return pinOk;
	return ok({ ...session, authTime: now });
}
