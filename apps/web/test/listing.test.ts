import { describe, expect, test } from "bun:test";
import {
	evidenceObjectName,
	MAX_PHOTO_BYTES,
	scrubImage,
	scrubJpeg,
	scrubPng,
	sniffImageType,
	validatePhotoSet,
} from "../src/lib/listing/photos";
import {
	acceptSuggestion,
	aiSuggest,
	correctField,
	type ListingDraft,
	publishListing,
} from "../src/lib/listing/publish";

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));
const bytes = (...parts: Array<number[] | string | Uint8Array>): Uint8Array =>
	Uint8Array.from(
		parts.flatMap((p) => (typeof p === "string" ? ascii(p) : Array.from(p))),
	);
const has = (b: Uint8Array, text: string) =>
	new TextDecoder("latin1").decode(b).includes(text);
const unwrap = <T>(
	r: { ok: true; value: T } | { ok: false; error: unknown },
): T => {
	if (!r.ok) throw new Error(`expected ok, got ${String(r.error)}`);
	return r.value;
};

// ---- JPEG builders
const seg = (marker: number, payload: number[] | string) => {
	const body = typeof payload === "string" ? ascii(payload) : payload;
	return [
		0xff,
		marker,
		(body.length + 2) >> 8,
		(body.length + 2) & 0xff,
		...body,
	];
};
const SOF0 = seg(0xc0, [8, 0, 2, 0, 3, 1, 1, 0x11, 0]); // 3 x 2 pixels
const DQT = seg(0xdb, [0, ...Array(64).fill(1)]);
const SOS = seg(0xda, [1, 1, 0, 0, 63, 0]);
const SCAN = [0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]; // byte stuffing and a restart marker
const jpeg = (...middle: number[][]) =>
	bytes([0xff, 0xd8], ...middle, DQT, SOF0, SOS, SCAN, [0xff, 0xd9]);
const GPS_EXIF = seg(0xe1, "Exif\0\0GPSLatitude=17.38");

