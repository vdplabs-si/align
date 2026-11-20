/**
 * Sandbox identity provider (runbook §6): seeded demo users per role and a demo PIN for
 * sign-in and step-up. Replaced by Identity Platform before any real deployment.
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

export const SESSION_TTL_MS: Readonly<Record<Role, number>> = {
	buyer: 7 * 24 * 3_600_000,
	seller: 7 * 24 * 3_600_000,
	agent: 12 * 3_600_000,
	reviewer: 8 * 3_600_000,
	payment_ops: 8 * 3_600_000,
};

/** Constant-time string comparison (length is not secret here: PINs are fixed-length). */
function sameText(a: string, b: string): boolean {
	const x = new TextEncoder().encode(a);
	const y = new TextEncoder().encode(b);
	let diff = x.length ^ y.length;
	for (let i = 0; i < Math.max(x.length, y.length); i++)
		diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
	return diff === 0;
}

export type SignInError = "unknown_user" | "wrong_pin" | "pin_not_configured";

function checkPin(pin: string, expectedPin: string): Result<true, SignInError> {
	if (!/^\d{6,}$/.test(expectedPin)) return err("pin_not_configured");
	return sameText(pin, expectedPin) ? ok(true) : err("wrong_pin");
}

export function signInDemo(
	userId: string,
	pin: string,
	expectedPin: string,
	now: number,
): Result<Session, SignInError> {
	const user = DEMO_USERS.find((u) => u.userId === userId);
	if (user === undefined) return err("unknown_user");
	const pinOk = checkPin(pin, expectedPin);
	if (!pinOk.ok) return pinOk;
	return ok({
		userId: user.userId,
		role: user.role,
		authTime: now,
		expiresAt: now + SESSION_TTL_MS[user.role],
	});
}

/** Step-up re-authentication: proves the person is present now, on their own device. */
export function stepUp(
	session: Session,
	pin: string,
	expectedPin: string,
	now: number,
): Result<Session, SignInError> {
	const pinOk = checkPin(pin, expectedPin);
	if (!pinOk.ok) return pinOk;
	return ok({ ...session, authTime: now });
}
