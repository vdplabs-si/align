"use server";
import { paise, type RejectReason } from "@align/domain";
/**
 * Form actions for every screen. Each one resolves the session on the server, calls the
 * sandbox application (which authorizes and runs the domain guards), then redirects with
 * a notice or an error reason code. Amounts are parsed on the server; payout and refund
 * amounts are never read from a form. Next.js checks the Origin of every action call.
 */
import { redirect } from "next/navigation";
import type { Principal } from "../lib/authz/policy";
import { parseRupees } from "../lib/format";
import { scrubImage, validatePhotoSet } from "../lib/listing/photos";
import type { CaseOutcome } from "../lib/review/case-service";
import { serverEnv } from "../server/env";
import { type Observed, sandbox } from "../server/sandbox";
import {
	currentPrincipal,
	currentSession,
	HOME_FOR_ROLE,
	signIn,
	signOut,
	writeSession,
} from "../server/session";

const text = (f: FormData, key: string) => {
	const v = f.get(key);
	return typeof v === "string" ? v.trim() : "";
};

function go(
	path: string,
	params: Record<string, string | undefined> = {},
): never {
	const q = new URLSearchParams(
		Object.entries(params).filter(
			(e): e is [string, string] => e[1] !== undefined,
		),
	);
	redirect(q.size > 0 ? `${path}?${q}` : path);
}

const reasonOf = (r: { ok: boolean; error?: unknown }): string | undefined => {
	if (r.ok) return undefined;
	const e = r.error;
	if (typeof e === "string") return e;
	if (
		typeof e === "object" &&
		e !== null &&
		"reason" in e &&
		typeof e.reason === "string"
	)
		return e.reason;
	return "unknown_error";
};

async function user(): Promise<Extract<Principal, { kind: "user" }>> {
	const p = await currentPrincipal();
	if (p.kind !== "user") go("/signin", { error: "not_signed_in" });
	return p;
}

// ---- sign-in

export async function signInAction(f: FormData) {
	const userId = text(f, "userId");
	const result = await signIn(userId, text(f, "pin"));
	if (result !== "ok") go("/signin", { error: result });
	const session = await currentSession();
	go(HOME_FOR_ROLE[session?.role ?? ""] ?? "/");
}

export async function signOutAction() {
	await signOut();
	go("/");
}

// ---- listings (W04)

export async function createListingAction(f: FormData) {
	const seller = await user();
	const price = parseRupees(text(f, "price"));
	const floor = parseRupees(text(f, "floor"));
	if (price === null || floor === null)
		go("/sell", { error: "invalid_amount" });
	const files = f
		.getAll("photos")
		.filter(
			(x): x is File =>
				typeof x === "object" && x !== null && "arrayBuffer" in x && x.size > 0,
		);
	let photoCount = 3;
	if (files.length > 0) {
		const photos = await Promise.all(
			files.map(async (file) => ({
				bytes: new Uint8Array(await file.arrayBuffer()),
				declaredType: file.type,
			})),
		);
		const valid = validatePhotoSet(photos);
		if (!valid.ok) go("/sell", { error: "photo_count" });
		for (const [i, photo] of photos.entries()) {
			const scrubbed = scrubImage(photo.bytes, valid.value[i] ?? "jpeg");
			if (!scrubbed.ok) go("/sell", { error: `photo_${scrubbed.error}` });
		}
		photoCount = photos.length;
	}
	const accessories = text(f, "accessories")
		.split(",")
		.map((a) => a.trim().toLowerCase())
		.filter((a) => a.length > 0)
		.slice(0, 8);
	const app = await sandbox();
	const aiCondition = text(f, "aiCondition");
	const out = await app.createListing(seller.userId, {
		title: text(f, "title").slice(0, 120),
		condition: text(f, "condition").slice(0, 200),
		...(aiCondition ? { aiCondition } : {}),
		accessories,
		price,
		floor,
		city: text(f, "city").slice(0, 60) || "Hyderabad",
		photoCount,
	});
	if (!out.ok) go("/sell", { error: out.error.reason });
	go(`/listings/${out.value.listing.listingId}`, { notice: "published" });
}

// ---- trades (W05–W07, W09)

export async function openTradeAction(f: FormData) {
	const buyer = await user();
	const listingId = text(f, "listingId");
	const offer = parseRupees(text(f, "offer"));
	const ceiling = parseRupees(text(f, "ceiling"));
	if (offer === null || ceiling === null)
		go(`/listings/${listingId}`, { error: "invalid_amount" });
	const app = await sandbox();
	const out = await app.openTrade(buyer, listingId, offer, ceiling);
	if (!out.ok) go(`/listings/${listingId}`, { error: reasonOf(out) });
	go(`/trades/${out.value}`);
}

