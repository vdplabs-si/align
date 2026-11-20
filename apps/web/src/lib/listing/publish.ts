/**
 * Seller AI listing studio rules (W04, FR-02, AT-02).
 *
 * The AI may suggest a title, condition or accessory list, but nothing is published until
 * the seller accepted or corrected every suggestion. A published listing is an immutable,
 * hashed version; a later edit creates a new version.
 */
import { canonicalJson, err, ok, type Result } from "@align/domain";
import { MAX_PHOTOS, MIN_PHOTOS } from "./photos";

export type Provenance = "seller_declared" | "ai_suggested";

export interface DraftField<T> {
	readonly value: T;
	readonly provenance: Provenance;
	/** Kept for the audit trail when the seller corrected an AI suggestion. */
	readonly aiSuggestion?: T;
}

export interface ListingDraft {
	readonly listingId: string;
	readonly sellerId: string;
	readonly title: DraftField<string>;
	readonly condition: DraftField<string>;
	readonly accessories: DraftField<readonly string[]>;
	readonly photoRefs: readonly string[];
}

export interface PublishedListing {
	readonly listingId: string;
	readonly sellerId: string;
	readonly version: number;
	readonly title: string;
	readonly condition: string;
	readonly accessories: readonly string[];
	readonly photoRefs: readonly string[];
	readonly hash: string;
}

export type PublishError =
	| "unconfirmed_ai_field"
	| "photo_count"
	| "empty_field";

export const aiSuggest = <T>(value: T): DraftField<T> => ({
	value,
	provenance: "ai_suggested",
	aiSuggestion: value,
});
export const acceptSuggestion = <T>(field: DraftField<T>): DraftField<T> => ({
	...field,
	provenance: "seller_declared",
});
export const correctField = <T>(
	field: DraftField<T>,
	value: T,
): DraftField<T> => ({ ...field, value, provenance: "seller_declared" });

async function sha256Hex(text: string): Promise<string> {
	const digest = new Uint8Array(
		await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
	);
	return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function publishListing(
	draft: ListingDraft,
	version: number,
): Promise<Result<PublishedListing, PublishError>> {
	const fields = [draft.title, draft.condition, draft.accessories];
	if (fields.some((f) => f.provenance !== "seller_declared"))
		return err("unconfirmed_ai_field");
	if (!draft.title.value.trim() || !draft.condition.value.trim())
		return err("empty_field");
	if (
		draft.photoRefs.length < MIN_PHOTOS ||
		draft.photoRefs.length > MAX_PHOTOS
	)
		return err("photo_count");
	const body = {
		listingId: draft.listingId,
		sellerId: draft.sellerId,
		version,
		title: draft.title.value.trim(),
		condition: draft.condition.value.trim(),
		accessories: [...draft.accessories.value],
		photoRefs: [...draft.photoRefs],
	};
	return ok(
		Object.freeze({ ...body, hash: await sha256Hex(canonicalJson(body)) }),
	);
}
