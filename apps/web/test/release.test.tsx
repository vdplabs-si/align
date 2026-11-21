import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ORDER_STATUSES } from "@align/domain";
import { renderToStaticMarkup } from "react-dom/server";
import { AiNote, Field, StatusBadge, Table } from "../src/components/ui";
import { sandboxAuthEnabled } from "../src/lib/auth/demo-users";
import { releaseMode, SANDBOX_BANNER } from "../src/lib/flags";
import { errorText, parseRupees, rupees } from "../src/lib/format";
import {
	BANNED_MONEY_WORDS,
	ORDER_STATUS_LABELS,
} from "../src/lib/settlement/labels";

describe("release flags fail closed", () => {
	test("AT-20: a live payment or courier flag makes the app refuse instead of going live", () => {
		expect(releaseMode({ PAYMENTS_LIVE_ENABLED: "true" })).toEqual({
			ok: false,
			error: "live_payments_not_available",
		});
		expect(releaseMode({ COURIER_LIVE_ENABLED: "1" })).toEqual({
			ok: false,
			error: "live_courier_not_available",
		});
		expect(
			releaseMode({
				PAYMENTS_LIVE_ENABLED: "yes",
				COURIER_LIVE_ENABLED: "false",
			}).ok,
		).toBe(false);
	});

	test("AT-20: with flags off or unset the app runs in sandbox mode and says so, even in production", () => {
		const off = releaseMode({
			PAYMENTS_LIVE_ENABLED: "false",
			COURIER_LIVE_ENABLED: "false",
		});
		expect(off).toEqual({
			ok: true,
			value: { mode: "sandbox", banner: SANDBOX_BANNER },
		});
		expect(releaseMode({}).ok).toBe(true);
		expect(SANDBOX_BANNER).toMatch(/Sandbox/);
		expect(SANDBOX_BANNER).toMatch(/No real money moves/);
		expect(
			sandboxAuthEnabled({
				SANDBOX_AUTH_ENABLED: "true",
				ALIGN_ENV: "production",
			}),
		).toBe(false);
	});
});

describe("accessible, honest UI pieces", () => {
	test("AT-19: every order status renders words, provenance and an icon hidden from screen readers", () => {
		for (const status of ORDER_STATUSES) {
			const label = ORDER_STATUS_LABELS[status];
			const html = renderToStaticMarkup(
				<StatusBadge label={label} showDetail />,
			);
			expect(html).toContain(label.text);
			expect(html).toContain(label.provenance);
			expect(html).toContain('aria-hidden="true"');
			expect(html).toContain("min-h-11");
		}
	});

	test("AT-19: form fields have a linked label, a described hint and a 44px target; tables wrap and have captions", () => {
		const field = renderToStaticMarkup(
			<Field label="Your PIN" name="pin" hint="Needed to accept" />,
		);
		expect(field).toContain('for="f-pin"');
		expect(field).toContain('id="f-pin"');
		expect(field).toContain('aria-describedby="f-pin-hint"');
		expect(field).toContain("min-h-11");
		const table = renderToStaticMarkup(
			<Table
				caption="Agreed vs received"
				head={["Agreed", "AI read"]}
				rows={[{ key: "r", cells: ["Charger", "Unverified"] }]}
			/>,
		);
		expect(table).toContain("<caption");
		expect(table).toContain('scope="col"');
		expect(table).toContain("overflow-wrap:anywhere");
		expect(table).not.toContain("min-w-");
	});

	test("FR-22: AI output is always labelled AI-inferred and advisory", () => {
		const html = renderToStaticMarkup(
			<AiNote says="Charger not visible." youCan="Ask the agent" />,
		);
		expect(html).toContain("AI-inferred, advisory only");
		expect(html).toContain('aria-label="AI note"');
	});

	test("FR-22: no screen copy promises escrow or a guarantee", () => {
		const files: string[] = [];
		const walk = (dir: string) => {
			for (const name of readdirSync(dir)) {
				const p = join(dir, name);
				if (statSync(p).isDirectory()) walk(p);
				else if (p.endsWith(".tsx")) files.push(p);
			}
		};
		walk(join(import.meta.dir, "../src"));
		expect(files.length).toBeGreaterThan(10);
		for (const f of files) {
			const text = readFileSync(f, "utf8").toLowerCase();
			for (const banned of BANNED_MONEY_WORDS)
				expect(`${f}: ${text.includes(banned)}`).toBe(`${f}: false`);
		}
	});
});

/** WCAG relative luminance and contrast ratio. */
function luminance(hex: string): number {
	const c = [1, 3, 5].map(
		(i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255,
	);
	const [r = 0, g = 0, b = 0] = c.map((v) =>
		v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
	);
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
		number,
		number,
	];
	return (hi + 0.05) / (lo + 0.05);
};

describe("theme colours", () => {
	const css = readFileSync(
		join(import.meta.dir, "../src/app/globals.css"),
		"utf8",
	);
	const token = (name: string) => {
		const m = new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
		if (!m?.[1]) throw new Error(`missing token ${name}`);
		return m[1];
	};

	test("FR-22: every text and background pair the UI uses meets WCAG AA (4.5:1)", () => {
		const pairs: [string, string][] = [
			["ink", "page"],
			["ink", "surface"],
			["muted-ink", "page"],
			["muted-ink", "surface"],
			["brand-navy", "surface"],
			["brand-navy", "page"],
			["brand-navy", "ai-bg"],
			["ai-violet", "surface"],
			["ai-violet", "ai-bg"],
			["verified-ink", "verified-bg"],
			["error", "error-bg"],
			["error", "surface"],
			["ink", "warning-bg"],
		];
		for (const [fg, bg] of pairs)
			expect(`${fg}/${bg} ${contrast(token(fg), token(bg)) >= 4.5}`).toBe(
				`${fg}/${bg} true`,
			);
		expect(contrast("#ffffff", token("brand-navy"))).toBeGreaterThanOrEqual(
			4.5,
		);
	});

	test("FR-22: input borders and the focus ring are visible against the page (3:1)", () => {
		expect(
			contrast(token("border-strong"), token("surface")),
		).toBeGreaterThanOrEqual(3);
		expect(contrast(token("ai-violet"), token("page"))).toBeGreaterThanOrEqual(
			3,
		);
	});
});

describe("money formatting", () => {
	test("FR-07: rupee text round-trips to integer paise and rejects anything else", () => {
		expect(rupees(4_350_000)).toBe("Rs 43,500");
		expect(rupees(4_350_050)).toBe("Rs 43,500.50");
		expect(parseRupees("43,500")).toBe(4_350_000);
		expect(parseRupees("Rs 43500.5")).toBe(4_350_050);
		for (const bad of ["", "0", "-5", "1e5", "12.345", "abc", "9999999999"])
			expect(parseRupees(bad)).toBeNull();
		expect(errorText("below_your_floor")).toBe(
			"That is below the private minimum you set.",
		);
		expect(errorText("weird<script>")).toBe("That did not work (weirdscript).");
	});
});
