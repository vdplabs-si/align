import Link from "next/link";
import { redirect } from "next/navigation";
import {
	AiNote,
	Card,
	ErrorNote,
	Field,
	Money,
	PageHeader,
	ProvenanceTag,
	Submit,
} from "../../components/ui";
import { sandbox } from "../../server/sandbox";
import { currentUser } from "../../server/session";
import { createListingAction } from "../actions";

/** The demo "AI draft": what the listing-vision role would suggest from the photos. */
const AI_DRAFT = {
	title: "Phone · 128 GB",
	condition: "Like new",
	accessories: "charger",
};

export default async function Sell({
	searchParams,
}: {
	searchParams: Promise<{ error?: string }>;
}) {
	const { error } = await searchParams;
	const user = await currentUser();
	if (user === null) redirect("/signin");
	const app = await sandbox();
	const mine = [...app.listings.values()].filter(
		(r) => r.listing.sellerId === user.userId,
	);
	return (
		<>
			<PageHeader
				eyebrow="Seller"
				title="Create a listing"
				subtitle="AI drafts from your photos. You confirm or correct every field."
			/>
			<ErrorNote reason={error} />
			{user.role !== "seller" ? (
				<ErrorNote reason="role_not_permitted" />
			) : (
				<div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
					<Card title="Listing details">
						<form action={createListingAction} encType="multipart/form-data">
							<input
								type="hidden"
								name="aiCondition"
								value={AI_DRAFT.condition}
							/>
							<div className="mb-4">
								<label htmlFor="f-photos" className="block font-semibold">
									Photos (3 to 8, JPEG or PNG)
								</label>
								<p
									id="f-photos-hint"
									className="text-sm text-(--color-muted-ink)"
								>
									Location and camera data are removed before anyone sees them.
									Leave empty to use 3 sandbox sample photos.
								</p>
								<input
									id="f-photos"
									name="photos"
									type="file"
									multiple
									accept="image/jpeg,image/png"
									aria-describedby="f-photos-hint"
									className="mt-1 block min-h-11 w-full"
								/>
							</div>
							<Field
								label="Title"
								name="title"
								defaultValue={AI_DRAFT.title}
								hint="AI suggestion. Edit it to match the item exactly."
							/>
							<Field
								label="Condition"
								name="condition"
								defaultValue={AI_DRAFT.condition}
								hint="AI suggested “Like new”. If that is not true, correct it: the corrected version is what gets frozen."
							/>
							<Field
								label="Included accessories (comma separated)"
								name="accessories"
								defaultValue={AI_DRAFT.accessories}
								required={false}
							/>
							<Field
								label="Price (Rs)"
								name="price"
								inputMode="numeric"
								defaultValue="48000"
							/>
							<Field
								label="Your private minimum (Rs)"
								name="floor"
								inputMode="numeric"
								defaultValue="41375"
								hint="Only you and the server see this. Buyers never do."
							/>
							<Field label="City" name="city" defaultValue="Hyderabad" />
							<Submit>Publish this version</Submit>
						</form>
					</Card>
					<div className="space-y-4">
						<AiNote
							says={`From the photos: “${AI_DRAFT.condition}”, ${AI_DRAFT.accessories} visible.`}
							youCan="Correct anything that is not exactly right. AI drafts are never published unconfirmed."
						/>
						<Card title="Your listings">
							{mine.length === 0 ? (
								<p>None yet.</p>
							) : (
								<ul className="space-y-2">
									{mine.map((r) => (
										<li key={r.listing.listingId}>
											<Link
												href={`/listings/${r.listing.listingId}`}
												className="font-semibold underline-offset-4 hover:underline"
											>
												{r.listing.title}
											</Link>{" "}
											· <Money paise={r.price} />
											<ProvenanceTag source={r.sources.condition} />
										</li>
									))}
								</ul>
							)}
							<p className="mt-3">
								<Link href="/orders" className="font-semibold underline">
									See offers and orders
								</Link>
							</p>
						</Card>
					</div>
				</div>
			)}
		</>
	);
}
