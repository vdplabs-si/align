import type { Metadata, Viewport } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { releaseMode } from "../lib/flags";
import { rupees } from "../lib/format";
import { serverEnv } from "../server/env";
import { sandbox } from "../server/sandbox";
import { currentUser } from "../server/session";
import { signOutAction } from "./actions";
import "./globals.css";

export const metadata: Metadata = {
	title: "ALIGN (sandbox prototype)",
	description: "Inspect before acceptance. Release only with trust.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

const NAV: Readonly<Record<string, readonly [string, string][]>> = {
	buyer: [
		["/discover", "Explore"],
		["/orders", "My trades"],
	],
	seller: [
		["/sell", "Sell"],
		["/orders", "My trades"],
	],
	agent: [["/agent", "Deliveries"]],
	reviewer: [["/review", "Case queue"]],
	payment_ops: [["/ops", "Operations"]],
};

const navLink =
	"inline-flex min-h-11 items-center rounded-xl px-3 font-semibold text-(--color-brand-navy) hover:bg-(--color-page)";

export default async function RootLayout({
	children,
}: {
	children: ReactNode;
}) {
	const user = await currentUser();
	const app = await sandbox();
	const mode = releaseMode(serverEnv());
	const wallet =
		user?.role === "buyer" ? (await app.walletFor(user.userId)).summary : null;
	const links = user
		? (NAV[user.role] ?? [])
		: [["/discover", "Explore"] as [string, string]];
	return (
		<html lang="en">
			<body className="min-h-screen">
				<a
					href="#main"
					className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:rounded-lg focus:bg-white focus:p-3"
				>
					Skip to content
				</a>
				<div role="note" className="bg-(--color-warning-bg) text-(--color-ink)">
					<p className="mx-auto max-w-6xl px-4 py-2 text-sm">
						{mode.ok ? (
							<>
								<strong>Sandbox prototype.</strong>{" "}
								{mode.value.banner.replace("Sandbox prototype. ", "")}
							</>
						) : (
							<strong>
								Live mode is not available in this prototype (
								{mode.error.replaceAll("_", " ")}). Money and courier actions
								are off.
							</strong>
						)}
					</p>
				</div>
				<header className="border-b border-(--color-border) bg-(--color-surface)">
					<div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3">
						<Link
							href="/"
							className="text-2xl font-extrabold tracking-wide text-(--color-brand-navy)"
						>
							ALIGN
						</Link>
						<form
							action="/discover"
							className="order-last w-full sm:order-none sm:w-auto sm:flex-1"
						>
							<label htmlFor="q" className="sr-only">
								Describe what you need. AI finds matches.
							</label>
							<input
								id="q"
								name="q"
								type="search"
								placeholder="✦ Describe what you need — AI finds matches"
								className="min-h-11 w-full rounded-full border-2 border-(--color-ai-violet) bg-(--color-surface) px-4"
							/>
						</form>
						<nav
							aria-label="Main"
							className="flex flex-wrap items-center gap-1"
						>
							{links.map(([href, label]) => (
								<Link key={href} href={href} className={navLink}>
									{label}
								</Link>
							))}
							{wallet ? (
								<Link
									href="/wallet"
									className="inline-flex min-h-11 items-center rounded-full bg-(--color-ai-bg) px-4 font-bold text-(--color-brand-navy)"
								>
									Wallet · {rupees(wallet.available)} available
								</Link>
							) : null}
							{user ? (
								<form
									action={signOutAction}
									className="flex items-center gap-2"
								>
									<span className="text-sm text-(--color-muted-ink)">
										{user.displayName}
									</span>
									<button type="submit" className={navLink}>
										Sign out
									</button>
								</form>
							) : (
								<Link href="/signin" className={navLink}>
									Sign in
								</Link>
							)}
						</nav>
					</div>
				</header>
				<main id="main" className="mx-auto max-w-6xl px-4 py-8">
					{children}
				</main>
			</body>
		</html>
	);
}