// ---- PNG builders
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});
const crc32 = (data: number[]) => {
	let c = 0xffffffff;
	for (const b of data) c = (CRC_TABLE[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
};
const be32 = (n: number) => [
	(n >>> 24) & 0xff,
	(n >>> 16) & 0xff,
	(n >>> 8) & 0xff,
	n & 0xff,
];
const chunk = (type: string, data: number[] | string, badCrc = false) => {
	const body = typeof data === "string" ? ascii(data) : data;
	const crc = crc32([...ascii(type), ...body]);
	return [
		...be32(body.length),
		...ascii(type),
		...body,
		...be32(badCrc ? crc ^ 1 : crc),
	];
};
const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const IHDR = chunk("IHDR", [...be32(3), ...be32(2), 8, 2, 0, 0, 0]);
const png = (...extra: number[][]) =>
	bytes(SIG, IHDR, ...extra, chunk("IDAT", "px"), chunk("IEND", ""));

const photo = { bytes: jpeg(), declaredType: "image/jpeg" };

describe("FR-02 photo set rules", () => {
	test("FR-02: fewer than 3 or more than 8 photos are rejected", () => {
		expect(validatePhotoSet([photo, photo])).toEqual({
			ok: false,
			error: { code: "too_few_photos", count: 2 },
		});
		expect(validatePhotoSet(Array(9).fill(photo))).toEqual({
			ok: false,
			error: { code: "too_many_photos", count: 9 },
		});
		expect(validatePhotoSet(Array(3).fill(photo)).ok).toBe(true);
		expect(validatePhotoSet(Array(8).fill(photo)).ok).toBe(true);
	});

	test("FR-02: type is decided by content; unsupported, mismatched, empty and huge files are rejected", () => {
		const gif = { bytes: bytes("GIF89a"), declaredType: "image/gif" };
		const lying = { bytes: png(), declaredType: "image/jpeg" };
		const empty = { bytes: new Uint8Array(), declaredType: "image/jpeg" };
		const huge = {
			bytes: new Uint8Array(MAX_PHOTO_BYTES + 1).fill(0xff),
			declaredType: "image/jpeg",
		};
		expect(validatePhotoSet([photo, photo, gif])).toEqual({
			ok: false,
			error: { code: "unsupported_type", index: 2 },
		});
		expect(validatePhotoSet([lying, photo, photo])).toEqual({
			ok: false,
			error: { code: "type_mismatch", index: 0 },
		});
		expect(validatePhotoSet([photo, empty, photo])).toEqual({
			ok: false,
			error: { code: "empty", index: 1 },
		});
		expect(validatePhotoSet([photo, photo, huge])).toEqual({
			ok: false,
			error: { code: "too_large", index: 2 },
		});
		expect(sniffImageType(png())).toBe("png");
	});
});

describe("FR-02 JPEG scrubbing keeps only what a decoder needs", () => {
	test("FR-02: EXIF/GPS, maker APP segments (GoPro APP6, C2PA APP11), JFIF and comments are removed", () => {
		const out = unwrap(
			scrubJpeg(
				jpeg(
					seg(0xe0, "JFIF\0"),
					GPS_EXIF,
					seg(0xe6, "GPMF GPS5"),
					seg(0xeb, "C2PA GPS"),
					seg(0xfe, "home"),
				),
			),
		);
		for (const gone of ["GPS", "JFIF", "C2PA", "home"])
			expect(has(out.bytes, gone)).toBe(false);
		expect(out).toMatchObject({ width: 3, height: 2 });
		expect(Array.from(out.bytes.slice(-9))).toEqual([...SCAN, 0xff, 0xd9]);
	});

	test("FR-02: data appended after the end of the image (motion photos, second JPEG) is dropped", () => {
		const out = unwrap(
			scrubJpeg(bytes(jpeg(), "ftypmp4 GPS location", jpeg(GPS_EXIF))),
		);
		expect(has(out.bytes, "GPS")).toBe(false);
		expect(Array.from(out.bytes.slice(-2))).toEqual([0xff, 0xd9]);
	});

	test("FR-02: a fill byte before APP1 does not let EXIF through", () => {
		const filled = bytes(
			[0xff, 0xd8, 0xff],
			GPS_EXIF,
			DQT,
			SOF0,
			SOS,
			SCAN,
			[0xff, 0xd9],
		);
		expect(has(unwrap(scrubJpeg(filled)).bytes, "GPS")).toBe(false);
	});

	test("FR-02: APP1 between progressive scans is removed too", () => {
		const progressive = bytes(
			[0xff, 0xd8],
			DQT,
			SOF0,
			SOS,
			SCAN,
			GPS_EXIF,
			SOS,
			SCAN,
			[0xff, 0xd9],
		);
		const out = unwrap(scrubJpeg(progressive));
		expect(has(out.bytes, "GPS")).toBe(false);
		expect(out.bytes.length).toBe(progressive.length - GPS_EXIF.length);
	});

	test("FR-02: malformed JPEGs and payloads behind a JPEG prefix are rejected, never copied through", () => {
		expect(
			scrubJpeg(
				bytes(
					[0xff, 0xd8],
					[0xff, 0xdb, 0, 1],
					DQT,
					SOF0,
					SOS,
					SCAN,
					[0xff, 0xd9],
				),
			),
		).toEqual({
			ok: false,
			error: "malformed",
		});
		expect(
			scrubJpeg(bytes([0xff, 0xd8, 0xff], "<html><script>alert(1)</script>"))
				.ok,
		).toBe(false);
		expect(scrubJpeg(bytes([0xff, 0xd8], DQT, SOF0, SOS, SCAN))).toEqual({
			ok: false,
			error: "malformed",
		});
		expect(scrubJpeg(bytes([0xff, 0xd8], DQT, [0xff, 0xd9]))).toEqual({
			ok: false,
			error: "no_image_data",
		});
	});

	test("FR-02: oversized dimensions are rejected before any decoding", () => {
		const bomb = seg(0xc0, [8, 0xc3, 0x50, 0xc3, 0x50, 1, 1, 0x11, 0]); // 50000 x 50000
		expect(
			scrubJpeg(bytes([0xff, 0xd8], DQT, bomb, SOS, SCAN, [0xff, 0xd9])),
		).toEqual({ ok: false, error: "too_many_pixels" });
	});

	test("FR-02: a 5 MB photo scrubs without exhausting the stack", () => {
		const body = new Uint8Array(5 * 1024 * 1024).fill(0x55);
		// Same bytes as bytes(...), assembled with typed-array copies so building the input stays fast.
		const head = bytes([0xff, 0xd8], GPS_EXIF, DQT, SOF0, SOS);
		const big = new Uint8Array(head.length + body.length + 2);
		big.set(head);
		big.set(body, head.length);
		big.set([0xff, 0xd9], head.length + body.length);
		const out = unwrap(scrubImage(big, "jpeg"));
		expect(out.bytes.length).toBe(big.length - GPS_EXIF.length);
		expect(has(out.bytes.subarray(0, 200), "GPS")).toBe(false);
	});
});

describe("FR-02 PNG scrubbing keeps only critical and colour chunks", () => {
	test("FR-02: eXIf, exIf, text, C2PA (caBX) and private chunks are removed; image chunks kept", () => {
		const out = unwrap(
			scrubPng(
				png(
					chunk("eXIf", "GPS"),
					chunk("exIf", "GPS"),
					chunk("tEXt", "Author"),
					chunk("caBX", "GPS"),
					chunk("prVt", "GPS"),
				),
			),
		);
		for (const gone of ["GPS", "Author", "caBX", "prVt"])
			expect(has(out.bytes, gone)).toBe(false);
		for (const kept of ["IHDR", "IDAT", "IEND"])
			expect(has(out.bytes, kept)).toBe(true);
		expect(out).toMatchObject({ width: 3, height: 2 });
	});

	test("FR-02: chunks after IEND are dropped", () => {
		expect(
			has(unwrap(scrubPng(bytes(png(), chunk("tEXt", "GPS")))).bytes, "GPS"),
		).toBe(false);
	});

	test("FR-02: bad checksums, a missing IHDR, oversized dimensions and missing image data are rejected", () => {
		expect(
			scrubPng(bytes(SIG, IHDR, chunk("IDAT", "px", true), chunk("IEND", ""))),
		).toEqual({ ok: false, error: "malformed" });
		expect(
			scrubPng(bytes(SIG, chunk("IDAT", "px"), chunk("IEND", ""))),
		).toEqual({ ok: false, error: "malformed" });
		const bomb = chunk("IHDR", [
			...be32(50_000),
			...be32(50_000),
			8,
			2,
			0,
			0,
			0,
		]);
		expect(
			scrubPng(bytes(SIG, bomb, chunk("IDAT", "px"), chunk("IEND", ""))),
		).toEqual({ ok: false, error: "too_many_pixels" });
		expect(scrubPng(bytes(SIG, IHDR, chunk("IEND", "")))).toEqual({
			ok: false,
			error: "no_image_data",
		});
	});

	test("FR-02: stored object names are server-generated and listing ids are validated", async () => {
		const name = await evidenceObjectName("lst-1", 0, jpeg(), "jpeg");
		expect(name).toMatch(/^listings\/lst-1\/0-[0-9a-f]{32}\.jpg$/);
		await expect(evidenceObjectName("../x", 0, jpeg(), "jpeg")).rejects.toThrow(
			RangeError,
		);
		await expect(
			evidenceObjectName("lst-1", 8, jpeg(), "jpeg"),
		).rejects.toThrow(RangeError);
	});
});

describe("seller confirms every AI suggestion before publishing", () => {
	const OWNED = new Set(["ev-1", "ev-2", "ev-3"]);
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
		const out = unwrap(await publishListing(draft(), 1, OWNED));
		expect(out.condition).toBe("Scratched near the rear lens");
		expect(JSON.stringify(out)).not.toContain("Like new");
		expect(out.hash).toMatch(/^[0-9a-f]{64}$/);
		expect(
			Object.isFrozen(out) &&
				Object.isFrozen(out.photoRefs) &&
				Object.isFrozen(out.accessories),
		).toBe(true);
	});

	test("AT-02: a listing with an unconfirmed AI suggestion cannot be published", async () => {
		expect(
			await publishListing(
				draft({ condition: aiSuggest("Like new") }),
				1,
				OWNED,
			),
		).toEqual({
			ok: false,
			error: "unconfirmed_ai_field",
		});
	});

	test("FR-02: publishing needs 3 to 8 distinct photos owned by this listing", async () => {
		expect(
			await publishListing(draft({ photoRefs: ["ev-1", "ev-2"] }), 1, OWNED),
		).toEqual({ ok: false, error: "photo_count" });
		expect(
			await publishListing(
				draft({ photoRefs: ["ev-1", "ev-1", "ev-1"] }),
				1,
				OWNED,
			),
		).toEqual({
			ok: false,
			error: "duplicate_photo",
		});
		expect(
			await publishListing(
				draft({ photoRefs: ["ev-1", "ev-2", "ev-other"] }),
				1,
				OWNED,
			),
		).toEqual({
			ok: false,
			error: "foreign_photo",
		});
		expect(
			await publishListing(
				draft({ title: correctField(aiSuggest("x"), "  ") }),
				1,
				OWNED,
			),
		).toEqual({
			ok: false,
			error: "empty_field",
		});
	});

	test("AT-02: a new version of the same listing gets a different hash", async () => {
		const v1 = unwrap(await publishListing(draft(), 1, OWNED));
		const v2 = unwrap(await publishListing(draft(), 2, OWNED));
		expect(v1.hash).not.toBe(v2.hash);
	});
});
