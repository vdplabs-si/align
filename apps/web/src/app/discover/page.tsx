import Link from "next/link";
import {
	AiNote,
	buttonClass,
	Card,
	Money,
	PageHeader,
	ProvenanceTag,
	Table,
} from "../../components/ui";
import type { AdviceOutcome } from "../../lib/ai/advisor";
import { sandbox } from "../../server/sandbox";

const RESULT_TEXT: Readonly<Record<string, string>> = {
	matched: "Likely match",
	mismatch: "Does not match",
	unmet: "Missing",
	unverified: "Unverified: ask for proof",
};

function MatchMatrix({ advice }: { advice: AdviceOutcome | null }) {
	if (advice === null)
		return (
			<p className="text-sm text-(--color-muted-ink)">
				AI matching is off. Compare the evidence yourself.
			</p>
		);
	if (advice.findings.length === 0)
		return (
			<p className="text-sm text-(--color-muted-ink)">
				AI could not judge this reliably (
				{advice.kind === "human_path"
					? advice.reason.replaceAll("_", " ")
					: "no findings"}
				). Compare the evidence yourself.
			</p>
		);
	return (
		<Table
			caption="AI match against what you asked for"
			head={["You asked for", "AI read"]}
			rows={advice.findings.map((f) => ({
				key: f.requirementId,
				cells: [
					f.requirementId.replace(/^req-/, "").replaceAll("-", " "),
					RESULT_TEXT[f.result] ?? f.result,
				],
			}))}
		/>
	);
}

export default async function Discover({
	searchParams,
}: {
	searchParams: Promise<{ q?: string }>;
}) {
	const { q = "" } = await searchParams;
	const app = await sandbox();
	const listings = [...app.listings.values()].sort(
		(a, b) => b.createdAt - a.createdAt,
	);
	const matches = await Promise.all(
		listings.map((r) => app.matchListing(q, r)),
	);
	return (
		<>
			<PageHeader
				eyebrow="Buyer"
				title={q ? "Matches" : "Explore"}
				subtitle={
					q
						? `For “${q.slice(0, 80)}”`
						: "Describe what you need in the search box, or browse below."
				}
			/>
			{q ? (
				<div className="mb-6">
					<AiNote
						says="Each listing is checked against your request. Anything without proof is marked unverified, never matched."
						youCan="Open a listing to see the evidence and ask for what is missing."
					/>
				</div>
			) : null}
			<ul className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
				{listings.map((r, i) => {
					const l = app.publicListing(r);
					return (
						<li key={l.listingId}>
							<Card>
								<h2 className="text-lg font-semibold">
									<Link
										href={`/listings/${l.listingId}`}
										className="underline-offset-4 hover:underline"
									>
										{l.title}
									</Link>
								</h2>
								<p className="mt-1">
									<Money paise={l.price} /> · {l.city}
								</p>
								<p className="mt-1 text-sm">
									Condition: {l.condition}
									<ProvenanceTag source={l.sources.condition} />
								</p>
								{q ? (
									<div className="mt-3">
										<MatchMatrix advice={matches[i] ?? null} />
									</div>
								) : null}
								<Link
									href={`/listings/${l.listingId}`}
									className={`${buttonClass.secondary} mt-4`}
								>
									View evidence
								</Link>
							</Card>
						</li>
					);
				})}
			</ul>
		</>
	);
}