export async function offerAction(f: FormData) {
	const p = await user();
	const tradeId = text(f, "tradeId");
	const amount = parseRupees(text(f, "amount"));
	if (amount === null) go(`/trades/${tradeId}`, { error: "invalid_amount" });
	const app = await sandbox();
	const out = await app.trades.offer(p, tradeId, paise(amount));
	go(`/trades/${tradeId}`, { error: reasonOf(out) });
}

export async function acceptOfferAction(f: FormData) {
	const p = await user();
	const tradeId = text(f, "tradeId");
	const out = await (await sandbox()).trades.acceptOffer(p, tradeId);
	go(`/trades/${tradeId}`, { error: reasonOf(out) });
}

export async function declineAction(f: FormData) {
	const p = await user();
	const tradeId = text(f, "tradeId");
	const out = await (await sandbox()).trades.decline(p, tradeId);
	go(`/trades/${tradeId}`, { error: reasonOf(out) });
}

export async function proposeTermsAction(f: FormData) {
	const p = await user();
	const tradeId = text(f, "tradeId");
	const out = await (await sandbox()).proposeTerms(p, tradeId);
	go(`/trades/${tradeId}`, { error: reasonOf(out) });
}

export async function approveAction(f: FormData) {
	const p = await user();
	const tradeId = text(f, "tradeId");
	const out = await (await sandbox()).trades.approve(
		p,
		tradeId,
		text(f, "hash"),
	);
	go(`/trades/${tradeId}`, { error: reasonOf(out) });
}

export async function placeOrderAction(f: FormData) {
	const p = await user();
	const tradeId = text(f, "tradeId");
	const out = await (await sandbox()).placeOrder(p, tradeId);
	if (!out.ok)
		go(`/trades/${tradeId}`, {
			error:
				reasonOf(out) === "insufficient_funds"
					? "insufficient_funds"
					: reasonOf(out),
		});
	go(`/orders/${out.value}`, { notice: "funds_reserved" });
}

// ---- wallet (W08)

export async function topupAction(f: FormData) {
	const session = await currentSession();
	if (session === null) go("/signin", { error: "not_signed_in" });
	const amount = parseRupees(text(f, "amount"));
	if (amount === null) go("/wallet", { error: "invalid_amount" });
	const app = await sandbox();
	const stepped = app.stepUp(session, text(f, "pin"));
	if (!stepped.ok) go("/wallet", { error: stepped.error });
	await writeSession(stepped.value);
	const out = await app.startTopup(
		{
			kind: "user",
			userId: session.userId,
			role: session.role,
			stepUpFresh: true,
		},
		amount,
	);
	go("/wallet", {
		error: reasonOf(out),
		notice: out.ok ? "topup_pending" : undefined,
	});
}

export async function partnerTopupAction(f: FormData) {
	const p = await user();
	const outcome = text(f, "outcome") === "fail" ? "fail" : "confirm";
	const out = await (await sandbox()).partnerTopup(
		p.userId,
		text(f, "txn"),
		outcome,
	);
	go("/wallet", {
		error: reasonOf(out),
		notice: out.ok ? `topup_${outcome}` : undefined,
	});
}

// ---- dispatch and doorstep (W10–W14)

export async function dispatchAction(f: FormData) {
	const p = await user();
	const orderId = text(f, "orderId");
	const out = await (await sandbox()).dispatch(p, orderId);
	go(`/orders/${orderId}`, {
		error: reasonOf(out),
		notice: out.ok ? "dispatched" : undefined,
	});
}

export async function checkInAction(f: FormData) {
	const p = await user();
	const orderId = text(f, "orderId");
	const out = await (await sandbox()).checkIn(p, orderId, text(f, "code"));
	go("/agent", { error: reasonOf(out), order: orderId });
}

export async function heartbeatAction(f: FormData) {
	const p = await user();
	const orderId = text(f, "orderId");
	await (await sandbox()).heartbeat(p, orderId);
	go("/agent", { notice: "still_here", order: orderId });
}

export async function startInspectionAction(f: FormData) {
	const p = await user();
	const orderId = text(f, "orderId");
	const out = await (await sandbox()).startInspection(p, orderId);
	go("/agent", { error: reasonOf(out), order: orderId });
}

export async function observeAction(f: FormData) {
	const p = await user();
	const orderId = text(f, "orderId");
	const raw = text(f, "observed");
	const observed: Observed =
		raw === "present" || raw === "absent" ? raw : "unclear";
	const out = await (await sandbox()).observe(
		p,
		orderId,
		text(f, "requirementId"),
		observed,
	);
	go("/agent", { error: reasonOf(out), order: orderId });
}

