/**
 * Listing photo rules (FR-02, W04, SECURITY.md "Evidence and media").
 *
 * 3 to 8 photos; JPEG or PNG only, identified by content; at most 10 MB and 50 megapixels
 * each. Metadata is removed with a KEEP list: only the structural pieces a decoder needs
 * survive, so EXIF/GPS, XMP, IPTC, maker notes, C2PA, motion-photo trailers and any unknown
 * segment are dropped. Anything malformed is rejected, never copied through. Object names
 * are server-generated.
 */
import { err, ok, type Result } from "@align/domain";

export const MIN_PHOTOS = 3;
export const MAX_PHOTOS = 8;
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const MAX_DIMENSION = 12_000;
export const MAX_PIXELS = 50_000_000;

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
export type ScrubError = "malformed" | "too_many_pixels" | "no_image_data";
export interface ScrubbedImage {
	readonly bytes: Uint8Array<ArrayBuffer>;
	readonly width: number;
	readonly height: number;
}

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

/** Copies the kept byte ranges into one buffer (no per-byte spreading: safe for large files). */
function assemble(
	source: Uint8Array,
	ranges: ReadonlyArray<readonly [number, number]>,
): Uint8Array<ArrayBuffer> {
	const out = new Uint8Array(ranges.reduce((n, [a, b]) => n + (b - a), 0));
	let at = 0;
	for (const [a, b] of ranges) {
		out.set(source.subarray(a, b), at);
		at += b - a;
	}
	return out;
}

const dimensionsOk = (width: number, height: number) =>
	width > 0 &&
	height > 0 &&
	width <= MAX_DIMENSION &&
	height <= MAX_DIMENSION &&
	width * height <= MAX_PIXELS;

const u16 = (b: Uint8Array, i: number) => ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0);
const u32 = (b: Uint8Array, i: number) =>
	(((b[i] ?? 0) << 24) |
		((b[i + 1] ?? 0) << 16) |
		((b[i + 2] ?? 0) << 8) |
		(b[i + 3] ?? 0)) >>>
	0;

const SOF = new Set([
	0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);
/** Structural JPEG segments kept: SOFn, DHT, DAC, DQT, DRI, SOS. Every APPn and COM is dropped. */
const JPEG_KEEP = new Set([...SOF, 0xc4, 0xcc, 0xdb, 0xdd, 0xda]);

export function scrubJpeg(
	bytes: Uint8Array,
): Result<ScrubbedImage, ScrubError> {
	if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return err("malformed");
	const ranges: Array<[number, number]> = [[0, 2]];
	let pos = 2;
	let width = 0;
	let height = 0;
	let sawScan = false;
	for (;;) {
		while (bytes[pos] === 0xff && bytes[pos + 1] === 0xff) pos++; // fill bytes before a marker
		if (pos + 2 > bytes.length || bytes[pos] !== 0xff) return err("malformed");
		const marker = bytes[pos + 1] ?? 0;
		if (marker === 0xd9) {
			if (!sawScan || width === 0) return err("no_image_data");
			ranges.push([pos, pos + 2]); // end of image: anything appended after it is dropped
			return ok({ bytes: assemble(bytes, ranges), width, height });
		}
		if (pos + 4 > bytes.length) return err("malformed");
		const length = u16(bytes, pos + 2);
		const end = pos + 2 + length;
		if (length < 2 || end > bytes.length) return err("malformed");
		if (SOF.has(marker)) {
			if (length < 8) return err("malformed");
			height = u16(bytes, pos + 5);
			width = u16(bytes, pos + 7);
			if (!dimensionsOk(width, height)) return err("too_many_pixels");
		}
		if (JPEG_KEEP.has(marker)) ranges.push([pos, end]);
		pos = end;
		if (marker === 0xda) {
			sawScan = true;
			let i = pos; // entropy-coded data runs until a marker that is not stuffing or a restart
			while (i + 1 < bytes.length) {
				const next = bytes[i + 1] ?? 0;
				if (
					bytes[i] === 0xff &&
					next !== 0x00 &&
					!(next >= 0xd0 && next <= 0xd7)
				)
					break;
				i++;
			}
			if (i + 1 >= bytes.length) return err("malformed");
			ranges.push([pos, i]);
			pos = i;
		}
	}
}

/** Critical and colour/geometry chunks kept; text, eXIf/exIf, caBX (C2PA), time and private chunks dropped. */
const PNG_KEEP = new Set([
	"IHDR",
	"PLTE",
	"IDAT",
	"IEND",
	"tRNS",
	"gAMA",
	"cHRM",
	"sRGB",
	"iCCP",
	"sBIT",
	"pHYs",
	"bKGD",
]);

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});
function crc32(bytes: Uint8Array): number {
	let c = 0xffffffff;
	for (const b of bytes) c = (CRC_TABLE[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

export function scrubPng(bytes: Uint8Array): Result<ScrubbedImage, ScrubError> {
	if (!PNG_SIGNATURE.every((b, i) => bytes[i] === b)) return err("malformed");
	const ranges: Array<[number, number]> = [[0, 8]];
	let pos = 8;
	let width = 0;
	let height = 0;
	let sawData = false;
	for (;;) {
		if (pos + 12 > bytes.length) return err("malformed");
		const length = u32(bytes, pos);
		const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
		const end = pos + 12 + length;
		if (!/^[A-Za-z]{4}$/.test(type) || end > bytes.length)
			return err("malformed");
		if (
			crc32(bytes.subarray(pos + 4, pos + 8 + length)) !==
			u32(bytes, pos + 8 + length)
		)
			return err("malformed");
		if (pos === 8 && type !== "IHDR") return err("malformed");
		if (type === "IHDR") {
			width = u32(bytes, pos + 8);
			height = u32(bytes, pos + 12);
			if (!dimensionsOk(width, height)) return err("too_many_pixels");
		}
		if (type === "IDAT") sawData = true;
		if (PNG_KEEP.has(type)) ranges.push([pos, end]);
		pos = end;
		if (type === "IEND") {
			if (!sawData) return err("no_image_data");
			return ok({ bytes: assemble(bytes, ranges), width, height }); // trailing data dropped
		}
	}
}

export function scrubImage(
	bytes: Uint8Array,
	type: ImageType,
): Result<ScrubbedImage, ScrubError> {
	return type === "jpeg" ? scrubJpeg(bytes) : scrubPng(bytes);
}

const LISTING_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Server-generated, content-addressed storage name: never derived from the user's file name. */
export async function evidenceObjectName(
	listingId: string,
	index: number,
	bytes: Uint8Array,
	type: ImageType,
): Promise<string> {
	if (
		!LISTING_ID.test(listingId) ||
		!Number.isInteger(index) ||
		index < 0 ||
		index >= MAX_PHOTOS
	)
		throw new RangeError("invalid listing id or photo index");
	const digest = new Uint8Array(
		await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)),
	);
	const hex = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join(
		"",
	);
	return `listings/${listingId}/${index}-${hex.slice(0, 32)}.${type === "jpeg" ? "jpg" : "png"}`;
}
