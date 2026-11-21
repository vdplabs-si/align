/**
 * Session cookie handling for pages and form actions (docs/AUTH.md).
 *
 * The cookie holds an HMAC-sealed session; the server re-checks revocation and the
 * user's current role on every request. Sandbox sign-in works only when
 * SANDBOX_AUTH_ENABLED=true outside production and SESSION_SECRET is long enough.
 */
import { cookies } from "next/headers";
import {
	DEMO_USERS,
	type DemoUser,
	roleOf,
	SESSION_TTL_MS,
	sandboxAuthEnabled,
	signInDemo,
} from "../lib/auth/demo-users";
import {
	isStepUpFresh,
	MemorySessionStore,
	resolveSession,
	SESSION_COOKIE,
	type Session,
	sealSession,
} from "../lib/auth/session";
import type { Principal } from "../lib/authz/policy";
import { serverEnv } from "./env";
import { sandbox } from "./sandbox";

const holder = globalThis as typeof globalThis & {
	__alignSessions?: MemorySessionStore;
};
holder.__alignSessions ??= new MemorySessionStore();
const store = holder.__alignSessions;

const sessionSecret = (): string | null => {
	const s = serverEnv().SESSION_SECRET;
	return s !== undefined && s.length >= 32 ? s : null;
};

export const signInAvailable = (): boolean =>
	sandboxAuthEnabled(serverEnv()) && sessionSecret() !== null;

export async function currentSession(): Promise<Session | null> {
	const secret = sessionSecret();
	if (secret === null) return null;
	const token = (await cookies()).get(SESSION_COOKIE)?.value;
	if (token === undefined) return null;
	const out = await resolveSession(token, secret, Date.now(), store, roleOf);
	return out.ok ? out.value : null;
}

export async function currentUser(): Promise<
	(DemoUser & { session: Session }) | null
> {
	const session = await currentSession();
	if (session === null) return null;
	const user = DEMO_USERS.find((u) => u.userId === session.userId);
	return user ? { ...user, session } : null;
}

/** The authorization principal for this request. */
export async function currentPrincipal(): Promise<Principal> {
	const session = await currentSession();
	if (session === null) return { kind: "anonymous" };
	return {
		kind: "user",
		userId: session.userId,
		role: session.role,
		stepUpFresh: isStepUpFresh(session, Date.now()),
	};
}

export async function writeSession(session: Session): Promise<void> {
	const secret = sessionSecret();
	if (secret === null) return;
	(await cookies()).set(SESSION_COOKIE, await sealSession(session, secret), {
		path: "/",
		secure: true,
		httpOnly: true,
		sameSite: "lax",
		maxAge: Math.floor(SESSION_TTL_MS[session.role] / 1000),
	});
}

export async function signIn(
	userId: string,
	pin: string,
): Promise<"ok" | string> {
	if (!signInAvailable()) return "sign_in_disabled";
	const app = await sandbox();
	const out = signInDemo(userId, pin, app.pins, Date.now(), app.limiter);
	if (!out.ok) return out.error;
	await writeSession(out.value);
	return "ok";
}

export async function signOut(): Promise<void> {
	const session = await currentSession();
	if (session !== null) store.revoke(session.sid);
	(await cookies()).delete(SESSION_COOKIE);
}

export const HOME_FOR_ROLE: Readonly<Record<string, string>> = {
	buyer: "/discover",
	seller: "/sell",
	agent: "/agent",
	reviewer: "/review",
	payment_ops: "/ops",
};
