import { describe, expect, test } from "bun:test";
import {
	evidenceObjectName,
	MAX_PHOTO_BYTES,
	scrubMetadata,
	sniffImageType,
	stripJpegMetadata,
	stripPngMetadata,
	validatePhotoSet,
} from "../src/lib/listing/photos";
import {
	acceptSuggestion,
	aiSuggest,
	correctField,
	type ListingDraft,
	publishListing,
} from "../src/lib/listing/publish";

const bytes = (...parts: Array<number[] | string>): Uint8Array =>
	Uint8Array.from(
		parts.flatMap((p) =>
			typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p,
		),
	);
const segment = (marker: number, payload: string) => [
	0xff,
	marker,
	0,
	payload.length + 2,
	...bytes(payload),
];

/** A tiny JPEG: SOI, APP0 (JFIF), APP1 (EXIF with a GPS block), COM, SOS + data, EOI. */
const JPEG = bytes(
	[0xff, 0xd8],
	segment(0xe0, "JFIF\0"),
	segment(0xe1, "Exif\0\0GPSLatitude=17.38"),
	segment(0xfe, "taken at home"),
	[0xff, 0xda, 0, 4, 1, 2, 9, 9, 9, 0xff, 0xd9],
);
const chunk = (type: string, data: string) => [
	0,
	0,
	0,
	data.length,
	...bytes(type, data),
	0,
	0,
	0,
	0,
];
const PNG = bytes(
	[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
	chunk("IHDR", "hdr"),
	chunk("eXIf", "GPS"),
	chunk("tEXt", "Author"),
	chunk("IDAT", "px"),
	chunk("IEND", ""),
);
const jpeg = { bytes: JPEG, declaredType: "image/jpeg" };
const has = (b: Uint8Array, text: string) =>
	new TextDecoder("latin1").decode(b).includes(text);

describe("FR-02 listing photos", () => {
	test("FR-02: fewer than 3 or more than 8 photos are rejected", () => {
		expect(validatePhotoSet([jpeg, jpeg])).toEqual({
			ok: false,
			error: { code: "too_few_photos", count: 2 },
		});
		expect(validatePhotoSet(Array(9).fill(jpeg))).toEqual({
			ok: false,
			error: { code: "too_many_photos", count: 9 },
		});
		expect(validatePhotoSet(Array(3).fill(jpeg)).ok).toBe(true);
		expect(validatePhotoSet(Array(8).fill(jpeg)).ok).toBe(true);
	});

	test("FR-02: type is decided by content; unsupported, mismatched, empty and huge files are rejected", () => {
		const gif = { bytes: bytes("GIF89a"), declaredType: "image/gif" };
		const lying = { bytes: PNG, declaredType: "image/jpeg" };
		const empty = { bytes: new Uint8Array(), declaredType: "image/jpeg" };
		const huge = {
			bytes: new Uint8Array(MAX_PHOTO_BYTES + 1).fill(0xff),
			declaredType: "image/jpeg",
		};
		expect(validatePhotoSet([jpeg, jpeg, gif])).toEqual({
			ok: false,
			error: { code: "unsupported_type", index: 2 },
		});
		expect(validatePhotoSet([lying, jpeg, jpeg])).toEqual({
			ok: false,
			error: { code: "type_mismatch", index: 0 },
		});
		expect(validatePhotoSet([jpeg, empty, jpeg])).toEqual({
			ok: false,
			error: { code: "empty", index: 1 },
		});
		expect(validatePhotoSet([jpeg, jpeg, huge])).toEqual({
			ok: false,
			error: { code: "too_large", index: 2 },
		});
		expect(sniffImageType(PNG)).toBe("png");
	});

	test("FR-02: EXIF location data and comments are scrubbed from JPEGs; image data is kept", () => {
		const clean = stripJpegMetadata(JPEG);
		expect(has(JPEG, "GPSLatitude")).toBe(true);
		expect(has(clean, "GPSLatitude")).toBe(false);
		expect(has(clean, "taken at home")).toBe(false);
		expect(has(clean, "JFIF")).toBe(true);
		expect(Array.from(clean.slice(-7))).toEqual([1, 2, 9, 9, 9, 0xff, 0xd9]);
	});

	test("FR-02: EXIF and text chunks are scrubbed from PNGs; other chunks are kept", () => {
		const clean = scrubMetadata(PNG, "png");
		expect(clean).toEqual(stripPngMetadata(PNG));
		for (const gone of ["eXIf", "tEXt", "Author"])
			expect(has(clean, gone)).toBe(false);
		for (const kept of ["IHDR", "IDAT", "IEND"])
			expect(has(clean, kept)).toBe(true);
	});

	test("FR-02: stored object names are server-generated and never use the uploaded file name", async () => {
		const name = await evidenceObjectName("lst-1", 0, JPEG, "jpeg");
		expect(name).toMatch(/^listings\/lst-1\/0-[0-9a-f]{32}\.jpg$/);
		expect(await evidenceObjectName("lst-1", 0, JPEG, "jpeg")).toBe(name);
	});
});

describe("seller confirms every AI suggestion before publishing", () => {
	const draft = (overrides: Partial<ListingDraft> = {}): ListingDraft => ({
		listingId: "lst-1",
		sellerId: "u-seller",
		title: acceptSuggestion(aiSuggest("Phone, 128 GB")),
		condition: correctField(
			aiSuggest("Like new"),
			"Scratched near the rear lens",
		),
		accessories: acceptSuggestion(aiSuggest(["charger"])),
		photoRefs: ["ev-1", "ev-2", "ev-3"],
		...overrides,
	});

	test("AT-02: the seller's correction of an AI 'like new' is what gets published and frozen", async () => {
		const out = await publishListing(draft(), 1);
		if (!out.ok) throw new Error(out.error);
		expect(out.value.condition).toBe("Scratched near the rear lens");
		expect(JSON.stringify(out.value)).not.toContain("Like new");
		expect(out.value.hash).toMatch(/^[0-9a-f]{64}$/);
		expect(Object.isFrozen(out.value)).toBe(true);
	});

	test("AT-02: a listing with an unconfirmed AI suggestion cannot be published", async () => {
		expect(
			await publishListing(draft({ condition: aiSuggest("Like new") }), 1),
		).toEqual({
			ok: false,
			error: "unconfirmed_ai_field",
		});
	});

	test("FR-02: publishing needs 3 to 8 photos and non-empty fields", async () => {
		expect(
			await publishListing(draft({ photoRefs: ["ev-1", "ev-2"] }), 1),
		).toEqual({ ok: false, error: "photo_count" });
		expect(
			await publishListing(
				draft({ title: correctField(aiSuggest("x"), "  ") }),
				1,
			),
		).toEqual({
			ok: false,
			error: "empty_field",
		});
	});

	test("AT-02: a new version of the same listing gets a different hash", async () => {
		const v1 = await publishListing(draft(), 1);
		const v2 = await publishListing(draft(), 2);
		expect(v1.ok && v2.ok && v1.value.hash !== v2.value.hash).toBe(true);
	});
});
