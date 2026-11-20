export default function Home() {
	return (
		<main className="mx-auto max-w-3xl px-4 py-10">
			<h1 className="text-3xl font-semibold text-(--color-brand-navy)">
				ALIGN
			</h1>
			<p className="mt-2 text-lg">
				Understand the promise. Inspect before acceptance. Release only with
				trust.
			</p>
			<section
				aria-labelledby="how"
				className="mt-8 rounded-lg border border-(--color-border) bg-(--color-surface) p-6"
			>
				<h2
					id="how"
					className="text-xl font-semibold text-(--color-brand-navy)"
				>
					How a protected trade works
				</h2>
				<ol className="mt-3 list-decimal space-y-1 pl-5">
					<li>Agree on exactly what you are buying, with evidence.</li>
					<li>
						Your payment partner reserves the funds. The seller is not paid yet.
					</li>
					<li>Inspect the item while the delivery agent waits.</li>
					<li>
						Accept to release payment, or hand it straight back for a refund.
					</li>
				</ol>
			</section>
		</main>
	);
}
