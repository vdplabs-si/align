import Link from "next/link";
import { buttonClass, Card } from "../components/ui";
import { currentUser, HOME_FOR_ROLE } from "../server/session";

export default async function Home() {
	const user = await currentUser();
	return (
		<>
			<section className="mb-8">
				<h1 className="text-4xl font-extrabold text-(--color-brand-navy)">
					ALIGN
				</h1>
				<p className="mt-2 text-xl">
					Understand the promise. Inspect before acceptance. Release only with
					trust.
				</p>
				<div className="mt-6 flex flex-wrap gap-3">
					{user ? (
						<Link
							href={HOME_FOR_ROLE[user.role] ?? "/"}
							className={buttonClass.primary}
						>
							Continue as {user.displayName}
						</Link>
					) : (
						<Link href="/signin" className={buttonClass.primary}>
							Try the sandbox
						</Link>
					)}
					<Link href="/discover" className={buttonClass.secondary}>
						Browse listings
					</Link>
				</div>
			</section>
			<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
				<Card title="How a protected trade works">
					<ol className="list-decimal space-y-2 pl-5">
						<li>
							Agree on exactly what you are buying, with evidence. Both of you
							approve the same frozen version.
						</li>
						<li>
							The licensed payment partner reserves your funds. The seller is
							not paid yet.
						</li>
						<li>
							Inspect the item while the delivery agent waits at your door.
						</li>
						<li>
							Accept to request the seller payout, or hand it straight back and
							the refund follows.
						</li>
					</ol>
				</Card>
				<Card title="What AI does here">
					<ul className="list-disc space-y-2 pl-5">
						<li>
							Explains listings and compares evidence against the promise. Every
							AI output is labelled.
						</li>
						<li>
							Never accepts an item, submits a return or moves money. You and a
							human reviewer decide.
						</li>
						<li>
							Low-confidence or unclear AI output is shown as unverified and
							routed to a person.
						</li>
					</ul>
				</Card>
			</div>
		</>
	);
}
