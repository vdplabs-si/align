import { expect, type Page } from "@playwright/test";

export const USERS = {
	buyer: { id: "demo-buyer", label: /Asha/ },
	seller: { id: "demo-seller", label: /Ravi/ },
	agent: { id: "demo-agent", label: /Courier agent/ },
	reviewer: { id: "demo-reviewer", label: /Reviewer \(demo\)/ },
	ops: { id: "demo-payops", label: /Payment operations/ },
} as const;
export type Who = keyof typeof USERS;

const pins = (): Record<string, string> =>
	JSON.parse((process.env as { E2E_PINS?: string }).E2E_PINS ?? "{}");
export const pinOf = (who: Who): string => pins()[USERS[who].id] ?? "";

/** Signs in as a demo user from a clean cookie jar. */
export async function signInAs(page: Page, who: Who) {
	await page.context().clearCookies();
	await page.goto("/signin");
	await page.getByLabel(USERS[who].label).check();
	await page.getByLabel("PIN").fill(pinOf(who));
	await page.getByRole("button", { name: "Sign in" }).click();
	await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
}

/** No horizontal scrolling or cropped content at this width (AT-19). */
export async function expectNoHorizontalOverflow(page: Page) {
	const { scroll, width } = await page.evaluate(() => ({
		scroll: document.documentElement.scrollWidth,
		width: document.documentElement.clientWidth,
	}));
	expect(scroll, "page wider than the viewport").toBeLessThanOrEqual(width);
}
