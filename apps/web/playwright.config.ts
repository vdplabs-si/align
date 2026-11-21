/**
 * End-to-end and accessibility tests (slice e2e/a11y gates, AT-19, FR-22).
 *
 * Builds and starts the production app on its own port with sandbox sign-in on and
 * fresh random demo PINs and session secret per run (nothing secret is committed).
 * Uses the locally installed Chrome; on CI without Chrome run `bunx playwright install chromium`
 * and set E2E_BROWSER_CHANNEL=chromium.
 */
import { randomBytes, randomInt } from "node:crypto";
import { defineConfig } from "@playwright/test";

const env = process.env as {
	E2E_PINS?: string;
	E2E_SESSION_SECRET?: string;
	E2E_PORT?: string;
	E2E_BROWSER_CHANNEL?: string;
	E2E_SKIP_BUILD?: string;
};
// Set once in the runner process; workers inherit the same values.
env.E2E_PINS ??= JSON.stringify(
	Object.fromEntries(
		[
			"demo-buyer",
			"demo-seller",
			"demo-agent",
			"demo-reviewer",
			"demo-payops",
		].map((id) => [id, String(randomInt(10_000_000, 99_999_999))]),
	),
);
env.E2E_SESSION_SECRET ??= randomBytes(32).toString("hex");
const port = Number(env.E2E_PORT ?? 3100);
const next = "node ../../node_modules/next/dist/bin/next";

export default defineConfig({
	testDir: "./e2e",
	testMatch: "**/*.e2e.ts",
	// Keep artifacts out of the workspace (the judge refuses ignored files inside it).
	outputDir: "../../.verify/e2e-results",
	fullyParallel: false,
	workers: 1,
	retries: 0,
	timeout: 120_000,
	expect: { timeout: 15_000 },
	reporter: [
		["list"],
		["json", { outputFile: "../../.verify/e2e-report.json" }],
	],
	use: {
		baseURL: `http://localhost:${port}`,
		channel: env.E2E_BROWSER_CHANNEL ?? "chrome",
		trace: "retain-on-failure",
	},
	webServer: {
		command:
			env.E2E_SKIP_BUILD === "1"
				? `${next} start -p ${port}`
				: `${next} build && ${next} start -p ${port}`,
		url: `http://localhost:${port}/signin`,
		timeout: 300_000,
		reuseExistingServer: false,
		env: {
			ALIGN_ENV: "local",
			SANDBOX_AUTH_ENABLED: "true",
			SESSION_SECRET: env.E2E_SESSION_SECRET,
			SANDBOX_DEMO_PINS: env.E2E_PINS,
			PAYMENTS_LIVE_ENABLED: "false",
			COURIER_LIVE_ENABLED: "false",
			// AI stays off in e2e so runs are deterministic; the UI must work without it (D-06).
			AI_SANDBOX_CALLER_TOKEN: "",
		},
	},
});
