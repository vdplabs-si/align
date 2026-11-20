/**
 * Listing photo rules (FR-02, W04, SECURITY.md "Evidence and media").
 *
 * 3 to 8 photos; JPEG or PNG only, identified by content (magic bytes), not by the
 * declared type; at most 10 MB each; metadata (EXIF incl. GPS location, XMP, IPTC, PNG
 * text chunks) is removed before storage. Object names are server-generated.
 */
import { err, ok, type Result } from "@align/domain";

export const MIN_PHOTOS = 3;
export const MAX_PHOTOS = 8;
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

export type ImageType = "jpeg" | "png";
export interface UploadedPhoto {
	readonly bytes: Uint8Array;
	readonly declaredType: string;
}
export type PhotoError =
	| {
			readonly code: "too_few_photos" | "too_many_photos";
			readonly count: number;
	  }
	| {
			readonly code:
				| "empty"
				| "too_large"
				| "unsupported_type"
				| "type_mismatch";
			readonly index: number;
	  };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const MIME: Readonly<Record<ImageType, string>> = {
	jpeg: "image/jpeg",
	png: "image/png",
};

export function sniffImageType(bytes: Uint8Array): ImageType | null {
	if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
		return "jpeg";
	if (PNG_SIGNATURE.every((b, i) => bytes[i] === b)) return "png";
	return null;
}

export function validatePhotoSet(
	photos: readonly UploadedPhoto[],
): Result<ImageType[], PhotoError> {
	if (photos.length < MIN_PHOTOS)
		return err({ code: "too_few_photos", count: photos.length });
	if (photos.length > MAX_PHOTOS)
		return err({ code: "too_many_photos", count: photos.length });
	const types: ImageType[] = [];
	for (const [index, photo] of photos.entries()) {
		if (photo.bytes.length === 0) return err({ code: "empty", index });
		if (photo.bytes.length > MAX_PHOTO_BYTES)
			return err({ code: "too_large", index });
		const type = sniffImageType(photo.bytes);
		if (type === null) return err({ code: "unsupported_type", index });
		if (photo.declaredType.toLowerCase() !== MIME[type])
			return err({ code: "type_mismatch", index });
		types.push(type);
	}
	return ok(types);
}

/** JPEG: drops APP1 (EXIF/XMP, incl. GPS), APP13 (IPTC) and comments before the image data. */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array {
	const out: number[] = [0xff, 0xd8];
	let i = 2;
	while (i + 4 <= bytes.length && bytes[i] === 0xff) {
		const marker = bytes[i + 1] ?? 0;
		if (marker === 0xda) break; // start of scan: the rest is image data
		const length = ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0);
		const end = i + 2 + length;
		if (length < 2 || end > bytes.length) break;
		const drop = marker === 0xe1 || marker === 0xed || marker === 0xfe;
		if (!drop) out.push(...bytes.subarray(i, end));
		i = end;
	}
	out.push(...bytes.subarray(i));
	return Uint8Array.from(out);
}

const PNG_DROP = new Set(["eXIf", "tEXt", "zTXt", "iTXt", "tIME"]);

/** PNG: drops eXIf, text and time chunks. Every chunk carries its own CRC, so others stay valid. */
export function stripPngMetadata(bytes: Uint8Array): Uint8Array {
	const out: number[] = [...bytes.subarray(0, 8)];
	let i = 8;
	while (i + 12 <= bytes.length) {
		const length =
			(((bytes[i] ?? 0) << 24) |
				((bytes[i + 1] ?? 0) << 16) |
				((bytes[i + 2] ?? 0) << 8) |
				(bytes[i + 3] ?? 0)) >>>
			0;
		const type = String.fromCharCode(...bytes.subarray(i + 4, i + 8));
		const end = i + 12 + length;
		if (end > bytes.length) break;
		if (!PNG_DROP.has(type)) out.push(...bytes.subarray(i, end));
		i = end;
	}
	return Uint8Array.from(out);
}

export function scrubMetadata(bytes: Uint8Array, type: ImageType): Uint8Array {
	return type === "jpeg" ? stripJpegMetadata(bytes) : stripPngMetadata(bytes);
}

/** Server-generated, content-addressed storage name: never derived from the user's file name. */
export async function evidenceObjectName(
	listingId: string,
	index: number,
	bytes: Uint8Array,
	type: ImageType,
): Promise<string> {
	const digest = new Uint8Array(
		await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)),
	);
	const hex = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join(
		"",
	);
	return `listings/${listingId}/${index}-${hex.slice(0, 32)}.${type === "jpeg" ? "jpg" : "png"}`;
}