export async function acceptItemAction(f: FormData) {
	const session = await currentSession();
	if (session === null) go("/signin", { error: "not_signed_in" });
	const orderId = text(f, "orderId");
	const out = await (await sandbox()).accept(
		session,
		orderId,
		text(f, "pin"),
		f.get("attest") === "yes",
	);
	if (!out.ok) go(`/orders/${orderId}`, { error: reasonOf(out) });
	await writeSession(out.value.session);
	go(`/orders/${orderId}`, { notice: "accepted" });
}

const REASONS: ReadonlySet<string> = new Set([
	"MISMATCH",
	"DAMAGE",
	"MISSING_ITEM",
	"NOT_SATISFIED",
]);

export async function rejectItemAction(f: FormData) {
	const p = await user();
	const orderId = text(f, "orderId");
	const raw = text(f, "reason");
	const reason = (REASONS.has(raw) ? raw : "NOT_SATISFIED") as RejectReason;
	const out = await (await sandbox()).reject(p, orderId, reason);
	go(`/orders/${orderId}`, {
		error: reasonOf(out),
		notice: out.ok ? "handed_back" : undefined,
	});
}

export async function handbackAction(f: FormData) {
	const p = await user();
	const orderId = text(f, "orderId");
	const out = await (await sandbox()).scanHandback(p, orderId);
	go("/agent", {
		error: reasonOf(out),
		order: orderId,
		notice: out.ok ? "custody_scanned" : undefined,
	});
}

/** Sandbox partner console: sends the signed callback the payment partner would send. */
export async function partnerSettlementAction(f: FormData) {
	const p = await user();
	const orderId = text(f, "orderId");
	const app = await sandbox();
	const order = await app.orders.load(orderId);
	const party =
		order !== undefined &&
		(order.buyerId === p.userId || order.sellerId === p.userId);
	if (
		serverEnv().ALIGN_ENV === "production" ||
		(!party && p.role !== "payment_ops")
	)
		go("/", { error: "role_not_permitted" });
	const kind = text(f, "kind") === "refund" ? "refund" : "payout";
	const raw = text(f, "outcome");
	const outcome = raw === "fail" || raw === "mismatch" ? raw : "confirm";
	const out = await app.partnerSettlement(orderId, kind, outcome);
	go(text(f, "back") === "ops" ? "/ops" : `/orders/${orderId}`, {
		error: reasonOf(out),
		notice: out.ok ? "partner_callback" : undefined,
	});
}

// ---- review and appeal (FR-20, W17)

export async function appealAction(f: FormData) {
	const p = await user();
	const orderId = text(f, "orderId");
	const out = await (await sandbox()).cases.appeal(
		p,
		orderId,
		text(f, "text").slice(0, 1000) || "Please review this order.",
	);
	go(`/orders/${orderId}`, {
		error: reasonOf(out),
		notice: out.ok ? "appeal_sent" : undefined,
	});
}

export async function assignCaseAction(f: FormData) {
	const p = await user();
	const caseId = text(f, "caseId");
	const out = await (await sandbox()).cases.assign(p, caseId);
	go("/review", { case: caseId, error: reasonOf(out) });
}

export async function noteAction(f: FormData) {
	const p = await user();
	const caseId = text(f, "caseId");
	const out = await (await sandbox()).cases.addNote(p, caseId, text(f, "text"));
	go("/review", { case: caseId, error: reasonOf(out) });
}

const OUTCOMES: ReadonlySet<string> = new Set([
	"NO_MONEY_CHANGE",
	"REQUEST_REFUND_AFTER_VERIFIED_RETURN",
	"REFER_TO_PARTNER",
]);

export async function resolveCaseAction(f: FormData) {
	const session = await currentSession();
	if (session === null) go("/signin", { error: "not_signed_in" });
	const caseId = text(f, "caseId");
	const raw = text(f, "outcome");
	const outcome = (OUTCOMES.has(raw) ? raw : "NO_MONEY_CHANGE") as CaseOutcome;
	const app = await sandbox();
	let stepUpFresh = false;
	if (text(f, "pin") !== "") {
		const stepped = app.stepUp(session, text(f, "pin"));
		if (!stepped.ok) go("/review", { case: caseId, error: stepped.error });
		await writeSession(stepped.value);
		stepUpFresh = true;
	}
	const reviewer: Principal = {
		kind: "user",
		userId: session.userId,
		role: session.role,
		stepUpFresh,
	};
	const out = await app.cases.resolve(
		reviewer,
		caseId,
		outcome,
		text(f, "note"),
	);
	await app.syncCases();
	go("/review", {
		case: caseId,
		error: reasonOf(out),
		notice: out.ok ? "resolved" : undefined,
	});
}

export async function sweepAction() {
	const p = await user();
	if (p.role !== "payment_ops" && p.role !== "reviewer")
		go("/ops", { error: "role_not_permitted" });
	await (await sandbox()).sweep();
	go("/ops", { notice: "swept" });
}
