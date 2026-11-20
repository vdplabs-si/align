import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
	title: "ALIGN (sandbox prototype)",
	description: "Inspect before acceptance. Release only with trust.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
	return (
		<html lang="en">
			<body className="min-h-screen">
				<div
					role="status"
					className="bg-(--color-warning-bg) px-4 py-2 text-sm text-(--color-ink)"
				>
					Sandbox prototype: balances, payments and AI outputs are simulated. No
					real money moves.
				</div>
				{children}
			</body>
		</html>
	);
}
