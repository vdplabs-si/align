import { notFound, redirect } from "next/navigation";
import {
	AiNote,
	Card,
	ErrorNote,
	Field,
	Money,
	Notice,
	PageHeader,
	ProvenanceTag,
	StatusBadge,
	Submit,
	Table,
} from "../../../components/ui";
import type { AdviceOutcome } from "../../../lib/ai/advisor";
import { rupees, when } from "../../../lib/format";
import {
	CONTESTED,
	type PartyCaseView,
} from "../../../lib/review/case-service";
import { REFUND_DISCLOSURE } from "../../../lib/settlement/settlement-service";
import { sandbox } from "../../../server/sandbox";
import { currentPrincipal } from "../../../server/session";
import {
	acceptItemAction,
	appealAction,
	dispatchAction,
	partnerSettlementAction,
	rejectItemAction,
} from "../../actions";

const NOTICES: Readonly<Record<string, string>> = {
	funds_reserved: "Funds reserved by the partner. The seller is not paid yet.",
	dispatched:
		"Dispatched. The sandbox courier picked up the parcel and assigned an agent.",
	accepted:
		"Accepted. Payout is requested and shows as pending until the partner confirms.",
	handed_back:
		"Handed back. The refund starts after the agent's signed custody scan.",
	partner_callback: "The partner's signed callback was verified and applied.",
	appeal_sent: "Sent to a human reviewer. You can follow the case here.",
};

const AI_TEXT: Readonly<Record<string, string>> = {
	matched: "Likely match",
	mismatch: "Does not match",
	unmet: "Missing",
	unverified: "Unverified",
};
const OBS_TEXT: Readonly<Record<string, string>> = {
	present: "Seen by agent",
	absent: "Not seen",
	unclear: "Unclear",
};
const RETURN_SIDE: ReadonlySet<string> = new Set([
	"BUYER_REJECTED",
	"RETURN_HANDOFF_PENDING",
	"RETURN_IN_AGENT_CUSTODY",
	"RETURN_IN_TRANSIT",
	"REFUND_PENDING",
	"REFUNDED",
	"CLOSED_RETURNED",
	"REFUND_EXCEPTION",
]);
const BEFORE_DOOR: ReadonlySet<string> = new Set([
	"FUNDS_LOCKED",
	"DISPATCH_PENDING",
	"IN_TRANSIT",
	"AGENT_ARRIVED",
]);

function aiSays(advice: AdviceOutcome | null): string {
	if (advice === null) return "AI comparison is off. Check each item yourself.";
	if (advice.kind === "human_path")
		return "The AI is not confident here. Treat every item as unverified and check it yourself.";
	return advice.summary;
}

