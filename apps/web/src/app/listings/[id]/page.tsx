import Link from "next/link";
import { notFound } from "next/navigation";
import {
	AiNote,
	buttonClass,
	Card,
	ErrorNote,
	Field,
	Money,
	Notice,
	PageHeader,
	ProvenanceTag,
	Submit,
	Table,
} from "../../../components/ui";
import { rupees } from "../../../lib/format";
import { sandbox } from "../../../server/sandbox";
import { currentUser } from "../../../server/session";
import { openTradeAction } from "../../actions";

export default async function ListingPage({
	params,
	searchParams,
}: {
	params: Promise<{ id: string }>;
	searchParams: Promise<{ error?: string; notice?: string }>;
}) {
	const { id } = await params;
	const { error, notice } = await searchParams;
	const app = await sandbox();
	const record = app.listings.get(id);
	if (record === undefined) notFound();
	const l = app.publicListing(record);
	const user = await currentUser();
	return (
		<>
			<PageHeader
				eyebrow={`Listing · version ${l.version}`}
				title={l.title}
				subtitle={`${rupees(l.price)} · ${l.city}`}
			/>
			{notice === "published" ? (
				<Notice>
					Published. This version is now frozen; edits create a new version.
				</Notice>
			) : null}
			<ErrorNote reason={error} />
			<div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
				<Card title="The promise, field by field">
					<Table
						caption="Listing facts and where each came from"
						head={["Fact", "Value", "Source"]}
						rows={[
							{
								key: "title",
								cells: [
									"Item",
									l.title,
									<ProvenanceTag key="t" source={l.sources.title} />,
								],
							},
							{
								key: "condition",
								cells: [
									"Condition",
									l.condition,
									<ProvenanceTag key="c" source={l.sources.condition} />,
								],
							},
							{
								key: "acc",
								cells: [
									"Included",
									l.accessories.join(", ") || "Nothing extra",
									<ProvenanceTag key="a" source={l.sources.accessories} />,
								],
							},
							{
								key: "photos",
								cells: [
									"Photos",
									`${l.photoRefs.length} photos, location data removed`,
									<ProvenanceTag key="p" source="Server-verified" />,
								],
							},
							{
								key: "price",
								cells: [
									"Price",
									<Money key="m" paise={l.price} />,
									<ProvenanceTag key="pr" source="Seller-declared" />,
								],
							},
						]}
					/>
					<ul
						className="mt-4 grid grid-cols-3 gap-3"
						aria-label="Evidence photos"
					>
						{l.photoRefs.map((ref, i) => (
							<li
								key={ref}
								className="flex aspect-square items-center justify-center rounded-xl bg-(--color-ai-bg) text-sm text-(--color-muted-ink)"
							>
								Photo {i + 1}
							</li>
						))}
					</ul>
				</Card>
				<div className="space-y-4">
					<AiNote
						says="Seller-declared facts are not proof. At the door you check each one against this frozen version."
						youCan="Ask for a photo of anything you need, such as the charger."
					/>
					{user?.role === "buyer" ? (
						<Card title="Make an offer">
							<form action={openTradeAction}>
								<input type="hidden" name="listingId" value={l.listingId} />
								<Field
									label="Your first offer (Rs)"
									name="offer"
									inputMode="numeric"
									defaultValue={String(Math.round((l.price * 0.9) / 100))}
								/>
								<Field
									label="Your private maximum (Rs)"
									name="ceiling"
									inputMode="numeric"
									hint="Only you and the server see this. The seller never does."
									defaultValue={String(Math.round(l.price / 100))}
								/>
								<Submit>Start negotiation</Submit>
							</form>
							<p className="mt-3 text-sm text-(--color-muted-ink)">
								Up to 4 rounds. Nothing is reserved until you both approve the
								frozen agreement.
							</p>
						</Card>
					) : user === null ? (
						<Link href="/signin" className={buttonClass.primary}>
							Sign in as a buyer to make an offer
						</Link>
					) : null}
				</div>
			</div>
		</>
	);
}
