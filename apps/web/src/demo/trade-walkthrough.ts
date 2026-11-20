/**
 * End-to-end sandbox demo: two complete trades through the real domain, payment and
 * doorstep code, with the AI service called over HTTP. Storage is in memory (the AlloyDB
 * wiring comes with Prisma); money moves only through signed sandbox webhooks.
 *
 * Run from the repo root:  bun run demo   (or from apps/web: bun src/demo/trade-walkthrough.ts)
 */
import {
	acceptOffer,
	approveAgreement,
	draftAgreement,
	type Order,
	openNegotiation,
	type PayoutAuthorization,
	paise,
	placeOrder,
	type RefundAuthorization,
	submitOffer,
	transition,
	viewFor,
	walletSummary,
} from "@align/domain";
import type { Principal } from "../lib/authz/policy";
import {
	DoorstepService,
	MemoryOrderRepository,
	PresenceTracker,
} from "../lib/doorstep/doorstep-service";
import {
	type CustodyEvent,
	newDeviceKeyPair,
	signCustodyEvent,
} from "../lib/doorstep/signatures";
import {
	acceptSuggestion,
	aiSuggest,
	correctField,
	publishListing,
} from "../lib/listing/publish";
import {
	interpretPaymentRedirect,
	SandboxPaymentProvider,
	selectPaymentMode,
} from "../lib/payments/provider";
import {
	MemoryWalletRepository,
	WalletService,
} from "../lib/payments/wallet-service";
import { MemoryWebhookInbox, verifyWebhook } from "../lib/payments/webhook";

/** The few environment variables the demo reads (bun loads apps/web/.env.local). */
const env = process.env as {
	AI_SERVICE_URL?: string;
	AI_SANDBOX_CALLER_TOKEN?: string;
	PAYMENTS_LIVE_ENABLED?: string;
	PAYMENT_PROVIDER?: string;
};
const rs = (p: number) => `Rs ${(p / 100).toLocaleString("en-IN")}`;
const must = <T>(
	r: { ok: true; value: T } | { ok: false; error: unknown },
	what: string,
): T => {
	if (!r.ok) throw new Error(`${what} failed: ${JSON.stringify(r.error)}`);
	return r.value;
};
let stepNo = 0;
const step = (text: string) =>
	console.log(`  ${String(++stepNo).padStart(2)}. ${text}`);

const SECRET = "demo-webhook-secret-0123456789abcdefgh";
const sbx = new SandboxPaymentProvider("align-merchant", "k1", SECRET);
const webhookConfig = {
	secrets: new Map([["k1", SECRET]]),
	merchantAccount: "align-merchant",
};
const inbox = new MemoryWebhookInbox();
const wallets = new WalletService(new MemoryWalletRepository());

async function deliver(
	type: Parameters<SandboxPaymentProvider["webhook"]>[0],
	ref: string,
	amount: number | undefined,
	walletId: string,
	now: number,
) {
	const hook = await sbx.webhook(type, ref, amount, now);
	const event = must(
		await verifyWebhook(
			hook.rawBody,
			hook.signature,
			webhookConfig,
			inbox,
			now,
		),
		"webhook verification",
	);
	return must(
		await wallets.applyVerifiedEvent(walletId, event),
		`apply ${type}`,
	);
}

async function aiArrivalCompare(
	agreementVersion: string,
	charger: "present" | "absent",
) {
	const url = env.AI_SERVICE_URL ?? "http://localhost:8000";
	try {
		const res = await fetch(`${url}/v1/roles/arrival_compare`, {
			method: "POST",
			headers: {
				"content-type": "application/json",
				authorization: `Bearer ${env.AI_SANDBOX_CALLER_TOKEN ?? ""}`,
			},
			body: JSON.stringify({
				agreement_version: agreementVersion,
				data: {
					requirements: [
						{ id: "req-screen", requirement: "Screen has no cracks" },
						{ id: "req-charger", requirement: "Charger included" },
					],
					observations: [
						{
							requirement_id: "req-screen",
							observed: "present",
							evidence_ref: "ev-door-1",
						},
						{
							requirement_id: "req-charger",
							observed: charger,
							evidence_ref: "ev-door-2",
						},
					],
				},
			}),
		});
		const body = (await res.json()) as {
			status: string;
			envelope?: { findings: { requirement_id: string; result: string }[] };
		};
		const findings = (body.envelope?.findings ?? [])
			.map((f) => `${f.requirement_id}=${f.result}`)
			.join(", ");
		return `AI check (advisory, demo model): ${body.status}; ${findings}`;
	} catch {
		return "AI service not running at AI_SERVICE_URL (skipped; the buyer decides either way)";
	}
}

