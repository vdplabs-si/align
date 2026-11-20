/**
 * Payment-provider webhook boundary (SECURITY.md "Money", ledger provider-boundary notes).
 *
 * The only path from an HTTP callback to the ledger:
 *  1. HMAC-SHA256 over `${timestamp}.${rawBody}` (exact bytes), compared in constant time,
 *     with a key id so secrets can rotate;
 *  2. timestamp within a 5-minute tolerance;
 *  3. strict payload shape, INR only, our merchant account only, amounts as integer paise;
 *  4. a deduplicating inbox keyed by provider event id with a payload hash;
 *  5. `markVerified`, which freezes and registers the event for the domain ledger.
 * Browser redirects and polling results never reach this path (AT-05).
 */
import { err, ok, type Paise, type Result } from "@align/domain";
import {
	markVerified,
	type ProviderEvent,
	type Verified,
} from "@align/domain/provider-boundary";

export const SIGNATURE_HEADER = "x-align-sandbox-signature";
export const TOLERANCE_MS = 5 * 60_000;

export type WebhookError =
	| "missing_signature"
	| "unknown_key"
	| "bad_signature"
	| "stale_timestamp"
	| "malformed_payload"
	| "wrong_currency"
	| "wrong_account"
	| "duplicate"
	| "event_id_conflict";

const encoder = new TextEncoder();

const hex = (bytes: ArrayBuffer): string =>
	Array.from(new Uint8Array(bytes), (b) =>
		b.toString(16).padStart(2, "0"),
	).join("");

async function hmacKey(secret: string, usage: KeyUsage): Promise<CryptoKey> {
	if (secret.length < 32)
		throw new RangeError("webhook secrets must be at least 32 characters");
	return crypto.subtle.importKey(
		"raw",
		encoder.encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		[usage],
	);
}

function fromHex(text: string): Uint8Array<ArrayBuffer> | null {
	if (!/^(?:[0-9a-f]{2})+$/.test(text)) return null;
	return Uint8Array.from(text.match(/../g) ?? [], (h) =>
		Number.parseInt(h, 16),
	);
}

/** Produces the signature header for a raw body (used by the sandbox provider and tests). */
export async function signWebhook(
	rawBody: string,
	keyId: string,
	secret: string,
	nowMs: number,
): Promise<string> {
	const t = Math.floor(nowMs / 1000);
	const sig = await crypto.subtle.sign(
		"HMAC",
		await hmacKey(secret, "sign"),
		encoder.encode(`${t}.${rawBody}`),
	);
	return `t=${t},kid=${keyId},v1=${hex(sig)}`;
}

/** Provider event ids with the SHA-256 of the raw payload; durable unique constraint in production. */
export interface WebhookInbox {
	record(
		eventId: string,
		payloadHash: string,
	): "new" | "duplicate" | "conflict";
}

export class MemoryWebhookInbox implements WebhookInbox {
	private readonly seen = new Map<string, string>();
	record(
		eventId: string,
		payloadHash: string,
	): "new" | "duplicate" | "conflict" {
		const previous = this.seen.get(eventId);
		if (previous === undefined) {
			this.seen.set(eventId, payloadHash);
			return "new";
		}
		return previous === payloadHash ? "duplicate" : "conflict";
	}
}

export interface WebhookConfig {
	/** key id -> secret; several entries during rotation. */
	readonly secrets: ReadonlyMap<string, string>;
	readonly merchantAccount: string;
}

interface Payload {
	readonly id: string;
	readonly type: ProviderEvent["type"];
	readonly account: string;
	readonly currency: string;
	readonly reference: string;
	readonly amount?: number;
}

