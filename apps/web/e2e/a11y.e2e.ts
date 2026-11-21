/**
 * Accessibility and responsive checks (AT-19, FR-22, PRD §11): axe WCAG 2.2 AA with
 * colour contrast in a real browser, no horizontal overflow, and status never shown by
 * colour alone, at the PRD breakpoints 320 / 390 / 768 / 1280.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { expectNoHorizontalOverflow, signInAs, type Who } from "./support";

const WIDTHS = [320, 390, 768, 1280] as const;

async function check(page: Page, path: string) {
	for (const width of WIDTHS) {
		await page.setViewportSize({ width, height: 900 });
		await page.goto(path);
		await expectNoHorizontalOverflow(page);
		const results = await new AxeBuilder({ page })
			.withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
			.analyze();
		const summary = results.violations.map(
			(v) => `${v.id} (${v.nodes.length}): ${v.nodes[0]?.target.join(" ")}`,
		);
		expect(summary, `${path} at ${width}px`).toEqual([]);
		// Every interactive control is at least 44px tall or wide (PRD §11 target size).
		const small = await page.evaluate(() =>
			[
				...document.querySelectorAll(
					"main button, main a, main input:not([type=hidden]), main select",
				),
			]
				.filter((el) => {
					const r = el.getBoundingClientRect();
					const inline = el.tagName === "A" && el.closest("p, li, td, h2");
					return (
						r.width > 0 &&
						!inline &&
						r.height < 44 &&
						el.getAttribute("type") !== "checkbox" &&
						el.getAttribute("type") !== "radio"
					);
				})
				.map((el) => `${el.tagName} ${el.textContent?.trim().slice(0, 30)}`),
		);
		expect(small, `${path} at ${width}px: controls under 44px`).toEqual([]);
	}
}

const PAGES: readonly [Who | null, string][] = [
	[null, "/"],
	[null, "/signin"],
	[null, "/discover"],
	[null, "/discover?q=phone with charger"],
	["buyer", "/wallet"],
	["buyer", "/orders"],
	["seller", "/sell"],
	["agent", "/agent"],
	["reviewer", "/review"],
	["ops", "/ops"],
];

for (const [who, path] of PAGES)
	test(`AT-19: ${path} as ${who ?? "visitor"} passes axe WCAG 2.2 AA with no overflow at 320, 390, 768 and 1280 px`, async ({
		page,
	}) => {
		if (who !== null) await signInAs(page, who);
		await check(page, path);
	});

test("AT-19: a listing detail page passes axe WCAG 2.2 AA with no overflow at every width", async ({
	page,
}) => {
	await page.goto("/discover");
	const href = await page
		.getByRole("link", { name: "View evidence" })
		.first()
		.getAttribute("href");
	await check(page, href ?? "/");
});

test("FR-22: statuses carry words and provenance, never colour alone, and money labels stay honest", async ({
	page,
}) => {
	await signInAs(page, "ops");
	await page.goto("/ops");
	const html = (await page.content()).toLowerCase();
	expect(html).not.toContain("escrow");
	expect(html).not.toContain("guaranteed");
	await expect(page.getByText("Sandbox", { exact: true })).toBeVisible();
	await expect(page.getByRole("note")).toContainText("Sandbox prototype");
	await page.goto("/discover");
	await expect(
		page.getByText(/Seller-declared|AI-inferred/).first(),
	).toBeVisible();
});
