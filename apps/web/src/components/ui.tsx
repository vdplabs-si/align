/**
 * Shared UI pieces (PRD §11). Server components only: no client JavaScript is needed
 * for any decision. Status is always icon + words (never colour alone), every control is
 * at least 44px tall, and provenance labels say where a fact came from.
 */
import type { ReactNode } from "react";
import { errorText, rupees } from "../lib/format";
import type {
	Icon,
	Provenance,
	StatusLabel,
	Tone,
} from "../lib/settlement/labels";

export function PageHeader({
	eyebrow,
	title,
	subtitle,
}: {
	eyebrow?: string;
	title: string;
	subtitle?: string;
}) {
	return (
		<header className="mb-6">
			{eyebrow ? (
				<p className="text-sm text-(--color-muted-ink)">{eyebrow}</p>
			) : null}
			<h1 className="mt-1 text-3xl font-bold text-(--color-brand-navy)">
				{title}
			</h1>
			{subtitle ? (
				<p className="mt-1 text-lg text-(--color-muted-ink)">{subtitle}</p>
			) : null}
		</header>
	);
}

export function Card({
	title,
	children,
	className = "",
}: {
	title?: string;
	children: ReactNode;
	className?: string;
}) {
	return (
		<section
			className={`rounded-2xl border border-(--color-border) bg-(--color-surface) p-5 shadow-sm ${className}`}
		>
			{title ? (
				<h2 className="mb-3 text-xl font-semibold text-(--color-ink)">
					{title}
				</h2>
			) : null}
			{children}
		</section>
	);
}

const ICON_PATHS: Readonly<Record<Icon, string>> = {
	lock: "M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z",
	truck:
		"M3 6h11v10H3zM14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-.01M17 19a2 2 0 1 0 0-.01",
	clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
	check: "M4 12l5 5L20 6",
	return: "M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3",
	alert: "M12 3l10 18H2zM12 10v4M12 17v.01",
};

export function StatusIcon({ icon }: { icon: Icon }) {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 24 24"
			className="h-5 w-5 shrink-0"
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d={ICON_PATHS[icon]} />
		</svg>
	);
}

const TONE: Readonly<Record<Tone, string>> = {
	neutral:
		"bg-(--color-page) text-(--color-brand-navy) border-(--color-border)",
	pending:
		"bg-(--color-warning-bg) text-(--color-ink) border-(--color-accent-deal)",
	verified:
		"bg-(--color-verified-bg) text-(--color-verified-ink) border-(--color-verified)",
	attention:
		"bg-(--color-error-bg) text-(--color-error) border-(--color-error)",
};