const EVENT_TYPES: ReadonlySet<string> = new Set([
	"TOPUP_CONFIRMED",
	"TOPUP_FAILED",
	"PAYOUT_CONFIRMED",
	"PAYOUT_FAILED",
	"REFUND_CONFIRMED",
	"REFUND_FAILED",
]);
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function parsePayload(raw: string): Payload | null {
	let data: unknown;
	try {
		data = JSON.parse(raw);
	} catch {
		return null;
	}
	if (typeof data !== "object" || data === null) return null;
	const v = data as {
		id?: unknown;
		type?: unknown;
		account?: unknown;
		currency?: unknown;
		reference?: unknown;
		amount?: unknown;
	};
	const allowed = new Set([
		"id",
		"type",
		"account",
		"currency",
		"reference",
		"amount",
	]);
	if (Object.keys(data).some((k) => !allowed.has(k))) return null;
	if (typeof v.id !== "string" || !ID.test(v.id)) return null;
	if (typeof v.type !== "string" || !EVENT_TYPES.has(v.type)) return null;
	if (typeof v.account !== "string" || typeof v.currency !== "string")
		return null;
	if (typeof v.reference !== "string" || !ID.test(v.reference)) return null;
	const needsAmount = v.type.endsWith("_CONFIRMED");
	if (needsAmount !== (v.amount !== undefined)) return null;
	if (
		v.amount !== undefined &&
		!(
			typeof v.amount === "number" &&
			Number.isSafeInteger(v.amount) &&
			v.amount > 0
		)
	)
		return null;
	return {
		id: v.id,
		type: v.type as ProviderEvent["type"],
		account: v.account,
		currency: v.currency,
		reference: v.reference,
		...(typeof v.amount === "number" ? { amount: v.amount } : {}),
	};
}

function toEvent(p: Payload): ProviderEvent {
	// markVerified re-validates amounts as positive integer paise at runtime.
	const amount = p.amount as Paise;
	switch (p.type) {
		case "TOPUP_CONFIRMED":
			return {
				type: p.type,
				eventId: p.id,
				providerTxnId: p.reference,
				amount,
			};
		case "TOPUP_FAILED":
			return { type: p.type, eventId: p.id, providerTxnId: p.reference };
		case "PAYOUT_CONFIRMED":
		case "REFUND_CONFIRMED":
			return { type: p.type, eventId: p.id, orderId: p.reference, amount };
		case "PAYOUT_FAILED":
		case "REFUND_FAILED":
			return { type: p.type, eventId: p.id, orderId: p.reference };
	}
}

export async function verifyWebhook(
	rawBody: string,
	signatureHeader: string | null,
	config: WebhookConfig,
	inbox: WebhookInbox,
	nowMs: number,
): Promise<Result<Verified<ProviderEvent>, WebhookError>> {
	let t = Number.NaN;
	let kid = "";
	let signature: Uint8Array<ArrayBuffer> | null = null;
	for (const pair of (signatureHeader ?? "").split(",")) {
		const [key, value = ""] = pair.split("=", 2);
		if (key === "t") t = Number(value);
		else if (key === "kid") kid = value;
		else if (key === "v1") signature = fromHex(value);
	}
	if (!Number.isSafeInteger(t) || signature === null || !kid)
		return err("missing_signature");
	const secret = config.secrets.get(kid);
	if (secret === undefined) return err("unknown_key");
	const valid = await crypto.subtle.verify(
		"HMAC",
		await hmacKey(secret, "verify"),
		signature,
		encoder.encode(`${t}.${rawBody}`),
	);
	if (!valid) return err("bad_signature");
	if (Math.abs(nowMs - t * 1000) > TOLERANCE_MS) return err("stale_timestamp");

	const payload = parsePayload(rawBody);
	if (payload === null) return err("malformed_payload");
	if (payload.currency !== "INR") return err("wrong_currency");
	if (payload.account !== config.merchantAccount) return err("wrong_account");

	const hash = hex(
		await crypto.subtle.digest("SHA-256", encoder.encode(rawBody)),
	);
	const seen = inbox.record(payload.id, hash);
	if (seen === "duplicate") return err("duplicate");
	if (seen === "conflict") return err("event_id_conflict");
	return ok(markVerified(toEvent(payload)));
}
