import { redirect } from "next/navigation";
import {
	Card,
	ErrorNote,
	Notice,
	PageHeader,
	StatusBadge,
	Submit,
	Table,
} from "../../components/ui";
import { rupees, when } from "../../lib/format";
import { orderStatusLabel } from "../../lib/settlement/labels";
import { sandbox } from "../../server/sandbox";
import { currentPrincipal } from "../../server/session";
import { partnerSettlementAction, sweepAction } from "../actions";

export default async function OpsPage({
	searchParams,
}: {
	searchParams: Promise<{ error?: string; notice?: string }>;
}) {
	const { error, notice } = await searchParams;
	const p = await currentPrincipal();
	if (p.kind !== "user") redirect("/signin");
	if (p.role !== "payment_ops" && p.role !== "reviewer")
		return <ErrorNote reason="role_not_permitted" />;
	const app = await sandbox();
	const orders = await app.orders.all();
	const counts = new Map<string, number>();
	for (const o of orders) counts.set(o.status, (counts.get(o.status) ?? 0) + 1);
	const pending = orders.filter(
		(o) => o.status === "PAYOUT_PENDING" || o.status === "REFUND_PENDING",
	);
	const alerts = [...app.alerts.list()].reverse().slice(0, 30);
	const mode = app.paymentMode;
	return (
		<>
			<PageHeader
				eyebrow="Operations"
				title="Dashboard"
				subtitle="Settlement, alerts and reconciliation. ALIGN mirrors the partner; the partner is authoritative."
			/>
			{notice ? <Notice>Done: {notice.replaceAll("_", " ")}.</Notice> : null}
			<ErrorNote reason={error} />
			<div className="mb-4 grid grid-cols-1 gap-4 md:grid-cols-3">
				<Card title="Payment mode">
					<p className="text-xl font-bold">{mode.ok ? "Sandbox" : "Blocked"}</p>
					<p className="text-sm">
						Live payments and courier stay off until licensed partners are
						contracted.
					</p>
				</Card>
				<Card title="Orders">
					<p className="text-xl font-bold">{orders.length}</p>
					<p className="text-sm">{pending.length} waiting for the partner</p>
				</Card>
				<Card title="Alerts">
					<p className="text-xl font-bold">{app.alerts.list().length}</p>
					<form action={sweepAction} className="mt-2">
						<Submit variant="secondary">Run sweeps now</Submit>
					</form>
				</Card>
			</div>
			<div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
				<Card title="Orders by status">
					{counts.size === 0 ? (
						<p>No orders yet.</p>
					) : (
						<ul className="space-y-2">
							{orders
								.filter(
									(o, i) =>
										orders.findIndex((x) => x.status === o.status) === i,
								)
								.map((o) => (
									<li key={o.status} className="flex items-center gap-3">
										<StatusBadge label={orderStatusLabel(o.status)} />
										<span className="font-semibold">
											× {counts.get(o.status)}
										</span>
									</li>
								))}
						</ul>
					)}
				</Card>
				<Card title="Recent alerts">
					{alerts.length === 0 ? (
						<p>No alerts.</p>
					) : (
						<Table
							caption="Operations alerts, newest first"
							head={["When", "Order", "Kind", "Reason"]}
							rows={alerts.map((a) => ({
								key: String(a.seq),
								cells: [
									when(a.at),
									a.orderId ?? "-",
									a.kind.replaceAll("_", " "),
									a.reason.replaceAll("_", " "),
								],
							}))}
						/>
					)}
				</Card>
				{p.role === "payment_ops" && pending.length > 0 ? (
					<Card title="Sandbox partner console">
						<p className="mb-3 text-sm">
							Sends the partner's signed callback; the server verifies it like
							any webhook.
						</p>
						<ul className="space-y-3">
							{pending.map((o) => (
								<li
									key={o.orderId}
									className="rounded-xl border border-(--color-border) p-3"
								>
									<p>
										{o.orderId} · {rupees(o.lockedAmount)} ·{" "}
										{o.status === "PAYOUT_PENDING" ? "payout" : "refund"}{" "}
										pending
									</p>
									<div className="mt-2 flex flex-wrap gap-2">
										{(["confirm", "fail"] as const).map((outcome) => (
											<form key={outcome} action={partnerSettlementAction}>
												<input type="hidden" name="orderId" value={o.orderId} />
												<input
													type="hidden"
													name="kind"
													value={
														o.status === "PAYOUT_PENDING" ? "payout" : "refund"
													}
												/>
												<input type="hidden" name="outcome" value={outcome} />
												<input type="hidden" name="back" value="ops" />
												<Submit
													variant={
														outcome === "confirm" ? "secondary" : "danger"
													}
												>
													{outcome === "confirm"
														? "Partner confirms"
														: "Partner fails it"}
												</Submit>
											</form>
										))}
									</div>
								</li>
							))}
						</ul>
					</Card>
				) : null}
			</div>
		</>
	);
}
