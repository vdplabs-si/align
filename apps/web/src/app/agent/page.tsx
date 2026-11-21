import { redirect } from "next/navigation";
import {
	Card,
	ErrorNote,
	Field,
	Notice,
	PageHeader,
	StatusBadge,
	Submit,
} from "../../components/ui";
import { orderStatusLabel } from "../../lib/settlement/labels";
import { nextActionFor } from "../../lib/timeline/timeline";
import { sandbox } from "../../server/sandbox";
import { currentPrincipal } from "../../server/session";
import {
	checkInAction,
	handbackAction,
	heartbeatAction,
	observeAction,
	startInspectionAction,
} from "../actions";

const NOTICES: Readonly<Record<string, string>> = {
	still_here:
		"Presence refreshed. The buyer can still decide while you are here.",
	custody_scanned: "Signed custody scan recorded. The refund starts now.",
};

export default async function AgentPage({
	searchParams,
}: {
	searchParams: Promise<{ error?: string; notice?: string; order?: string }>;
}) {
	const { error, notice } = await searchParams;
	const p = await currentPrincipal();
	if (p.kind !== "user") redirect("/signin");
	if (p.role !== "agent") return <ErrorNote reason="role_not_permitted" />;
	const app = await sandbox();
	const orders = await app.ordersFor(p);
	return (
		<>
			<PageHeader
				eyebrow="Delivery agent"
				title="Deliveries"
				subtitle="Check in, stay while the buyer inspects, and scan any return. You never accept for the buyer."
			/>
			{notice && NOTICES[notice] ? <Notice>{NOTICES[notice]}</Notice> : null}
			<ErrorNote reason={error} />
			{orders.length === 0 ? (
				<Card>No parcels are assigned to you yet.</Card>
			) : null}
			<ul className="space-y-4">
				{
					await Promise.all(
						orders.map(async (o) => {
							const meta = app.orderMeta.get(o.orderId);
							const terms = meta
								? await app.trades.agreementFor(meta.tradeId)
								: undefined;
							const checklist = terms?.ok
								? terms.value.terms.inspectionChecklist
								: [];
							return (
								<li key={o.orderId}>
									<Card
										title={`Parcel ${o.shipment?.parcelId ?? "?"} · ${o.deliveryCity}`}
									>
										<StatusBadge label={orderStatusLabel(o.status)} />
										<p className="mt-2 font-semibold">
											Next: {nextActionFor(o.status, "agent")}
										</p>
										{o.status === "IN_TRANSIT" ? (
											<form action={checkInAction} className="mt-3 max-w-sm">
												<input type="hidden" name="orderId" value={o.orderId} />
												<Field
													label="Buyer's check-in code"
													name="code"
													inputMode="numeric"
													autoComplete="off"
													hint="Ask the buyer at the door. This proves you arrived; it is not their acceptance."
												/>
												<Submit>Check in</Submit>
											</form>
										) : null}
										{o.status === "AGENT_ARRIVED" ? (
											<form action={startInspectionAction} className="mt-3">
												<input type="hidden" name="orderId" value={o.orderId} />
												<Submit>Start inspection</Submit>
											</form>
										) : null}
										{o.status === "INSPECTION_IN_PROGRESS" ? (
											<div className="mt-3 space-y-3">
												<p>
													Show each item to the buyer and record what you both
													see.
												</p>
												<ul className="space-y-2">
													{checklist.map((c) => (
														<li
															key={c.id}
															className="rounded-xl border border-(--color-border) p-3"
														>
															<p className="font-semibold">{c.requirement}</p>
															<p className="text-sm">
																Recorded:{" "}
																{meta?.observations[c.id] ?? "not yet"}
															</p>
															<div className="mt-2 flex flex-wrap gap-2">
																{(
																	["present", "absent", "unclear"] as const
																).map((obs) => (
																	<form key={obs} action={observeAction}>
																		<input
																			type="hidden"
																			name="orderId"
																			value={o.orderId}
																		/>
																		<input
																			type="hidden"
																			name="requirementId"
																			value={c.id}
																		/>
																		<input
																			type="hidden"
																			name="observed"
																			value={obs}
																		/>
																		<Submit variant="secondary">
																			{obs === "present"
																				? "Seen"
																				: obs === "absent"
																					? "Not there"
																					: "Unclear"}
																		</Submit>
																	</form>
																))}
															</div>
														</li>
													))}
												</ul>
												<form action={heartbeatAction}>
													<input
														type="hidden"
														name="orderId"
														value={o.orderId}
													/>
													<Submit variant="secondary">
														I am still at the door
													</Submit>
												</form>
												<p className="text-sm text-(--color-muted-ink)">
													If you leave, the inspection stops and nothing is
													accepted.
												</p>
											</div>
										) : null}
										{o.status === "BUYER_REJECTED" ||
										o.status === "RETURN_HANDOFF_PENDING" ? (
											<form action={handbackAction} className="mt-3">
												<input type="hidden" name="orderId" value={o.orderId} />
												<p className="mb-2">
													The buyer handed the item back. Scan the parcel on
													your registered device.
												</p>
												<Submit>Scan returned parcel (sandbox device)</Submit>
											</form>
										) : null}
									</Card>
								</li>
							);
						}),
					)
				}
			</ul>
		</>
	);
}
