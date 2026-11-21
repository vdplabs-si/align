import { redirect } from "next/navigation";
import {
	AiNote,
	Card,
	ErrorNote,
	Field,
	Money,
	Notice,
	PageHeader,
	ProvenanceTag,
	Submit,
} from "../../components/ui";
import { rupees } from "../../lib/format";
import { sandbox } from "../../server/sandbox";
import { currentUser } from "../../server/session";
import { partnerTopupAction, topupAction } from "../actions";

const NOTICES: Readonly<Record<string, string>> = {
	topup_pending:
		"Top-up started. It stays pending until the partner's signed confirmation arrives; a browser redirect alone never adds money.",
	topup_confirm:
		"The partner's signed confirmation arrived and was verified. The amount is now available.",
	topup_fail: "The partner reported the top-up failed. Nothing was added.",
};

export default async function Wallet({
	searchParams,
}: {
	searchParams: Promise<{ error?: string; notice?: string }>;
}) {
	const { error, notice } = await searchParams;
	const user = await currentUser();
	if (user === null) redirect("/signin");
	if (user.role !== "buyer") return <ErrorNote reason="role_not_permitted" />;
	const app = await sandbox();
	const { summary, topups } = await app.walletFor(user.userId);
	const pending = topups.filter((t) => t.state === "pending");
	return (
		<>
			<PageHeader
				eyebrow="Buyer · wallet (sandbox balance)"
				title="Wallet"
				subtitle="Add funds only when you are ready to buy."
			/>
			{notice && NOTICES[notice] ? <Notice>{NOTICES[notice]}</Notice> : null}
			<ErrorNote reason={error} />
			<div className="mb-4 grid grid-cols-1 gap-4 md:grid-cols-3">
				{[
					["Available", summary.available, "Spendable"],
					["Locked", summary.locked, "Reserved for an order; not spendable"],
					[
						"Pending",
						summary.pendingTopup + summary.pendingRefund,
						"Awaiting the partner",
					],
				].map(([label, amount, note]) => (
					<Card key={String(label)}>
						<p className="font-semibold">{label}</p>
						<p className="mt-1 text-3xl">
							<Money paise={Number(amount)} />
						</p>
						<p className="text-sm font-semibold text-(--color-muted-ink)">
							{note}
						</p>
						<ProvenanceTag source="Partner-confirmed" />
					</Card>
				))}
			</div>
			<div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
				<Card title="Add funds (sandbox)">
					<form action={topupAction}>
						<Field
							label="Amount (Rs)"
							name="amount"
							inputMode="numeric"
							defaultValue="45000"
							hint="For example 10000, 25000 or 45000."
						/>
						<Field
							label="Your PIN"
							name="pin"
							type="password"
							inputMode="numeric"
							autoComplete="current-password"
							hint="Adding funds needs a fresh confirmation of your identity."
						/>
						<ol
							className="mb-4 grid grid-cols-3 gap-2 text-center text-sm"
							aria-label="Top-up steps"
						>
							<li className="border-t-4 border-(--color-verified) pt-1 font-semibold">
								1. Amount
							</li>
							<li className="border-t-4 border-(--color-border) pt-1">
								2. Partner payment
							</li>
							<li className="border-t-4 border-(--color-border) pt-1">
								3. Balance confirmed
							</li>
						</ol>
						<Submit>Add funds (sandbox)</Submit>
					</form>
					<p className="mt-3 text-sm text-(--color-muted-ink)">
						Fees: none in the sandbox. Unused balance can be withdrawn through
						the partner. Nothing goes to any seller at top-up.
					</p>
				</Card>
				<div className="space-y-4">
					<AiNote
						says="Nothing goes to the seller at top-up. Funds are reserved only when you place an order."
						youCan="Review fees and the refund policy before adding funds."
					/>
					{pending.length > 0 ? (
						<Card title="Sandbox payment partner">
							<p className="mb-3 text-sm">
								Stands in for the licensed partner. Each button sends the
								partner's signed callback, which the server verifies before
								changing any balance.
							</p>
							<ul className="space-y-3">
								{pending.map((t) => (
									<li
										key={t.txn}
										className="rounded-xl border border-(--color-border) p-3"
									>
										<p>
											{rupees(t.amount)} · <code>{t.txn}</code> · pending
										</p>
										<div className="mt-2 flex flex-wrap gap-2">
											<form action={partnerTopupAction}>
												<input type="hidden" name="txn" value={t.txn} />
												<input type="hidden" name="outcome" value="confirm" />
												<Submit variant="secondary">Partner confirms</Submit>
											</form>
											<form action={partnerTopupAction}>
												<input type="hidden" name="txn" value={t.txn} />
												<input type="hidden" name="outcome" value="fail" />
												<Submit variant="danger">Partner fails it</Submit>
											</form>
										</div>
									</li>
								))}
							</ul>
						</Card>
					) : null}
				</div>
			</div>
		</>
	);
}