async function trade(
	label: string,
	orderId: string,
	walletId: string,
	outcome: "accept" | "return",
) {
	const T = Date.now();
	console.log(`\n${label}`);
	const listing = must(
		await publishListing(
			{
				listingId: `lst-${orderId}`,
				sellerId: "demo-seller",
				title: acceptSuggestion(aiSuggest("Used phone, 128 GB")),
				condition: correctField(
					aiSuggest("Like new"),
					"Minor scuffs on the frame",
				),
				accessories: acceptSuggestion(aiSuggest(["charger"])),
				photoRefs: ["ev-1", "ev-2", "ev-3"],
			},
			1,
			new Set(["ev-1", "ev-2", "ev-3"]),
		),
		"publish",
	);
	step(
		`Seller publishes "${listing.title}" after correcting the AI's "Like new" to "${listing.condition}"`,
	);

	let n = openNegotiation({
		tradeId: orderId,
		buyerId: "demo-buyer",
		sellerId: "demo-seller",
		listingPrice: paise(4_800_000),
		buyerCeiling: paise(4_500_000),
		sellerFloor: paise(4_137_500),
	});
	n = must(
		submitOffer(n, { party: "buyer", userId: "demo-buyer" }, paise(4_200_000)),
		"offer",
	);
	n = must(
		submitOffer(
			n,
			{ party: "seller", userId: "demo-seller" },
			paise(4_400_000),
		),
		"counter",
	);
	n = must(
		submitOffer(n, { party: "buyer", userId: "demo-buyer" }, paise(4_350_000)),
		"offer",
	);
	n = must(
		acceptOffer(n, { party: "seller", userId: "demo-seller" }),
		"accept offer",
	);
	const view = JSON.stringify(viewFor(n, "buyer"));
	const hidden = !view.includes("4137500") && !view.includes("sellerFloor");
	step(
		`Negotiation: 3 of 4 rounds, agreed ${rs(n.agreedPrice ?? 0)}; seller's floor hidden from buyer: ${hidden}`,
	);

	const draft = must(
		draftAgreement(
			{
				tradeId: orderId,
				listingVersion: listing.hash.slice(0, 16),
				item: {
					title: listing.title,
					identity: "phone-128-blue",
					condition: listing.condition,
				},
				price: paise(4_350_000),
				accessories: ["charger"],
				exclusions: [],
				inspectionChecklist: [
					{
						id: "req-screen",
						requirement: "Screen has no cracks",
						method: "visual",
					},
					{
						id: "req-charger",
						requirement: "Charger included",
						method: "count_items",
					},
				],
				evidenceRefs: ["ev-1"],
				doorstepRejectionEligible: true,
				deliveryCity: "Hyderabad",
			},
			n,
		),
		"draft agreement",
	);
	const approved = must(
		approveAgreement(draft, "buyer", draft.hash),
		"buyer approves",
	);
	const agreement = must(
		approveAgreement(approved, "seller", draft.hash),
		"seller approves",
	);
	step(
		`Agreement frozen by both parties, hash ${agreement.hash.slice(0, 12)}...`,
	);

	const txn = sbx.createTopupIntent();
	must(
		await wallets.requestTopup(walletId, txn, paise(4_500_000)),
		"top-up intent",
	);
	step(
		`Buyer starts a ${rs(4_500_000)} sandbox top-up; redirect means "${interpretPaymentRedirect({ status: "success" })}"`,
	);
	const funded = await deliver("TOPUP_CONFIRMED", txn, 4_500_000, walletId, T);
	step(
		`Signed provider webhook verified: available ${rs(walletSummary(funded).available)}`,
	);

	const locked = must(
		await wallets.reserveForOrder(walletId, orderId, paise(4_350_000)),
		"reserve",
	);
	const reservation = locked.allocations[orderId];
	if (!reservation) throw new Error("reservation missing");
	const lockedView = walletSummary(locked);
	step(
		`Order placed: ${rs(lockedView.locked)} locked, ${rs(lockedView.available)} available; seller NOT paid`,
	);

	let order: Order = must(
		placeOrder({
			orderId,
			agreement,
			buyerId: "demo-buyer",
			sellerId: "demo-seller",
			reservation,
		}),
		"place order",
	);
	const sys = { actor: { role: "system" as const, userId: "svc-web" }, now: T };
	const seller = {
		actor: { role: "seller" as const, userId: "demo-seller" },
		now: T,
	};
	const parcelId = `PCL-${orderId}`;
	order = must(
		transition(
			order,
			{
				type: "SUBMIT_DISPATCH",
				courierRef: "sandbox-courier",
				parcelId,
				destinationCity: "Hyderabad",
				packagePhotoRefs: ["ev-pack"],
			},
			seller,
		),
		"dispatch",
	).order;
	order = must(
		transition(
			order,
			{ type: "CONFIRM_PICKUP", parcelId, assignedAgentId: "demo-agent" },
			sys,
		),
		"pickup",
	).order;
	step(`Seller dispatches; courier picks up ${parcelId}: ${order.status}`);

	const orders = new MemoryOrderRepository();
	await orders.save(order, -1);
	const device = await newDeviceKeyPair();
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode("4821"),
	);
	const codeHash = Array.from(new Uint8Array(digest), (b) =>
		b.toString(16).padStart(2, "0"),
	).join("");
	const doorstep = new DoorstepService({
		orders,
		presence: new PresenceTracker(),
		inspectionSecret: "demo-inspection-secret-0123456789abcdef",
		checkInCodeHash: () => codeHash,
		deviceKey: () => device.publicJwk,
	});
	const agent: Principal = {
		kind: "user",
		userId: "demo-agent",
		role: "agent",
	};
	const buyer: Principal = {
		kind: "user",
		userId: "demo-buyer",
		role: "buyer",
		stepUpFresh: true,
	};
	must(await doorstep.checkIn(agent, orderId, parcelId, "4821", T), "check-in");
	step(
		"Agent checks in with the buyer's code: presence only, nothing accepted",
	);
	const { buyerToken } = must(
		await doorstep.startInspection(agent, orderId, 15 * 60_000, T),
		"start inspection",
	);
	step(
		"Inspection starts; a signed inspection token goes only to the buyer's device",
	);
	step(
		await aiArrivalCompare(
			agreement.hash.slice(0, 32),
			outcome === "accept" ? "present" : "absent",
		),
	);
	const tryAgent = await doorstep.accept(agent, orderId, buyerToken, true, T);
	step(
		`Agent tries to accept for the buyer: ${tryAgent.ok ? "ALLOWED (bug!)" : "refused"}`,
	);

	if (outcome === "accept") {
		order = must(
			await doorstep.accept(buyer, orderId, buyerToken, true, T + 60_000),
			"buyer accept",
		);
		step(
			`Buyer re-confirms and accepts while the agent is present: ${order.status}`,
		);
		const payout = must(
			transition(order, { type: "REQUEST_PAYOUT" }, sys),
			"request payout",
		);
		must(
			await wallets.requestPayout(
				walletId,
				payout.authorization as PayoutAuthorization,
			),
			"ledger payout",
		);
		step(
			"Payout requested with the order's authorization: PAYOUT_PENDING (shown as pending, not paid)",
		);
		await deliver("PAYOUT_CONFIRMED", orderId, 4_350_000, walletId, T);
		const paid = must(
			transition(payout.order, { type: "PAYOUT_CONFIRMED" }, sys),
			"paid",
		).order;
		order = must(transition(paid, { type: "CLOSE" }, sys), "close").order;
		step(
			`Partner confirms the payout: seller paid ${rs(4_350_000)}; order ${order.status}`,
		);
	} else {
		order = must(
			await doorstep.reject(
				buyer,
				orderId,
				buyerToken,
				"MISSING_ITEM",
				T + 60_000,
			),
			"buyer reject",
		);
		step(
			`Charger missing: buyer hands the parcel back at the door: ${order.status}`,
		);
		const custody: CustodyEvent = {
			orderId,
			parcelId,
			deviceId: "dev-1",
			at: T + 90_000,
		};
		const signature = await signCustodyEvent(custody, device.privateKey);
		order = must(
			await doorstep.confirmHandback(
				agent,
				orderId,
				custody,
				signature,
				true,
				T + 90_000,
			),
			"handback",
		);
		step(`Agent's device-signed handback scan: ${order.status}`);
		const refund = must(
			transition(order, { type: "REQUEST_REFUND" }, sys),
			"request refund",
		);
		must(
			await wallets.requestRefund(
				walletId,
				refund.authorization as RefundAuthorization,
			),
			"ledger refund",
		);
		step(
			"Refund requested after verified custody: REFUND_PENDING (not shown as refunded yet)",
		);
		await deliver("REFUND_CONFIRMED", orderId, 4_350_000, walletId, T);
		const refunded = must(
			transition(refund.order, { type: "REFUND_CONFIRMED" }, sys),
			"refunded",
		).order;
		order = must(transition(refunded, { type: "CLOSE" }, sys), "close").order;
		step(`Partner confirms the refund; order ${order.status}`);
	}
	const final = walletSummary(await wallets.open(walletId));
	step(
		`Buyer wallet: available ${rs(final.available)}, locked ${rs(final.locked)}, pending refund ${rs(final.pendingRefund)}`,
	);
}

console.log(
	`ALIGN sandbox demo | payment mode: ${must(selectPaymentMode(env), "mode")} | no real money moves`,
);
await trade(
	"Trade 1: inspect, accept, seller paid",
	"o-1001",
	"w-buyer-1",
	"accept",
);
await trade(
	"Trade 2: inspect, reject at the door, refund",
	"o-1002",
	"w-buyer-2",
	"return",
);
console.log(
	"\nDone. Both trades followed the PRD state machine; every money step needed a verified signal.",
);
