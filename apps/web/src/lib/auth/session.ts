/**
 * Sandbox sessions (docs/AUTH.md "Sessions", runbook §6 AUTH-1/2).
 *
 * A session is an HMAC-SHA256-signed token in a `__Host-` cookie: Secure, HttpOnly,
 * SameSite=Lax, Path=/. The signature covers a purpose label, so a key reused elsewhere
 * cannot mint sessions. Verification uses WebCrypto's constant-time `verify`. Each session
 * has a random id checked against a revocation store, and the role is re-read from the
 * server-side user record on every request: a token never grants a role by itself.
 */
import { err, ok, type Result } from "@align/domain";

export const ROLES = [
	"buyer",
	"seller",
	"agent",
	"reviewer",
	"payment_ops",
] as const;
export type Role = (typeof ROLES)[number];

export interface Session {
	readonly sid: string;
	readonly userId: string;
	readonly role: Role;
	/** Epoch ms of the last interactive authentication (sign-in or step-up). */
	readonly authTime: number;
	readonly expiresAt: number;
}

export type SessionError =
	| "malformed"
	| "bad_signature"
	| "expired"
	| "revoked"
	| "stale_role";

export const SESSION_COOKIE = "__Host-align_session";
export const STEP_UP_MAX_AGE_MS = 300_000;
const PURPOSE = "align.session.v1.";
const MIN_SECRET_LENGTH = 32;

const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
	let binary = "";
	for (const b of bytes) binary += String.fromCharCode(b);
	return btoa(binary)
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
	if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
	const padded =
		text.replace(/-/g, "+").replace(/_/g, "/") +
		"===".slice((text.length + 3) % 4);
	try {
		return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
	} catch {
		return null;
	}
}

async function hmacKey(secret: string): Promise<CryptoKey> {
	if (secret.length < MIN_SECRET_LENGTH)
		throw new RangeError("SESSION_SECRET must be at least 32 characters");
	return crypto.subtle.importKey(
		"raw",
		encoder.encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign", "verify"],
	);
}

function isSession(value: unknown): value is Session {
	if (typeof value !== "object" || value === null) return false;
	const v = value as {
		sid?: unknown;
		userId?: unknown;
		role?: unknown;
		authTime?: unknown;
		expiresAt?: unknown;
	};
	return (
		typeof v.sid === "string" &&
		/^[0-9a-f]{32}$/.test(v.sid) &&
		typeof v.userId === "string" &&
		v.userId.length > 0 &&
		typeof v.role === "string" &&
		(ROLES as readonly string[]).includes(v.role) &&
		Number.isSafeInteger(v.authTime) &&
		Number.isSafeInteger(v.expiresAt) &&
		Object.keys(value).length === 5
	);
}

export async function sealSession(
	session: Session,
	secret: string,
): Promise<string> {
	const payload = toBase64Url(encoder.encode(JSON.stringify(session)));
	const signature = await crypto.subtle.sign(
		"HMAC",
		await hmacKey(secret),
		encoder.encode(PURPOSE + payload),
	);
	return `${payload}.${toBase64Url(new Uint8Array(signature))}`;
}

export async function openSession(
	token: string,
	secret: string,
	now: number,
): Promise<Result<Session, SessionError>> {
	const parts = token.split(".");
	const payload = parts[0];
	const signature =
		parts.length === 2 && parts[1] !== undefined
			? fromBase64Url(parts[1])
			: null;
	if (payload === undefined || signature === null) return err("malformed");
	const valid = await crypto.subtle.verify(
		"HMAC",
		await hmacKey(secret),
		signature,
		encoder.encode(PURPOSE + payload),
	);
	if (!valid) return err("bad_signature");
	const bytes = fromBase64Url(payload);
	if (bytes === null) return err("malformed");
	let parsed: unknown;
	try {
		parsed = JSON.parse(new TextDecoder().decode(bytes));
	} catch {
		return err("malformed");
	}
	if (!isSession(parsed)) return err("malformed");
	if (now >= parsed.expiresAt) return err("expired");
	return ok(parsed);
}

/** Server-side revocation: sign-out, role change and suspension revoke a session id. */
export interface SessionStore {
	isRevoked(sid: string): boolean;
	revoke(sid: string): void;
}

export class MemorySessionStore implements SessionStore {
	private readonly revoked = new Set<string>();
	isRevoked(sid: string): boolean {
		return this.revoked.has(sid);
	}
	revoke(sid: string): void {
		this.revoked.add(sid);
	}
}

/** Opens a session and checks it is still live and that the user still holds the role. */
export async function resolveSession(
	token: string,
	secret: string,
	now: number,
	store: SessionStore,
	roleOf: (userId: string) => Role | undefined,
): Promise<Result<Session, SessionError>> {
	const opened = await openSession(token, secret, now);
	if (!opened.ok) return opened;
	if (store.isRevoked(opened.value.sid)) return err("revoked");
	if (roleOf(opened.value.userId) !== opened.value.role)
		return err("stale_role");
	return opened;
}

export function sessionCookieHeader(
	value: string,
	maxAgeSeconds: number,
): string {
	return `${SESSION_COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

export function clearSessionCookieHeader(): string {
	return `${SESSION_COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`;
}

/** True when the last interactive authentication is recent enough for an irreversible action. */
export function isStepUpFresh(
	session: Session,
	now: number,
	maxAgeMs = STEP_UP_MAX_AGE_MS,
): boolean {
	return now >= session.authTime && now - session.authTime <= maxAgeMs;
}

/** CSRF defence for state-changing requests: the Origin header must be our own origin. */
export function isSameOriginRequest(
	method: string,
	originHeader: string | null,
	expectedOrigin: string,
): boolean {
	if (["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase())) return true;
	return originHeader !== null && originHeader === expectedOrigin;
}
