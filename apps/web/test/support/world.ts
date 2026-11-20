/**
 * Test world: every service wired in memory, plus helpers that drive one order through
 * the real negotiation, agreement, wallet, doorstep and webhook code. Partner callbacks
 * always pass `verifyWebhook`, exactly like `POST /api/providers/webhook`.
 */
import {
	acceptOffer,
	approveAgreement,
	draftAgreement,
	type Order,
	openNegotiation,
	paise,
	placeOrder,
	submitOffer,
	transition,
	walletSummary,
} from "@align/domain";
import { MemoryAuditLog } from "../../src/lib/audit/audit-log";
import type { Principal } from "../../src/lib/authz/policy";
import {
	DoorstepService,
	MemoryOrderRepository,
	type OrderRepository,
	PresenceTracker,
} from "../../src/lib/doorstep/doorstep-service";
import {
	type CustodyEvent,
	newDeviceKeyPair,
	signCustodyEvent,
} from "../../src/lib/doorstep/signatures";
import { MemoryOpsAlerts } from "../../src/lib/ops/alerts";
import { SandboxPaymentProvider } from "../../src/lib/payments/provider";
import {
	MemoryWalletRepository,
	WalletService,
} from "../../src/lib/payments/wallet-service";
import {
	MemoryWebhookInbox,
	verifyWebhook,
} from "../../src/lib/payments/webhook";
import {
	CaseService,
	MemoryCaseRepository,
} from "../../src/lib/review/case-service";
import { SandboxPayoutRail } from "../../src/lib/settlement/payout-rail";
import {
	MemorySettlementRepository,
	SettlementService,
} from "../../src/lib/settlement/settlement-service";
import {
	RecordingOrderRepository,
	timelineFor,
} from "../../src/lib/timeline/timeline";

export const T0 = 1_800_000_000_000;
export const PRICE = 4_350_000;
export const TOPUP = 4_500_000;
export const ORDER = "o-1";
export const WALLET = "w-u-buyer";
const SECRET = "sandbox-webhook-secret-0123456789abcdef";
const CODE = "4821";

export const BUYER: Principal = {
	kind: "user",
	userId: "u-buyer",
	role: "buyer",
	stepUpFresh: true,
};
export const SELLER: Principal = {
	kind: "user",
	userId: "u-seller",
	role: "seller",
};
export const AGENT: Principal = {
	kind: "user",
	userId: "agent-7",
	role: "agent",
};
export const REVIEWER: Principal = {
	kind: "user",
	userId: "u-rev",
	role: "reviewer",
	stepUpFresh: true,
};
export const SYSTEM: Principal = { kind: "system" };

export const must = <T>(
	r: { ok: true; value: T } | { ok: false; error: unknown },
): T => {
	if (!r.ok) throw new Error(JSON.stringify(r.error));
	return r.value;
};
export const reason = (r: { ok: boolean; error?: unknown }) =>
	r.ok ? "ok" : (r.error as { reason: string }).reason;

type HookType = Parameters<SandboxPaymentProvider["webhook"]>[0];

/** Lets a test make the next N order writes lose their compare-and-swap. */
export class FlakyOrders implements OrderRepository {
	failNext = 0;
	constructor(private readonly inner: OrderRepository) {}
	load(orderId: string) {
		return this.inner.load(orderId);
	}
	all() {
		return this.inner.all();
	}
	async save(next: Order, expectedVersion: number) {
		if (this.failNext > 0) {
			this.failNext -= 1;
			return false;
		}
		return this.inner.save(next, expectedVersion);
	}
}

