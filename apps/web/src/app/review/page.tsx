import Link from "next/link";
import { redirect } from "next/navigation";
import {
	AiNote,
	Card,
	ErrorNote,
	Field,
	Money,
	Notice,
	PageHeader,
	StatusBadge,
	Submit,
	Table,
} from "../../components/ui";
import { when } from "../../lib/format";
import type { ReviewCase } from "../../lib/review/case-service";
import { sandbox } from "../../server/sandbox";
import { currentPrincipal } from "../../server/session";
import { assignCaseAction, noteAction, resolveCaseAction } from "../actions";

const pretty = (reason: string) => reason.replaceAll("_", " ");

export default async function ReviewPage({
	searchParams,
}: {
	searchParams: Promise<{ case?: string; error?: string; notice?: string }>;
}) {
	const { case: selected, error, notice } = await searchParams;
	const p = await currentPrincipal();
	if (p.kind !== "user") redirect("/signin");
	const app = await sandbox();
	await app.syncCases();
	const queue = await app.cases.queue(p);
	if (!queue.ok) return <ErrorNote reason={queue.error.reason} />;
	const chosenId = selected ?? queue.value[0]?.caseId;
	const chosen = chosenId ? await app.cases.view(p, chosenId) : undefined;
	const c =
		chosen?.ok && !("appealPath" in chosen.value)
			? (chosen.value as ReviewCase)
			: undefined;
	const timeline = c ? await app.timeline(p, c.orderId) : undefined;
	const mine = c?.assigneeId === p.userId;
	return (
		<>
			<PageHeader
				eyebrow="Reviewer"
				title="Case queue"
				subtitle="Resolve unclear cases safely. No outcome releases a payout or edits a balance."
			/>
			{notice === "resolved" ? (
				<Notice>Case resolved and recorded in the audit trail.</Notice>
			) : null}
			<ErrorNote reason={error} />
			<div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
				<Card title="Open cases">
					{queue.value.length === 0 ? (
						<p>No open cases.</p>
					) : (
						<Table
							caption="Open review cases"
							head={["Case", "Issue", "Status"]}
							rows={queue.value.map((q) => ({
								key: q.caseId,
								cells: [
									<Link
										key="l"
										href={`/review?case=${q.caseId}`}
										className="font-semibold underline"
									>
										{q.caseId}
									</Link>,
									`${pretty(q.reason)} (${q.kind})`,
									`${q.status.toLowerCase()}${q.assigneeId ? ` · ${q.assigneeId}` : ""}`,
								],
							}))}
						/>
					)}
				</Card>
				<div className="space-y-4">
					{c ? (
						<>
							<Card title={`Case ${c.caseId}`}>
								<p>
									Order {c.orderId} · opened {when(c.openedAt)} by {c.openedBy}
								</p>
								<p>Reason: {pretty(c.reason)}</p>
								<p>Owner: {c.assigneeId ?? "unassigned"}</p>
								{timeline?.ok ? (
									<div className="mt-3">
										<StatusBadge label={timeline.value.label} />
										{timeline.value.money ? (
											<p className="mt-2">
												Amount <Money paise={timeline.value.money.amount} />.
												Payout stays blocked unless the buyer accepted and the
												guards allow it.
											</p>
										) : null}
									</div>
								) : (
									<p className="mt-2 text-sm">
										Take the case to see the order.
									</p>
								)}
								{c.statements.length > 0 ? (
									<ul className="mt-3 list-disc pl-5">
										{c.statements.map((s) => (
											<li key={`${s.by}-${s.at}`}>
												{s.by}: {s.text}
											</li>
										))}
									</ul>
								) : null}
								{c.notes.length > 0 ? (
									<ul className="mt-3 list-disc pl-5 text-sm">
										{c.notes.map((n) => (
											<li key={`${n.by}-${n.at}`}>
												Note by {n.by}: {n.text}
											</li>
										))}
									</ul>
								) : null}
							</Card>
							<AiNote
								says="AI output is evidence, not a decision. An agent check-in or a courier scan is never acceptance."
								youCan="Ask for evidence, add a note, or resolve with a reason."
							/>
							{c.status !== "RESOLVED" && !c.assigneeId ? (
								<form action={assignCaseAction}>
									<input type="hidden" name="caseId" value={c.caseId} />
									<Submit>Take this case</Submit>
								</form>
							) : null}
							{mine && c.status !== "RESOLVED" ? (
								<Card title="Decide">
									<form action={noteAction} className="mb-4">
										<input type="hidden" name="caseId" value={c.caseId} />
										<Field label="Add a working note" name="text" />
										<Submit variant="secondary">Add note</Submit>
									</form>
									<form action={resolveCaseAction}>
										<input type="hidden" name="caseId" value={c.caseId} />
										<label htmlFor="f-outcome" className="block font-semibold">
											Outcome
										</label>
										<select
											id="f-outcome"
											name="outcome"
											className="mb-4 mt-1 block min-h-11 w-full rounded-xl border border-(--color-border-strong) bg-(--color-surface) px-3"
										>
											<option value="NO_MONEY_CHANGE">
												Record finding, no money change
											</option>
											<option value="REFER_TO_PARTNER">
												Refer to the payment partner
											</option>
											<option value="REQUEST_REFUND_AFTER_VERIFIED_RETURN">
												Request refund (only after verified return)
											</option>
										</select>
										<Field
											label="Reason (shown to the buyer and seller)"
											name="note"
										/>
										<Field
											label="Your PIN (needed for the refund outcome)"
											name="pin"
											type="password"
											inputMode="numeric"
											required={false}
											autoComplete="current-password"
										/>
										<Submit>Submit review decision</Submit>
									</form>
								</Card>
							) : null}
						</>
					) : (
						<Card>Select a case.</Card>
					)}
				</div>
			</div>
		</>
	);
}
