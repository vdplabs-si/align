/**
 * Full trades through the real UI, one person playing every role (sandbox). Each step
 * signs in as that role; every money step goes through signed sandbox webhooks.
 */
import { expect, type Page, test } from "@playwright/test";
import { pinOf, signInAs } from "./support";

async function fundBuyer(page: Page, rupees: string) {
	await signInAs(page, "buyer");
	await page.goto("/wallet");
	await page.getByLabel("Amount (Rs)").fill(rupees);
	await page.getByLabel("Your PIN").fill(pinOf("buyer"));
	await page.getByRole("button", { name: "Add funds (sandbox)" }).click();
	await expect(page.getByText("stays pending until the partner")).toBeVisible();
	await page.getByRole("button", { name: "Partner confirms" }).first().click();
	await expect(page.getByText("The amount is now available")).toBeVisible();
}

/** Negotiate, freeze the agreement, reserve funds, dispatch, check in and start the inspection. */
async function toDoorstep(
	page: Page,
	listingTitle: RegExp,
	offer: string,
	ceiling: string,
) {
	await page.goto("/discover");
	await page.getByRole("link", { name: listingTitle }).first().click();
	await page.getByLabel("Your first offer (Rs)").fill(offer);
	await page.getByLabel("Your private maximum (Rs)").fill(ceiling);
	await page.getByRole("button", { name: "Start negotiation" }).click();
	await expect(page).toHaveURL(/\/trades\/t-/);
	const tradeUrl = page.url();

	await signInAs(page, "seller");
	await page.goto(tradeUrl);
	await expect(page.getByText(/Your private minimum is/)).toBeVisible();
	await page.getByRole("button", { name: /^Accept Rs/ }).click();
	await page.getByRole("button", { name: "Prepare the agreement" }).click();
	await page.getByRole("button", { name: "Approve version 1" }).click();

	await signInAs(page, "buyer");
	await page.goto(tradeUrl);
	await page.getByRole("button", { name: "Approve version 1" }).click();
	await page.getByRole("button", { name: "Reserve and place order" }).click();
	await expect(page).toHaveURL(/\/orders\/o-/);
	await expect(page.getByText("Funds reserved by the partner")).toBeVisible();
	const orderUrl = page.url();
	const code = (await page.getByText(/^\d{4}$/).textContent())?.trim() ?? "";

	await signInAs(page, "seller");
	await page.goto(orderUrl);
	await page
		.getByRole("button", { name: "Submit dispatch (sandbox courier)" })
		.click();
	await expect(page.getByText("Dispatched.")).toBeVisible();

	await signInAs(page, "agent");
	await page.goto("/agent");
	await page.getByLabel("Buyer's check-in code").last().fill(code);
	await page.getByRole("button", { name: "Check in" }).last().click();
	await page.getByRole("button", { name: "Start inspection" }).click();
	return orderUrl;
}

test("AT-08: e2e check-in never accepts; the buyer accepts with step-up and payout waits for the partner", async ({
	page,
}) => {
	await fundBuyer(page, "45000");
	const orderUrl = await toDoorstep(page, /Phone A/, "42000", "45000");
	// The agent records what they see but has no way to accept for the buyer.
	const seen = page.getByRole("button", { name: "Seen" });
	await expect(seen.first()).toBeVisible();
	const items = await seen.count();
	expect(items).toBeGreaterThan(0);
	for (let i = 0; i < items; i++)
		await page.getByRole("button", { name: "Seen" }).first().click();
	await expect(page.getByRole("button", { name: /accept/i })).toHaveCount(0);

	await signInAs(page, "buyer");
	await page.goto(orderUrl);
	await expect(
		page.getByRole("heading", { name: "Inspect the item" }),
	).toBeVisible();
	await expect(page.getByText("Seen by agent").first()).toBeVisible();
	await page.getByLabel(/I inspected the item/).check();
	await page.getByLabel("Your PIN").fill(pinOf("buyer"));
	await page.getByRole("button", { name: "Accept and request payout" }).click();
	await expect(page.getByText("Payout pending").first()).toBeVisible();
	await expect(page.getByText(/Seller paid|Completed/)).toHaveCount(0);

	await page.getByRole("button", { name: "Partner confirms" }).click();
	await expect(page.getByText("Completed").first()).toBeVisible();
	await expect(page.getByText("Partner-confirmed").first()).toBeVisible();
});

test("AT-11: e2e the buyer hands the item back for any reason and the refund completes only on the partner's word", async ({
	page,
}) => {
	await fundBuyer(page, "10000");
	const orderUrl = await toDoorstep(page, /Headphones C/, "9000", "9500");

	await signInAs(page, "buyer");
	await page.goto(orderUrl);
	await page.getByLabel("Reason").selectOption("NOT_SATISFIED");
	await page.getByRole("button", { name: "Return to the agent now" }).click();
	await expect(page.getByText(/Handed back/).first()).toBeVisible();

	await signInAs(page, "agent");
	await page.goto("/agent");
	await page
		.getByRole("button", { name: "Scan returned parcel (sandbox device)" })
		.click();
	await expect(page.getByText("Signed custody scan recorded")).toBeVisible();

	await signInAs(page, "buyer");
	await page.goto(orderUrl);
	await expect(page.getByText("Refund pending").first()).toBeVisible();
	await expect(page.getByText("No fees are deducted.")).toBeVisible();
	await expect(page.getByText(/^Refunded$/)).toHaveCount(0);
	await page.getByRole("button", { name: "Partner confirms" }).click();
	await expect(page.getByText("Closed: returned").first()).toBeVisible();
});

test("AT-15: e2e a top-up redirect alone adds nothing; only the signed partner confirmation does", async ({
	page,
}) => {
	await signInAs(page, "buyer");
	await page.goto("/wallet");
	const before = await page
		.getByRole("link", { name: /Wallet ·/ })
		.textContent();
	await page.getByLabel("Amount (Rs)").fill("1000");
	await page.getByLabel("Your PIN").fill(pinOf("buyer"));
	await page.getByRole("button", { name: "Add funds (sandbox)" }).click();
	await expect(page.getByText("stays pending until the partner")).toBeVisible();
	await expect(page.getByRole("link", { name: /Wallet ·/ })).toHaveText(
		before ?? "",
	);
	await page.getByRole("button", { name: "Partner fails it" }).first().click();
	await expect(page.getByText("Nothing was added")).toBeVisible();
	await expect(page.getByRole("link", { name: /Wallet ·/ })).toHaveText(
		before ?? "",
	);
});

test("FR-01: e2e a signed-in role cannot use another role's screens", async ({
	page,
}) => {
	await signInAs(page, "seller");
	await page.goto("/agent");
	await expect(
		page.getByRole("alert").filter({ hasText: "Your role cannot do that" }),
	).toBeVisible();
	await page.goto("/wallet");
	await expect(
		page.getByRole("alert").filter({ hasText: "Your role cannot do that" }),
	).toBeVisible();
	await signInAs(page, "agent");
	await page.goto("/ops");
	await expect(
		page.getByRole("alert").filter({ hasText: "Your role cannot do that" }),
	).toBeVisible();
});