export async function world() {
	let now = T0;
	const clock = () => now;
	const audit = new MemoryAuditLog();
	const alerts = new MemoryOpsAlerts();
	const flaky = new FlakyOrders(new MemoryOrderRepository());
	const orders = new RecordingOrderRepository(flaky, clock);
	const wallets = new WalletService(new MemoryWalletRepository());
	const rail = new SandboxPayoutRail();
	const settlements = new MemorySettlementRepository();
	const settlement = new SettlementService({
		orders,
		wallets,
		settlements,
		rail,
		alerts,
		audit,
		walletOf: (o) => `w-${o.buyerId}`,
		clock,
	});
	const cases = new CaseService({
		cases: new MemoryCaseRepository(),
		orders,
		settlement,
		audit,
		clock,
	});
	const timeline = (p: Principal) =>
		timelineFor(p, ORDER, {
			orders,
			walletSummary: async (o) =>
				walletSummary(await wallets.open(`w-${o.buyerId}`)),
			caseAssignees: async (id) =>
				(await cases.casesForOrder(id)).flatMap((c) =>
					c.assigneeId ? [c.assigneeId] : [],
				),
			clock,
		});
	const presence = new PresenceTracker();
	const device = await newDeviceKeyPair();
	const codeHash = Array.from(
		new Uint8Array(
			await crypto.subtle.digest("SHA-256", new TextEncoder().encode(CODE)),
		),
		(b) => b.toString(16).padStart(2, "0"),
	).join("");
	const doorstep = new DoorstepService({
		orders,
		presence,
		inspectionSecret: "inspection-secret-0123456789-abcdefghijk",
		checkInCodeHash: () => codeHash,
		deviceKey: (agentId, deviceId) =>
			agentId === "agent-7" && deviceId === "dev-1"
				? device.publicJwk
				: undefined,
	});
	const sbx = new SandboxPaymentProvider("align-merchant", "k1", SECRET);
	const inbox = new MemoryWebhookInbox();
	const config = {
		secrets: new Map([["k1", SECRET]]),
		merchantAccount: "align-merchant",
	};

	/** A partner callback through signature verification, then into settlement. */
	const deliver = async (
		type: HookType,
		ref: string,
		amount: number | undefined,
		eventId?: string,
	) => {
		const hook = await sbx.webhook(type, ref, amount, now, eventId);
		const verified = await verifyWebhook(
			hook.rawBody,
			hook.signature,
			config,
			inbox,
			now,
		);
		if (!verified.ok) return verified;
		return settlement.applyProviderEvent(verified.value);
	};

	/** Funds the buyer's wallet through a signed top-up and reserves the price; returns the IN_TRANSIT order. */
	const inTransit = async (): Promise<Order> => {
		const txn = sbx.createTopupIntent();
		must(await wallets.requestTopup(WALLET, txn, paise(TOPUP)));
		const hook = await sbx.webhook("TOPUP_CONFIRMED", txn, TOPUP, now);
		must(
			await wallets.applyVerifiedEvent(
				WALLET,
				must(
					await verifyWebhook(hook.rawBody, hook.signature, config, inbox, now),
				),
			),
		);
		let n = openNegotiation({
			tradeId: "t-1",
			buyerId: "u-buyer",
			sellerId: "u-seller",
			listingPrice: paise(4_800_000),
			buyerCeiling: paise(4_500_000),
			sellerFloor: paise(4_000_000),
		});
		n = must(
			submitOffer(n, { party: "buyer", userId: "u-buyer" }, paise(PRICE)),
		);
		n = must(acceptOffer(n, { party: "seller", userId: "u-seller" }));
		const draft = must(
			draftAgreement(
				{
					tradeId: "t-1",
					listingVersion: "lv-1",
					item: { title: "Phone", identity: "phone-128", condition: "Scuffs" },
					price: paise(PRICE),
					accessories: ["charger"],
					exclusions: [],
					inspectionChecklist: [
						{ id: "req-screen", requirement: "Screen", method: "visual" },
					],
					evidenceRefs: ["ev-1"],
					doorstepRejectionEligible: true,
					deliveryCity: "Pune",
				},
				n,
			),
		);
		const agreement = must(
			approveAgreement(
				must(approveAgreement(draft, "buyer", draft.hash)),
				"seller",
				draft.hash,
			),
		);
		const locked = must(
			await wallets.reserveForOrder(WALLET, ORDER, paise(PRICE)),
		);
		const reservation = locked.allocations[ORDER];
		if (!reservation) throw new Error("no reservation");
		let o = must(
			placeOrder({
				orderId: ORDER,
				agreement,
				buyerId: "u-buyer",
				sellerId: "u-seller",
				reservation,
			}),
		);
		const sys = { actor: { role: "system" as const, userId: "svc" }, now };
		o = must(
			transition(
				o,
				{
					type: "SUBMIT_DISPATCH",
					courierRef: "c",
					parcelId: "PCL-1",
					destinationCity: "Pune",
					packagePhotoRefs: ["ev-pack"],
				},
				{ actor: { role: "seller", userId: "u-seller" }, now },
			),
		).order;
		o = must(
			transition(
				o,
				{
					type: "CONFIRM_PICKUP",
					parcelId: "PCL-1",
					assignedAgentId: "agent-7",
				},
				sys,
			),
		).order;
		await orders.save(o, -1);
		return o;
	};

	const inspecting = async () => {
		await inTransit();
		must(await doorstep.checkIn(AGENT, ORDER, "PCL-1", CODE, now));
		return must(await doorstep.startInspection(AGENT, ORDER, 15 * 60_000, now))
			.buyerToken;
	};

	/** The buyer accepted at the door with step-up while the agent was present. */
	const accepted = async () => {
		const token = await inspecting();
		return must(await doorstep.accept(BUYER, ORDER, token, true, now));
	};

	/** The buyer handed the item back and the agent's device signed the custody scan. */
	const returned = async () => {
		const token = await inspecting();
		must(await doorstep.reject(BUYER, ORDER, token, "NOT_SATISFIED", now));
		const event: CustodyEvent = {
			orderId: ORDER,
			parcelId: "PCL-1",
			deviceId: "dev-1",
			at: now,
		};
		return must(
			await doorstep.confirmHandback(
				AGENT,
				ORDER,
				event,
				await signCustodyEvent(event, device.privateKey),
				true,
				now,
			),
		);
	};

	return {
		audit,
		alerts,
		orders,
		cases,
		timeline,
		presence,
		inspecting,
		wallets,
		rail,
		settlement,
		settlements,
		flaky,
		clock,
		doorstep,
		deliver,
		inTransit,
		accepted,
		returned,
		advance: (ms: number) => {
			now += ms;
		},
		status: async () => (await orders.load(ORDER))?.status,
		summary: async () => {
			const w = await wallets.open(WALLET);
			const a = w.allocations[ORDER];
			return {
				available: w.available as number,
				sellerPaid: (a?.sellerPaid ?? 0) as number,
				refunded: (a?.refundConfirmed ?? 0) as number,
			};
		},
	};
}