/** A status chip: icon + words + provenance. */
export function StatusBadge({
	label,
	showDetail = false,
}: {
	label: StatusLabel;
	showDetail?: boolean;
}) {
	return (
		<div>
			<span
				className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-3 py-1 font-semibold ${TONE[label.tone]}`}
			>
				<StatusIcon icon={label.icon} />
				<span>{label.text}</span>
			</span>
			<ProvenanceTag source={label.provenance} />
			{showDetail ? (
				<p className="mt-2 text-(--color-muted-ink)">{label.detail}</p>
			) : null}
		</div>
	);
}

export function ProvenanceTag({ source }: { source: Provenance | "Sandbox" }) {
	const ai = source === "AI-inferred";
	return (
		<span
			className={`ml-2 inline-block rounded-md border px-2 py-0.5 text-xs font-semibold ${ai ? "border-(--color-ai-violet) text-(--color-ai-violet)" : "border-(--color-border) text-(--color-muted-ink)"}`}
		>
			{ai ? "✦ " : ""}
			{source}
		</span>
	);
}

export function Money({
	paise,
	className = "",
}: {
	paise: number;
	className?: string;
}) {
	return (
		<span className={`font-semibold tabular-nums ${className}`}>
			{rupees(paise)}
		</span>
	);
}

/** The violet AI panel (W06, W12): what the AI says and what the person can do. AI never decides. */
export function AiNote({
	says,
	youCan,
	title = "AI note",
}: {
	says: string;
	youCan?: string;
	title?: string;
}) {
	return (
		<aside
			aria-label={title}
			className="rounded-2xl border-l-4 border-(--color-ai-violet) bg-(--color-ai-bg) p-5"
		>
			<p className="font-semibold text-(--color-ai-violet)">
				<span aria-hidden="true">✦ </span>
				{title}{" "}
				<span className="text-xs font-semibold">
					(AI-inferred, advisory only)
				</span>
			</p>
			<dl className="mt-2 grid grid-cols-[6rem_1fr] gap-x-3 gap-y-1">
				<dt className="font-semibold">Says</dt>
				<dd>{says}</dd>
				{youCan ? (
					<>
						<dt className="font-semibold">You can</dt>
						<dd>{youCan}</dd>
					</>
				) : null}
			</dl>
		</aside>
	);
}

export function ErrorNote({ reason }: { reason?: string | undefined }) {
	const text = errorText(reason);
	if (text === null) return null;
	return (
		<p
			role="alert"
			className="mb-4 rounded-xl border border-(--color-error) bg-(--color-error-bg) px-4 py-3 text-(--color-error)"
		>
			<span aria-hidden="true">⚠ </span>
			{text}
		</p>
	);
}

export function Notice({ children }: { children: ReactNode }) {
	return (
		<p
			role="status"
			className="mb-4 rounded-xl border border-(--color-verified) bg-(--color-verified-bg) px-4 py-3 text-(--color-verified-ink)"
		>
			{children}
		</p>
	);
}

const BUTTON =
	"inline-flex min-h-11 items-center justify-center rounded-xl px-5 py-2 font-semibold";
export const buttonClass = {
	primary: `${BUTTON} bg-(--color-brand-navy) text-white hover:bg-(--color-brand-navy-dark)`,
	secondary: `${BUTTON} border border-(--color-border) bg-(--color-surface) text-(--color-brand-navy) hover:bg-(--color-page)`,
	danger: `${BUTTON} border border-(--color-error) bg-(--color-surface) text-(--color-error) hover:bg-(--color-error-bg)`,
};

export function Submit({
	children,
	variant = "primary",
	name,
	value,
}: {
	children: ReactNode;
	variant?: keyof typeof buttonClass;
	name?: string;
	value?: string;
}) {
	return (
		<button
			type="submit"
			className={buttonClass[variant]}
			{...(name ? { name } : {})}
			{...(value ? { value } : {})}
		>
			{children}
		</button>
	);
}

export function Field({
	label,
	name,
	type = "text",
	hint,
	defaultValue,
	required = true,
	inputMode,
	autoComplete,
}: {
	label: string;
	name: string;
	type?: string;
	hint?: string;
	defaultValue?: string;
	required?: boolean;
	inputMode?: "numeric" | "decimal" | "text";
	autoComplete?: string;
}) {
	const id = `f-${name}`;
	return (
		<div className="mb-4">
			<label htmlFor={id} className="block font-semibold">
				{label}
			</label>
			{hint ? (
				<p id={`${id}-hint`} className="text-sm text-(--color-muted-ink)">
					{hint}
				</p>
			) : null}
			<input
				id={id}
				name={name}
				type={type}
				required={required}
				{...(defaultValue !== undefined ? { defaultValue } : {})}
				{...(inputMode ? { inputMode } : {})}
				{...(autoComplete ? { autoComplete } : {})}
				{...(hint ? { "aria-describedby": `${id}-hint` } : {})}
				className="mt-1 block min-h-11 w-full rounded-xl border border-(--color-border-strong) bg-(--color-surface) px-3 py-2"
			/>
		</div>
	);
}

/** Table whose cells wrap on narrow screens, so nothing is cropped or needs sideways scrolling (AT-19). */
export function Table({
	head,
	rows,
	caption,
}: {
	head: readonly string[];
	rows: readonly {
		readonly key: string;
		readonly cells: readonly ReactNode[];
	}[];
	caption: string;
}) {
	return (
		<div className="overflow-x-auto">
			<table className="w-full border-collapse text-left">
				<caption className="sr-only">{caption}</caption>
				<thead>
					<tr>
						{head.map((h) => (
							<th
								key={h}
								scope="col"
								className="border-b border-(--color-border) py-2 pr-3 text-xs font-bold uppercase tracking-wide text-(--color-muted-ink)"
							>
								{h}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{rows.map((r) => (
						<tr
							key={r.key}
							className="border-b border-(--color-border) last:border-0"
						>
							{head.map((h, j) => (
								<td
									key={h}
									className="py-2 pr-3 align-top [overflow-wrap:anywhere]"
								>
									{r.cells[j]}
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}
