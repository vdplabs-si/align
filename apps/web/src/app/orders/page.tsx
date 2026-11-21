import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, Money, PageHeader, StatusBadge } from "../../components/ui";
import { orderStatusLabel } from "../../lib/settlement/labels";
import { sandbox } from "../../server/sandbox";
import { currentPrincipal } from "../../server/session";

export default async function Orders() {
	const p = await currentPrincipal();
	if (p.kind !== "user") redirect("/signin");
	const app = await sandbox();
	const orders = await app.ordersFor(p);
	const trades = await app.tradesFor(p);
	return (
		<>
			<PageHeader
				eyebrow={`My trades · ${p.role}`}
				title="Orders and negotiations"
				subtitle="Every status here comes from a verified event."
			/>
			<div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
				<Card title="Orders">
					{orders.length === 0 ? (
						<p>No orders yet.</p>
					) : (
						<ul className="space-y-4">
							{orders.map((o) => (
								<li
									key={o.orderId}
									className="rounded-xl border border-(--color-border) p-3"
								>
									<Link
										href={`/orders/${o.orderId}`}
										className="font-semibold underline-offset-4 hover:underline"
									>
										Order {o.orderId}
									</Link>{" "}
									· <Money paise={o.lockedAmount} />
									<div className="mt-2">
										<StatusBadge label={orderStatusLabel(o.status)} />
									</div>
								</li>
							))}
						</ul>
					)}
				</Card>
				<Card title="Negotiations">
					{trades.length === 0 ? (
						<p>No negotiations yet.</p>
					) : (
						<ul className="space-y-2">
							{trades.map((t) => (
								<li key={t.tradeId}>
									<Link
										href={`/trades/${t.tradeId}`}
										className="font-semibold underline-offset-4 hover:underline"
									>
										Trade {t.tradeId}
									</Link>{" "}
									·{" "}
									{t.negotiation.status === "OPEN"
										? `round ${t.negotiation.roundsUsed} of 4${t.negotiation.nextTurn === t.myRole ? ", your move" : ""}`
										: t.negotiation.status.toLowerCase()}
									{t.agreement
										? ` · agreement ${t.agreement.status === "AGREED" ? "frozen" : "pending approval"}`
										: ""}
								</li>
							))}
						</ul>
					)}
				</Card>
			</div>
		</>
	);
}
