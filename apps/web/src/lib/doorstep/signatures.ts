/**
 * Doorstep proofs (docs/AUTH.md "Doorstep: check-in vs acceptance", PRD §12.3, §13.1).
 *
 * - Inspection token: issued when the agent starts an inspection, delivered ONLY to the
 *   buyer's authenticated client. HMAC-signed with its own purpose label and bound to the
 *   order, session, nonce, frozen agreement hash, buyer and expiry.
 * - Agent device signatures: the agent app signs custody events with a device-bound ECDSA
 *   P-256 key, so a handback recorded offline can be verified when it syncs. An unsigned
 *   or invalid event never counts as custody.
 */
import { err, ok, type Result } from "@align/domain";

const encoder = new TextEncoder();
const PURPOSE = "align.inspection.v1.";

export interface InspectionClaims {
	readonly orderId: string;
	readonly sessionId: string;
	readonly nonce: string;
	readonly agreementHash: string;
	readonly buyerId: string;
	readonly expiresAt: number;
}

const toB64 = (bytes: Uint8Array) =>
	btoa(String.fromCharCode(...bytes))
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "");
const fromB64 = (text: string): Uint8Array<ArrayBuffer> | null => {
	if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
	try {
		return Uint8Array.from(
			atob(
				text.replace(/-/g, "+").replace(/_/g, "/") +
					"===".slice((text.length + 3) % 4),
			),
			(c) => c.charCodeAt(0),
		);
	} catch {
		return null;
	}
};

export const randomId = (): string =>
	Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
		b.toString(16).padStart(2, "0"),
	).join("");

async function key(secret: string, usage: KeyUsage): Promise<CryptoKey> {
	if (secret.length < 32)
		throw new RangeError("INSPECTION_SECRET must be at least 32 characters");
	return crypto.subtle.importKey(
		"raw",
		encoder.encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		[usage],
	);
}

export async function issueInspectionToken(
	claims: InspectionClaims,
	secret: string,
): Promise<string> {
	const payload = toB64(encoder.encode(JSON.stringify(claims)));
	const sig = await crypto.subtle.sign(
		"HMAC",
		await key(secret, "sign"),
		encoder.encode(PURPOSE + payload),
	);
	return `${payload}.${toB64(new Uint8Array(sig))}`;
}

export type TokenError = "malformed" | "bad_signature" | "expired";

export async function readInspectionToken(
	token: string,
	secret: string,
	now: number,
): Promise<Result<InspectionClaims, TokenError>> {
	const [payload, sigText, extra] = token.split(".");
	const sig = sigText === undefined ? null : fromB64(sigText);
	if (payload === undefined || sig === null || extra !== undefined)
		return err("malformed");
	if (
		!(await crypto.subtle.verify(
			"HMAC",
			await key(secret, "verify"),
			sig,
			encoder.encode(PURPOSE + payload),
		))
	)
		return err("bad_signature");
	const bytes = fromB64(payload);
	if (bytes === null) return err("malformed");
	const claims = JSON.parse(
		new TextDecoder().decode(bytes),
	) as InspectionClaims;
	if (now >= claims.expiresAt) return err("expired");
	return ok(claims);
}

export interface CustodyEvent {
	readonly orderId: string;
	readonly parcelId: string;
	readonly deviceId: string;
	readonly at: number;
}

const ECDSA = { name: "ECDSA", namedCurve: "P-256" } as const;
const SIGN = { name: "ECDSA", hash: "SHA-256" } as const;
const canonical = (e: CustodyEvent) =>
	JSON.stringify([e.orderId, e.parcelId, e.deviceId, e.at]);

/** Agent app side (shown for the sandbox): sign a custody event with the device key. */
export async function signCustodyEvent(
	event: CustodyEvent,
	privateKey: CryptoKey,
): Promise<string> {
	return toB64(
		new Uint8Array(
			await crypto.subtle.sign(
				SIGN,
				privateKey,
				encoder.encode(canonical(event)),
			),
		),
	);
}

/** Server side: verify against the public key registered for that agent device. */
export async function verifyCustodyEvent(
	event: CustodyEvent,
	signature: string,
	publicKeyJwk: JsonWebKey,
): Promise<boolean> {
	const sig = fromB64(signature);
	if (sig === null) return false;
	const publicKey = await crypto.subtle.importKey(
		"jwk",
		publicKeyJwk,
		ECDSA,
		false,
		["verify"],
	);
	return crypto.subtle.verify(
		SIGN,
		publicKey,
		sig,
		encoder.encode(canonical(event)),
	);
}

export async function newDeviceKeyPair(): Promise<{
	privateKey: CryptoKey;
	publicJwk: JsonWebKey;
}> {
	const pair = (await crypto.subtle.generateKey(ECDSA, true, [
		"sign",
		"verify",
	])) as CryptoKeyPair;
	return {
		privateKey: pair.privateKey,
		publicJwk: await crypto.subtle.exportKey("jwk", pair.publicKey),
	};
}
