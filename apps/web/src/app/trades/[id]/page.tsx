import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
	AiNote,
	buttonClass,
	Card,
	ErrorNote,
	Field,
	Money,
	PageHeader,
	ProvenanceTag,
	Submit,
	Table,
} from "../../../components/ui";
import { rupees } from "../../../lib/format";
import { sandbox } from "../../../server/sandbox";
import { currentPrincipal } from "../../../server/session";
import {
	acceptOfferAction,
	approveAction,
	declineAction,
	offerAction,
	placeOrderAction,
	proposeTermsAction,
} from "../../actions";

export default async function TradePage({
	params,
	searchParams,
}: {
	params: Promise<{ id: string }>;
	searchParams: Promise<{ error?: string }>;
}) {
	const { id } = await params;
	const { error } = await searchParams;
	const p = await currentPrincipal();
	if (p.kind !== "user") redirect("/signin");
	const app = await sandbox();
	const view = await app.trades.view(p, id);
	if (!view.ok) {
		if (view.error.reason === "trade_not_found") notFound();
		return <ErrorNote reason={view.error.reason} />;
	}
	const t = view.value;
	const n = t.negotiation;
	const me = t.myRole;
	const myTurn = n.nextTurn === me;
	const last = n.offers.at(-1);
	const listing = app.listings.get(t.listingId);
	const order = [...app.orderMeta.values()].find((m) => m.tradeId === id);
	const a = t.agreement;
	const wallet =
		me === "buyer" ? (await app.walletFor(p.userId)).summary : null;
	const aiInput = await app.trades.negotiationAiInput(p, id);
	const advice = aiInput.ok
		? await app.advisor()?.ask("negotiation", `trade-${id}`, aiInput.value)
		: undefined;

	return (
		<>
			<PageHeader
				eyebrow={`Trade ${id} · you are the ${me}`}
				title={n.status === "AGREED" ? "Frozen agreement" : "Negotiation"}
				subtitle={
					n.status === "OPEN"
						? `Round ${Math.min(n.roundsUsed + (myTurn ? 1 : 0), 4)} of 4`
						: `Agreed price ${rupees(n.agreedPrice ?? 0)}`
				}
			/>
			<ErrorNote reason={error} />
			<div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
				<div className="space-y-4">
					<Card title={listing?.listing.title ?? "Offers"}>
						<p className="mb-3 text-sm text-(--color-muted-ink)">
							Listing price <Money paise={n.listingPrice} />. Your private{" "}
							{me === "buyer" ? "maximum" : "minimum"} is{" "}
							<Money paise={n.myPrivateLimit} />: only you and the server see
							it.
						</p>
						<ol className="space-y-2" aria-label="Offer history">
							{n.offers.map((o) => (
								<li
									key={o.round}
									className={`flex ${o.by === me ? "justify-end" : "justify-start"}`}
								>
									<span
										className={`rounded-2xl px-4 py-2 ${o.by === me ? "bg-(--color-brand-navy) text-white" : "border border-(--color-border) bg-(--color-surface)"}`}
									>
										Round {o.round}: {o.by === me ? "you" : `the ${o.by}`}{" "}
										offered {rupees(o.amount)}
									</span>
								</li>
							))}
						</ol>
						<p className="mt-3 font-semibold" role="status">
							{n.status === "OPEN"
								? myTurn
									? `Your move. ${n.roundsLeft} round${n.roundsLeft === 1 ? "" : "s"} left.`
									: "Waiting for the other party."
								: n.status === "AGREED"
									? `Price agreed at ${rupees(n.agreedPrice ?? 0)}.`
									: "This negotiation was declined."}
						</p>
						{n.status === "OPEN" ? (
							<div className="mt-4 flex flex-wrap items-end gap-3">
								{myTurn && n.roundsLeft > 0 ? (
									<form
										action={offerAction}
										className="flex flex-wrap items-end gap-2"
									>
										<input type="hidden" name="tradeId" value={id} />
										<Field
											label={last ? "Counter-offer (Rs)" : "Offer (Rs)"}
											name="amount"
											inputMode="numeric"
										/>
										<div className="mb-4">
											<Submit>Send offer</Submit>
										</div>
									</form>
								) : null}
								{last && last.by !== me ? (
									<form action={acceptOfferAction} className="mb-4">
										<input type="hidden" name="tradeId" value={id} />
										<Submit variant="secondary">
											Accept {rupees(last.amount)}
										</Submit>
									</form>
								) : null}
								<form action={declineAction} className="mb-4">
									<input type="hidden" name="tradeId" value={id} />
									<Submit variant="danger">Decline</Submit>
								</form>
							</div>
						) : null}
					</Card>

					{n.status === "AGREED" ? (
						<Card title="The item promise">
							{a === undefined ? (
								me === "seller" ? (
									<form action={proposeTermsAction}>
										<input type="hidden" name="tradeId" value={id} />
										<p className="mb-3">
											Turn your listing and the agreed price into the exact
											promise and doorstep checklist.
										</p>
										<Submit>Prepare the agreement</Submit>
									</form>
								) : (
									<p>Waiting for the seller to prepare the terms.</p>
								)
							) : (
								<>
									<p className="mb-3 text-sm">
										Version {a.version} · fingerprint{" "}
										<code className="rounded bg-(--color-page) px-1">
											{a.hash.slice(0, 12)}
										</code>{" "}
										· both of you see this same version.
									</p>
									<Table
										caption="Agreed terms"
										head={["Term", "Value"]}
										rows={[
											{ key: "item", cells: ["Item", a.terms.item.title] },
											{
												key: "cond",
												cells: ["Condition", a.terms.item.condition],
											},
											{ key: "price", cells: ["Price", rupees(a.terms.price)] },
											{
												key: "acc",
												cells: [
													"Included",
													a.terms.accessories.join(", ") || "Nothing extra",
												],
											},
											{
												key: "return",
												cells: [
													"Doorstep return",
													a.terms.doorstepRejectionEligible
														? "Yes: hand it straight back to the agent"
														: "No",
												],
											},
										]}
									/>
									<h3 className="mt-4 font-semibold">Doorstep checklist</h3>
									<ul className="list-disc pl-5">
										{a.terms.inspectionChecklist.map((c) => (
											<li key={c.id}>{c.requirement}</li>
										))}
									</ul>
									<p className="mt-3" role="status">
										You: {a.approvedByMe ? "approved ✓" : "not approved yet"} ·
										Other party:{" "}
										{a.approvedByOther ? "approved ✓" : "not approved yet"}
									</p>
									{a.status === "PENDING" && !a.approvedByMe ? (
										<form action={approveAction} className="mt-3">
											<input type="hidden" name="tradeId" value={id} />
											<input type="hidden" name="hash" value={a.hash} />
											<Submit>Approve version {a.version}</Submit>
										</form>
									) : null}
								</>
							)}
						</Card>
					) : null}
				</div>

				<div className="space-y-4">
					{advice?.kind === "advice" ? (
						<AiNote
							says={advice.summary}
							youCan="Accept, counter or decline. The AI never sees either private limit."
						/>
					) : (
						<Card title="Guidance">
							<p>
								No AI suggestion right now. Accept, counter or decline. Neither
								private limit is ever shared.
							</p>
						</Card>
					)}
					{a?.status === "AGREED" ? (
						<Card
							title={
								me === "buyer" ? "Reserve funds and place the order" : "Order"
							}
						>
							{order ? (
								<Link
									href={`/orders/${order.orderId}`}
									className={buttonClass.primary}
								>
									Open order {order.orderId}
								</Link>
							) : me === "buyer" ? (
								<>
									<p className="mb-2">
										The partner reserves <Money paise={a.terms.price} /> from
										your wallet. The seller is not paid until you accept at the
										door.
									</p>
									<p className="mb-3 text-sm">
										Available now: <Money paise={wallet?.available ?? 0} />
										<ProvenanceTag source="Partner-confirmed" />
									</p>
									{(wallet?.available ?? 0) < a.terms.price ? (
										<Link href="/wallet" className={buttonClass.primary}>
											Add funds first
										</Link>
									) : (
										<form action={placeOrderAction}>
											<input type="hidden" name="tradeId" value={id} />
											<Submit>Reserve and place order</Submit>
										</form>
									)}
								</>
							) : (
								<p>Waiting for the buyer to reserve funds.</p>
							)}
						</Card>
					) : null}
				</div>
			</div>
		</>
	);
}