export default async function OrderPage({
	params,
	searchParams,
}: {
	params: Promise<{ id: string }>;
	searchParams: Promise<{ error?: string; notice?: string }>;
}) {
	const { id } = await params;
	const { error, notice } = await searchParams;
	const p = await currentPrincipal();
	if (p.kind !== "user") redirect("/signin");
	const app = await sandbox();
	const tl = await app.timeline(p, id);
	if (!tl.ok) {
		if (tl.error.reason === "order_not_found") notFound();
		return <ErrorNote reason={tl.error.reason} />;
	}
	const v = tl.value;
	const meta = app.orderMeta.get(id);
	const agreement = meta
		? await app.trades.agreementFor(meta.tradeId)
		: undefined;
	const checklist = agreement?.ok
		? agreement.value.terms.inspectionChecklist
		: [];
	const isBuyer = v.viewer === "buyer";
	const isSeller = v.viewer === "seller";
	const inspecting = v.status === "INSPECTION_IN_PROGRESS";
	const advice = isBuyer && inspecting ? await app.compareArrival(id) : null;
	const settlement = await app.settlement.view(id);
	const cases: PartyCaseView[] = [];
	for (const c of await app.cases.casesForOrder(id)) {
		const view = await app.cases.view(p, c.caseId);
		if (view.ok && "appealPath" in view.value) cases.push(view.value);
	}

	return (
		<>
			<PageHeader
				eyebrow={`Order ${id} · you are the ${v.viewer}`}
				title={inspecting && isBuyer ? "Inspect the item" : "Order status"}
				subtitle={
					inspecting && isBuyer
						? "Compare it with the agreed promise while the agent waits."
						: v.nextAction
				}
			/>
			{notice && NOTICES[notice] ? <Notice>{NOTICES[notice]}</Notice> : null}
			<ErrorNote reason={error} />

			<div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
				<div className="space-y-4">
					<Card title="Where things stand">
						<StatusBadge label={v.label} showDetail />
						{v.stale ? (
							<p
								role="alert"
								className="mt-3 font-semibold text-(--color-error)"
							>
								⚠ Not confirmed for a while: we are checking with the partner.
								Do not rely on this status yet.
							</p>
						) : null}
						{v.money ? (
							<p className="mt-3">
								Order amount <Money paise={v.money.amount} />{" "}
								<ProvenanceTag source="Server-verified" />
							</p>
						) : null}
						<p className="mt-2 font-semibold">Next: {v.nextAction}</p>
						<p className="mt-1 text-sm text-(--color-muted-ink)">
							Agreement fingerprint {v.agreementHash.slice(0, 12)} (the same for
							buyer and seller)
						</p>
					</Card>

					{isSeller && v.status === "FUNDS_LOCKED" ? (
						<Card title="Dispatch">
							<p className="mb-3">
								The buyer's funds are reserved. Pack the item with every
								included accessory and hand it to the courier.
							</p>
							<form action={dispatchAction}>
								<input type="hidden" name="orderId" value={id} />
								<Submit>Submit dispatch (sandbox courier)</Submit>
							</form>
						</Card>
					) : null}

					{isBuyer && meta && BEFORE_DOOR.has(v.status) ? (
						<Card title="Your check-in code">
							<p className="text-3xl font-bold tracking-widest">
								{meta.checkInCode}
							</p>
							<p className="mt-2">
								Give it to the agent only when they are at your door. It proves
								the agent arrived; it never accepts anything for you.
							</p>
						</Card>
					) : null}

					{isBuyer && inspecting ? (
						<>
							<Card title="Agreed vs received">
								<Table
									caption="Each agreed item, what the agent recorded and the AI's read"
									head={["Agreed", "At the door", "AI read"]}
									rows={checklist.map((c) => {
										const finding = advice?.findings.find(
											(f) => f.requirementId === c.id,
										);
										const obs = meta?.observations[c.id];
										return {
											key: c.id,
											cells: [
												c.requirement,
												<span key="o">
													{obs ? OBS_TEXT[obs] : "Not checked yet"}
													{obs ? (
														<ProvenanceTag source="Agent-captured" />
													) : null}
												</span>,
												<span key="a">
													{finding ? AI_TEXT[finding.result] : "Unverified"}
													<ProvenanceTag source="AI-inferred" />
												</span>,
											],
										};
									})}
								/>
							</Card>
							<AiNote
								says={aiSays(advice)}
								youCan="Ask the agent to show anything that is not verified. You decide; the AI cannot accept or return for you."
							/>
							<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
								<Card title="Accept">
									<form action={acceptItemAction}>
										<input type="hidden" name="orderId" value={id} />
										<label className="mb-4 flex min-h-11 items-start gap-3">
											<input
												type="checkbox"
												name="attest"
												value="yes"
												required
												className="mt-1 h-5 w-5"
											/>
											<span>
												I inspected the item with the agent present and it
												matches the agreement.
											</span>
										</label>
										<Field
											label="Your PIN"
											name="pin"
											type="password"
											inputMode="numeric"
											autoComplete="current-password"
											hint="Accepting requests the seller payout, so we confirm it is you."
										/>
										<Submit>Accept and request payout</Submit>
									</form>
								</Card>
								<Card title="Hand it back">
									<form action={rejectItemAction}>
										<input type="hidden" name="orderId" value={id} />
										<label htmlFor="f-reason" className="block font-semibold">
											Reason
										</label>
										<select
											id="f-reason"
											name="reason"
											className="mb-4 mt-1 block min-h-11 w-full rounded-xl border border-(--color-border-strong) bg-(--color-surface) px-3"
										>
											<option value="NOT_SATISFIED">
												Not satisfied (allowed for any reason)
											</option>
											<option value="MISMATCH">
												Does not match the promise
											</option>
											<option value="DAMAGE">Damaged</option>
											<option value="MISSING_ITEM">Something is missing</option>
										</select>
										<Submit variant="danger">Return to the agent now</Submit>
									</form>
								</Card>
							</div>
							<p className="text-(--color-muted-ink)">
								Buyer decides. The agent cannot accept for the buyer.
							</p>
						</>
					) : null}

					{RETURN_SIDE.has(v.status) && v.viewer !== "agent" ? (
						<Card title="Return and refund">
							<StatusBadge label={v.label} />
							<dl className="mt-3 grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2">
								<dt className="font-semibold">Destination</dt>
								<dd>{REFUND_DISCLOSURE.destination}</dd>
								<dt className="font-semibold">Fees</dt>
								<dd>{REFUND_DISCLOSURE.feesText}</dd>
								<dt className="font-semibold">Expected</dt>
								<dd>{REFUND_DISCLOSURE.expected}</dd>
								{settlement.ok && settlement.value.settlement ? (
									<>
										<dt className="font-semibold">Requested</dt>
										<dd>{when(settlement.value.settlement.requestedAt)}</dd>
									</>
								) : null}
							</dl>
						</Card>
					) : null}

					<Card title="Timeline">
						<ol className="space-y-2">
							{v.entries.map((e) => (
								<li
									key={`${e.at}-${e.text}`}
									className="flex flex-wrap items-center gap-2"
								>
									<span className="text-sm tabular-nums text-(--color-muted-ink)">
										{when(e.at)}
									</span>
									<span className="font-semibold">{e.text}</span>
									<ProvenanceTag source={e.provenance} />
								</li>
							))}
						</ol>
					</Card>
				</div>

				<div className="space-y-4">
					{v.myWallet ? (
						<Card title="Your wallet">
							<p>
								Available <Money paise={v.myWallet.available} /> · Locked{" "}
								<Money paise={v.myWallet.locked} /> · Pending refund{" "}
								<Money paise={v.myWallet.pendingRefund} />
							</p>
						</Card>
					) : null}

					{(v.status === "PAYOUT_PENDING" || v.status === "REFUND_PENDING") &&
					(isBuyer || isSeller) ? (
						<Card title="Sandbox payment partner">
							<p className="mb-3 text-sm">
								Stands in for the licensed partner's signed callback. The server
								verifies the signature and the amount before anything is marked
								paid or refunded.
							</p>
							<div className="flex flex-wrap gap-2">
								{(["confirm", "fail", "mismatch"] as const).map((outcome) => (
									<form key={outcome} action={partnerSettlementAction}>
										<input type="hidden" name="orderId" value={id} />
										<input
											type="hidden"
											name="kind"
											value={
												v.status === "PAYOUT_PENDING" ? "payout" : "refund"
											}
										/>
										<input type="hidden" name="outcome" value={outcome} />
										<Submit
											variant={outcome === "confirm" ? "secondary" : "danger"}
										>
											{outcome === "confirm"
												? "Partner confirms"
												: outcome === "fail"
													? "Partner fails it"
													: "Partner sends a different amount"}
										</Submit>
									</form>
								))}
							</div>
						</Card>
					) : null}

					{cases.map((c) => (
						<Card key={c.caseId} title={`Human review · ${c.caseId}`}>
							<p>
								<strong>Status:</strong> {c.status.toLowerCase()} ·{" "}
								<strong>Owner:</strong> {c.owner}
							</p>
							<p>
								<strong>Reason:</strong> {c.reason.replaceAll("_", " ")} ·
								opened {when(c.openedAt)}
							</p>
							{c.resolution ? (
								<p>
									<strong>Outcome:</strong> {c.resolution.note}
								</p>
							) : null}
							<p className="mt-2 text-sm">{c.appealPath}</p>
						</Card>
					))}

					{(isBuyer || isSeller) && CONTESTED.has(v.status) ? (
						<Card title="Ask a person to review">
							<form action={appealAction}>
								<input type="hidden" name="orderId" value={id} />
								<label htmlFor="f-text" className="block font-semibold">
									What happened?
								</label>
								<textarea
									id="f-text"
									name="text"
									rows={3}
									maxLength={1000}
									className="mb-3 mt-1 block w-full rounded-xl border border-(--color-border-strong) p-3"
								/>
								<Submit variant="secondary">Send to review</Submit>
							</form>
						</Card>
					) : null}
					{v.money ? (
						<p className="text-sm text-(--color-muted-ink)">
							Sandbox: {rupees(v.money.amount)} reserved; no real money moves.
						</p>
					) : null}
				</div>
			</div>
		</>
	);
}
