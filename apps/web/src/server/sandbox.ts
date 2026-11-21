/**
 * The sandbox application: every ALIGN service wired in memory and seeded with demo
 * listings. Pages and form actions call this object; it calls the same domain state
 * machine, ledger, webhook verification and settlement code the tests exercise.
 *
 * Sandbox only (FR-21, AT-20): money moves through signed sandbox webhooks, the payment
 * partner and courier are simulated, and the agent's device key lives on the server.
 * Secrets are generated per process. State resets when the server restarts; the Prisma
 * repositories on AlloyDB replace the memory ones without changing these call sites.
 */
import {
	type AgreementTerms,
	err,
	type InspectionCheck,
	type Order,
	ok,
	type Paise,
	paise,
	placeOrder,
	type RejectReason,
	type Result,
	transition,
	walletSummary,
} from "@align/domain";
import { type AdviceOutcome, AiAdvisor } from "../lib/ai/advisor";
import { MemoryAuditLog } from "../lib/audit/audit-log";
import { AttemptLimiter, parseDemoPins, stepUp } from "../lib/auth/demo-users";
import type { Session } from "../lib/auth/session";
import { authorize, type Principal } from "../lib/authz/policy";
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
import { releaseMode } from "../lib/flags";
import {
	acceptSuggestion,
	aiSuggest,
	correctField,
	type PublishedListing,
	publishListing,
} from "../lib/listing/publish";
import { MemoryOpsAlerts } from "../lib/ops/alerts";
import {
	SandboxPaymentProvider,
	selectPaymentMode,
} from "../lib/payments/provider";
import {
	MemoryWalletRepository,
	WalletService,
} from "../lib/payments/wallet-service";
import { MemoryWebhookInbox, verifyWebhook } from "../lib/payments/webhook";
import { CaseService, MemoryCaseRepository } from "../lib/review/case-service";
import { SandboxPayoutRail } from "../lib/settlement/payout-rail";
import {
	MemorySettlementRepository,
	SettlementService,
} from "../lib/settlement/settlement-service";
import {
	RecordingOrderRepository,
	timelineFor,
} from "../lib/timeline/timeline";
import {
	MemoryTradeRepository,
	TradeService,
} from "../lib/trade/trade-service";
import { type ServerEnv, serverEnv } from "./env";

export type FieldSource = "Seller-declared" | "AI-inferred";

/** A published listing plus the seller's private settings, which never leave the server. */
export interface ListingRecord {
	readonly listing: PublishedListing;
	readonly price: Paise;
	/** PRIVATE to the seller and the server. */
	readonly sellerFloor: Paise;
	readonly city: string;
	readonly sources: {
		readonly title: FieldSource;
		readonly condition: FieldSource;
		readonly accessories: FieldSource;
	};
	readonly aiDraft?: { readonly condition: string };
	readonly createdAt: number;
}

export type Observed = "present" | "absent" | "unclear";

export interface OrderMeta {
	readonly orderId: string;
	readonly tradeId: string;
	readonly listingId: string;
	/** Shown only to the buyer; the agent types it at the door. */
	readonly checkInCode: string;
	readonly checkInHash: string;
	parcelId?: string;
	/** Delivered only to the buyer's authenticated page. */
	buyerToken?: string;
	readonly observations: Record<string, Observed>;
}

export type AppError = {
	readonly code: string;
	readonly reason: string;
	readonly message?: string;
};
export type AppResult<T> = Result<T, AppError>;

const MERCHANT = "align-sandbox-merchant";
const KEY_ID = "sbx-k1";
const AGENT_ID = "demo-agent";
const DEVICE_ID = "sandbox-device-1";
const SYSTEM: Principal = { kind: "system" };

export const walletIdOf = (userId: string) => `w-${userId}`;

const sha256Hex = async (text: string) =>
	Array.from(
		new Uint8Array(
			await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
		),
		(b) => b.toString(16).padStart(2, "0"),
	).join("");

const secret = () => `${crypto.randomUUID()}${crypto.randomUUID()}`;
const code4 = () =>
	String(1000 + ((crypto.getRandomValues(new Uint16Array(1))[0] ?? 0) % 9000));

export class SandboxApp {
	readonly clock = () => Date.now();
	readonly audit = new MemoryAuditLog();
	readonly alerts = new MemoryOpsAlerts();
	private readonly tradeRepo = new MemoryTradeRepository();
	readonly trades = new TradeService({
		trades: this.tradeRepo,
		audit: this.audit,
		clock: this.clock,
	});
	readonly orders = new RecordingOrderRepository(
		new MemoryOrderRepository(),
		this.clock,
	);
	readonly wallets = new WalletService(new MemoryWalletRepository());
	readonly rail = new SandboxPayoutRail();
	readonly settlement: SettlementService;
	readonly cases: CaseService;
	/** Sandbox presence window: long enough for one person to play every role. */
	readonly presence = new PresenceTracker(15 * 60_000);
	readonly limiter = new AttemptLimiter();
	readonly listings = new Map<string, ListingRecord>();
	readonly orderMeta = new Map<string, OrderMeta>();
	readonly topups = new Map<
		string,
		{
			readonly walletId: string;
			readonly txn: string;
			readonly amount: number;
			state: "pending" | "confirmed";
		}
	>();
	private readonly webhookSecret = secret();
	private readonly partner = new SandboxPaymentProvider(
		MERCHANT,
		KEY_ID,
		this.webhookSecret,
	);
	private readonly inbox = new MemoryWebhookInbox();
	private readonly webhookConfig = {
		secrets: new Map([[KEY_ID, this.webhookSecret]]),
		merchantAccount: MERCHANT,
	};
	private doorstepService?: DoorstepService;
	private device?: Awaited<ReturnType<typeof newDeviceKeyPair>>;
	private seq = 0;
	private alertsSeen = 0;

	constructor(private readonly env: ServerEnv) {
		this.settlement = new SettlementService({
			orders: this.orders,
			wallets: this.wallets,
			settlements: new MemorySettlementRepository(),
			rail: this.rail,
			alerts: this.alerts,
			audit: this.audit,
			walletOf: (o) => walletIdOf(o.buyerId),
			clock: this.clock,
		});
		this.cases = new CaseService({
			cases: new MemoryCaseRepository(),
			orders: this.orders,
			settlement: this.settlement,
			audit: this.audit,
			clock: this.clock,
		});
	}

	get paymentMode() {
		const mode = releaseMode(this.env);
		return mode.ok ? selectPaymentMode(this.env) : mode;
	}

	get pins() {
		try {
			return parseDemoPins(this.env.SANDBOX_DEMO_PINS);
		} catch {
			return {};
		}
	}

	advisor(): AiAdvisor | null {
		const token = this.env.AI_SANDBOX_CALLER_TOKEN;
		if (token === undefined || token.length < 32) return null;
		return new AiAdvisor({
			baseUrl: this.env.AI_SERVICE_URL ?? "http://localhost:8000",
			callerToken: token,
			timeoutMs: 4_000,
		});
	}

	private async doorstep(): Promise<DoorstepService> {
		if (this.doorstepService) return this.doorstepService;
		this.device = await newDeviceKeyPair();
		const device = this.device;
		this.doorstepService = new DoorstepService({
			orders: this.orders,
			presence: this.presence,
			inspectionSecret: secret(),
			checkInCodeHash: (orderId) => this.orderMeta.get(orderId)?.checkInHash,
			deviceKey: (agentId, deviceId) =>
				agentId === AGENT_ID && deviceId === DEVICE_ID
					? device.publicJwk
					: undefined,
		});
		return this.doorstepService;
	}

	private nextId(prefix: string) {
		this.seq += 1;
		return `${prefix}-${1000 + this.seq}`;
	}

	/** Opens review cases for alerts raised since the last call. */
	async syncCases() {
		const all = this.alerts.list();
		for (const alert of all.slice(this.alertsSeen))
			await this.cases.openFromAlert(alert);
		this.alertsSeen = all.length;
	}

	/** Step-up with the session owner's PIN; returns the refreshed session for the cookie. */
	stepUp(session: Session, pin: string): Result<Session, string> {
		const out = stepUp(session, pin, this.pins, this.clock(), this.limiter);
		return out.ok ? out : err(out.error);
	}

	// ---- listings (W03, W04)

	async seed() {
		if (this.listings.size > 0) return;
		const demo = [
			{
				title: "Phone A · 128 GB · Used, good",
				condition: "Minor scuffs on the frame",
				ai: "Like new",
				accessories: ["charger", "box"],
				price: 4_800_000,
				floor: 4_137_500,
				city: "Hyderabad",
			},
			{
				title: "Laptop B · 16 GB RAM · 512 GB",
				condition: "Light wear on two keys",
				ai: "Excellent",
				accessories: ["charger"],
				price: 6_200_000,
				floor: 5_500_000,
				city: "Pune",
			},
			{
				title: "Headphones C · Noise cancelling",
				condition: "Ear pads replaced",
				ai: "Like new",
				accessories: ["case", "cable"],
				price: 950_000,
				floor: 800_000,
				city: "Bengaluru",
			},
		];
		for (const d of demo)
			await this.createListing("demo-seller", {
				title: d.title,
				condition: d.condition,
				aiCondition: d.ai,
				accessories: d.accessories,
				price: d.price,
				floor: d.floor,
				city: d.city,
				photoCount: 3,
			});
	}

	async createListing(
		sellerId: string,
		input: {
			title: string;
			condition: string;
			aiCondition?: string;
			accessories: readonly string[];
			price: number;
			floor: number;
			city: string;
			photoCount: number;
		},
	): Promise<AppResult<ListingRecord>> {
		const listingId = this.nextId("lst");
		const photoRefs = Array.from(
			{ length: input.photoCount },
			(_, i) => `ev-${listingId}-${i + 1}`,
		);
		const condition =
			input.aiCondition !== undefined && input.aiCondition !== input.condition
				? correctField(aiSuggest(input.aiCondition), input.condition)
				: acceptSuggestion(aiSuggest(input.condition));
		const published = await publishListing(
			{
				listingId,
				sellerId,
				title: { value: input.title, provenance: "seller_declared" },
				condition,
				accessories: {
					value: input.accessories,
					provenance: "seller_declared",
				},
				photoRefs,
			},
			1,
			new Set(photoRefs),
		);
		if (!published.ok) return err({ code: "INVALID", reason: published.error });
		let price: Paise;
		let floor: Paise;
		try {
			price = paise(input.price);
			floor = paise(input.floor);
		} catch {
			return err({ code: "INVALID", reason: "invalid_amount" });
		}
		if (floor > price)
			return err({ code: "INVALID", reason: "floor_above_price" });
		const record: ListingRecord = {
			listing: published.value,
			price,
			sellerFloor: floor,
			city: input.city,
			sources: {
				title: "Seller-declared",
				condition:
					input.aiCondition !== undefined &&
					input.aiCondition === input.condition
						? "AI-inferred"
						: "Seller-declared",
				accessories: "Seller-declared",
			},
			...(input.aiCondition !== undefined
				? { aiDraft: { condition: input.aiCondition } }
				: {}),
			createdAt: this.clock(),
		};
		this.listings.set(listingId, record);
		return ok(record);
	}

	/** Public listing data: never includes the seller's floor. */
	publicListing(r: ListingRecord) {
		return {
			listingId: r.listing.listingId,
			sellerId: r.listing.sellerId,
			title: r.listing.title,
			condition: r.listing.condition,
			accessories: r.listing.accessories,
			photoRefs: r.listing.photoRefs,
			version: r.listing.hash.slice(0, 12),
			price: r.price as number,
			city: r.city,
			sources: r.sources,
		};
	}

	/** A1 buyer intent: AI match matrix for one listing, or the human path. */
	async matchListing(
		query: string,
		r: ListingRecord,
	): Promise<AdviceOutcome | null> {
		const advisor = this.advisor();
		if (advisor === null || query.trim() === "") return null;
		const claims: Record<
			string,
			{ source: "photo_evidence" | "seller_declared"; evidence_ref?: string }
		> = {};
		for (const a of r.listing.accessories)
			claims[`req-${a.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`] = {
				source: "seller_declared",
			};
		return advisor.ask("buyer_intent", r.listing.hash.slice(0, 32), {
			query: query.slice(0, 500),
			listing: {
				price_paise: r.price,
				price_ref: `price-${r.listing.listingId}`,
				claims,
			},
		});
	}

	// ---- trades (W05–W07)

	async openTrade(
		buyer: Principal,
		listingId: string,
		firstOffer: number,
		ceiling: number,
	) {
		const r = this.listings.get(listingId);
		if (r === undefined)
			return err({ code: "NOT_FOUND", reason: "listing_not_found" });
		let offer: Paise;
		let limit: Paise;
		try {
			offer = paise(firstOffer);
			limit = paise(ceiling);
		} catch {
			return err({ code: "INVALID", reason: "invalid_amount" });
		}
		const tradeId = this.nextId("t");
		const opened = await this.trades.open(buyer, {
			tradeId,
			listingId,
			sellerId: r.listing.sellerId,
			listingPrice: r.price,
			sellerFloor: r.sellerFloor,
			buyerCeiling: limit,
		});
		if (!opened.ok) return opened;
		const offered = await this.trades.offer(buyer, tradeId, offer);
		return offered.ok ? ok(tradeId) : offered;
	}

	/** The seller turns the listing and agreed price into the promise both parties approve (FR-05). */
	async proposeTerms(seller: Principal, tradeId: string) {
		const view = await this.trades.view(seller, tradeId);
		if (!view.ok) return view;
		const r = this.listings.get(view.value.listingId);
		if (r === undefined)
			return err({ code: "NOT_FOUND", reason: "listing_not_found" });
		const agreed = view.value.negotiation.agreedPrice;
		if (agreed === undefined)
			return err({ code: "INVALID_STATE", reason: "negotiation_not_agreed" });
		const checklist: InspectionCheck[] = [
			{
				id: "req-condition",
				requirement: `Condition: ${r.listing.condition}`,
				method: "visual",
			},
			{
				id: "req-power",
				requirement: "Powers on and works",
				method: "functional_test",
			},
			...r.listing.accessories.map((a) => ({
				id: `req-${a.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
				requirement: `${a[0]?.toUpperCase() ?? ""}${a.slice(1)} included`,
				method: "count_items" as const,
			})),
		];
		const terms: AgreementTerms = {
			tradeId,
			listingVersion: r.listing.hash.slice(0, 16),
			item: {
				title: r.listing.title,
				identity: r.listing.listingId,
				condition: r.listing.condition,
			},
			price: agreed,
			accessories: r.listing.accessories,
			exclusions: [],
			inspectionChecklist: checklist,
			evidenceRefs: r.listing.photoRefs,
			doorstepRejectionEligible: true,
			deliveryCity: r.city,
		};
		return this.trades.proposeTerms(seller, tradeId, terms);
	}

	/** W09: reserves funds and places the order. Needs the frozen agreement and enough available balance. */
	async placeOrder(
		buyer: Principal,
		tradeId: string,
	): Promise<AppResult<string>> {
		if (buyer.kind !== "user")
			return err({ code: "FORBIDDEN", reason: "not_signed_in" });
		const view = await this.trades.view(buyer, tradeId);
		if (!view.ok) return view;
		if (view.value.myRole !== "buyer")
			return err({ code: "FORBIDDEN", reason: "role_not_permitted" });
		const allowed = authorize("order.place", buyer, { buyerId: buyer.userId });
		if (!allowed.allowed)
			return err({ code: "FORBIDDEN", reason: allowed.reason });
		const agreement = await this.trades.agreementFor(tradeId);
		if (!agreement.ok) return agreement;
		const existing = [...this.orderMeta.values()].find(
			(m) => m.tradeId === tradeId,
		);
		if (existing) return ok(existing.orderId);
		const orderId = this.nextId("o");
		const walletId = walletIdOf(buyer.userId);
		const reserved = await this.wallets.reserveForOrder(
			walletId,
			orderId,
			agreement.value.terms.price,
		);
		if (!reserved.ok) return reserved;
		const reservation = reserved.value.allocations[orderId];
		if (reservation === undefined)
			return err({ code: "INVARIANT", reason: "reservation_missing" });
		const sellerId = this.listings.get(view.value.listingId)?.listing.sellerId;
		if (sellerId === undefined)
			return err({ code: "NOT_FOUND", reason: "listing_not_found" });
		const placed = placeOrder({
			orderId,
			agreement: agreement.value,
			buyerId: buyer.userId,
			sellerId,
			reservation,
		});
		if (!placed.ok) return placed;
		await this.orders.save(placed.value, -1);
		const checkInCode = code4();
		this.orderMeta.set(orderId, {
			orderId,
			tradeId,
			listingId: view.value.listingId,
			checkInCode,
			checkInHash: await sha256Hex(checkInCode),
			observations: {},
		});
		return ok(orderId);
	}

	// ---- seller dispatch and sandbox courier (W10)

	async dispatch(
		seller: Principal,
		orderId: string,
	): Promise<AppResult<Order>> {
		const o = await this.orders.load(orderId);
		if (o === undefined)
			return err({ code: "NOT_FOUND", reason: "order_not_found" });
		const allowed = authorize("order.dispatch", seller, {
			sellerId: o.sellerId,
		});
		if (!allowed.allowed || seller.kind !== "user")
			return err({
				code: "FORBIDDEN",
				reason: allowed.allowed ? "role_not_permitted" : allowed.reason,
			});
		const parcelId = `PCL-${orderId.slice(2)}`;
		const sent = transition(
			o,
			{
				type: "SUBMIT_DISPATCH",
				courierRef: "sandbox-courier",
				parcelId,
				destinationCity: o.deliveryCity,
				packagePhotoRefs: [`ev-pack-${orderId}`],
			},
			{ actor: { role: "seller", userId: seller.userId }, now: this.clock() },
		);
		if (!sent.ok) return sent;
		if (!(await this.orders.save(sent.value.order, o.version)))
			return err({ code: "CONCURRENT_UPDATE", reason: "retries_exhausted" });
		// The sandbox courier picks the parcel up straight away and assigns the demo agent.
		const picked = transition(
			sent.value.order,
			{ type: "CONFIRM_PICKUP", parcelId, assignedAgentId: AGENT_ID },
			{
				actor: { role: "system", userId: "sandbox-courier" },
				now: this.clock(),
			},
		);
		if (!picked.ok) return picked;
		await this.orders.save(picked.value.order, sent.value.order.version);
		const meta = this.orderMeta.get(orderId);
		if (meta) meta.parcelId = parcelId;
		return ok(picked.value.order);
	}

	// ---- doorstep (W11–W14)

	async checkIn(agent: Principal, orderId: string, code: string) {
		const meta = this.orderMeta.get(orderId);
		return (await this.doorstep()).checkIn(
			agent,
			orderId,
			meta?.parcelId ?? "",
			code,
			this.clock(),
		);
	}

	async heartbeat(agent: Principal, orderId: string) {
		(await this.doorstep()).heartbeat(agent, orderId, this.clock());
	}

	async startInspection(agent: Principal, orderId: string) {
		const out = await (await this.doorstep()).startInspection(
			agent,
			orderId,
			20 * 60_000,
			this.clock(),
		);
		if (!out.ok) return out;
		const meta = this.orderMeta.get(orderId);
		if (meta) meta.buyerToken = out.value.buyerToken;
		return ok(out.value.order);
	}

	/** Agent-captured observation for one checklist item. */
	async observe(
		agent: Principal,
		orderId: string,
		requirementId: string,
		observed: Observed,
	) {
		const o = await this.orders.load(orderId);
		const meta = this.orderMeta.get(orderId);
		if (o === undefined || meta === undefined)
			return err({ code: "NOT_FOUND", reason: "order_not_found" });
		const allowed = authorize("inspection.evidence", agent, {
			buyerId: o.buyerId,
			...(o.shipment?.assignedAgentId
				? { assignedAgentId: o.shipment.assignedAgentId }
				: {}),
		});
		if (!allowed.allowed)
			return err({ code: "FORBIDDEN", reason: allowed.reason });
		if (o.status !== "INSPECTION_IN_PROGRESS")
			return err({ code: "INVALID_STATE", reason: "no_active_session" });
		meta.observations[requirementId] = observed;
		return ok(true);
	}

	/** A6 arrival compare: advisory only. Returns null when no AI is configured. */
	async compareArrival(orderId: string): Promise<AdviceOutcome | null> {
		const o = await this.orders.load(orderId);
		const meta = this.orderMeta.get(orderId);
		const trade = meta
			? await this.trades.agreementFor(meta.tradeId)
			: undefined;
		const advisor = this.advisor();
		if (
			o === undefined ||
			meta === undefined ||
			trade === undefined ||
			!trade.ok ||
			advisor === null
		)
			return null;
		const checklist = trade.value.terms.inspectionChecklist;
		return advisor.ask("arrival_compare", o.agreementHash.slice(0, 32), {
			requirements: checklist.map((c) => ({
				id: c.id,
				requirement: c.requirement,
			})),
			observations: checklist
				.filter((c) => meta.observations[c.id] !== undefined)
				.map((c) => ({
					requirement_id: c.id,
					observed: meta.observations[c.id],
					evidence_ref: `ev-door-${c.id}`,
				})),
		});
	}

	/** W13: the buyer accepts with their own token, a fresh PIN step-up and the agent present; payout is then requested. */
	async accept(
		session: Session,
		orderId: string,
		pin: string,
		attestation: boolean,
	): Promise<AppResult<{ session: Session }>> {
		const stepped = this.stepUp(session, pin);
		if (!stepped.ok)
			return err({
				code: "FORBIDDEN",
				reason:
					stepped.error === "wrong_pin" ? "step_up_failed" : stepped.error,
			});
		const meta = this.orderMeta.get(orderId);
		const buyer: Principal = {
			kind: "user",
			userId: session.userId,
			role: session.role,
			stepUpFresh: true,
		};
		const out = await (await this.doorstep()).accept(
			buyer,
			orderId,
			meta?.buyerToken ?? "",
			attestation,
			this.clock(),
		);
		if (!out.ok) return out;
		await this.settlement.releasePayout(SYSTEM, orderId);
		await this.syncCases();
		return ok({ session: stepped.value });
	}

	/** W14: the buyer hands the item back; no AI or seller can veto it (D-05). */
	async reject(buyer: Principal, orderId: string, reason: RejectReason) {
		const meta = this.orderMeta.get(orderId);
		const out = await (await this.doorstep()).reject(
			buyer,
			orderId,
			meta?.buyerToken ?? "",
			reason,
			this.clock(),
		);
		await this.syncCases();
		return out;
	}

	/** The agent's registered device signs the custody scan (in the sandbox the key lives on the server). */
	async scanHandback(agent: Principal, orderId: string) {
		const meta = this.orderMeta.get(orderId);
		const door = await this.doorstep();
		const device = this.device;
		if (meta === undefined || device === undefined)
			return err({ code: "NOT_FOUND", reason: "order_not_found" });
		const event: CustodyEvent = {
			orderId,
			parcelId: meta.parcelId ?? "",
			deviceId: DEVICE_ID,
			at: this.clock(),
		};
		const out = await door.confirmHandback(
			agent,
			orderId,
			event,
			await signCustodyEvent(event, device.privateKey),
			true,
			this.clock(),
		);
		if (out.ok && out.value.status === "RETURN_IN_AGENT_CUSTODY")
			await this.settlement.requestRefund(SYSTEM, orderId);
		await this.syncCases();
		return out;
	}

	// ---- wallet (W08) and the sandbox payment partner

	async startTopup(buyer: Principal, amount: number) {
		if (buyer.kind !== "user")
			return err({ code: "FORBIDDEN", reason: "not_signed_in" });
		const walletId = walletIdOf(buyer.userId);
		const allowed = authorize("wallet.topup", buyer, {
			walletOwnerId: buyer.userId,
		});
		if (!allowed.allowed)
			return err({ code: "FORBIDDEN", reason: allowed.reason });
		let value: Paise;
		try {
			value = paise(amount);
		} catch {
			return err({ code: "INVALID", reason: "invalid_amount" });
		}
		const txn = this.partner.createTopupIntent();
		const out = await this.wallets.requestTopup(walletId, txn, value);
		if (!out.ok) return out;
		this.topups.set(txn, { walletId, txn, amount, state: "pending" });
		return ok(txn);
	}

	/** Sandbox partner: sends the signed callback a real partner would send; it goes through verifyWebhook. */
	async partnerTopup(
		ownerId: string,
		txn: string,
		outcome: "confirm" | "fail",
	) {
		const t = this.topups.get(txn);
		if (t === undefined || t.walletId !== walletIdOf(ownerId))
			return err({ code: "NOT_FOUND", reason: "topup_not_found" });
		const hook = await this.partner.webhook(
			outcome === "confirm" ? "TOPUP_CONFIRMED" : "TOPUP_FAILED",
			txn,
			outcome === "confirm" ? t.amount : undefined,
			this.clock(),
		);
		const verified = await verifyWebhook(
			hook.rawBody,
			hook.signature,
			this.webhookConfig,
			this.inbox,
			this.clock(),
		);
		if (!verified.ok) return err({ code: "WEBHOOK", reason: verified.error });
		const applied = await this.wallets.applyVerifiedEvent(
			t.walletId,
			verified.value,
		);
		if (!applied.ok) return applied;
		t.state = "confirmed";
		return ok(true);
	}

	async partnerSettlement(
		orderId: string,
		kind: "payout" | "refund",
		outcome: "confirm" | "fail" | "mismatch",
	) {
		const o = await this.orders.load(orderId);
		if (o === undefined)
			return err({ code: "NOT_FOUND", reason: "order_not_found" });
		const type =
			kind === "payout"
				? outcome === "fail"
					? "PAYOUT_FAILED"
					: "PAYOUT_CONFIRMED"
				: outcome === "fail"
					? "REFUND_FAILED"
					: "REFUND_CONFIRMED";
		const amount =
			outcome === "fail"
				? undefined
				: outcome === "mismatch"
					? (o.lockedAmount as number) - 100
					: (o.lockedAmount as number);
		const hook = await this.partner.webhook(
			type,
			orderId,
			amount,
			this.clock(),
		);
		const verified = await verifyWebhook(
			hook.rawBody,
			hook.signature,
			this.webhookConfig,
			this.inbox,
			this.clock(),
		);
		if (!verified.ok) return err({ code: "WEBHOOK", reason: verified.error });
		const out = await this.settlement.applyProviderEvent(verified.value);
		await this.syncCases();
		return out;
	}

	async walletFor(userId: string) {
		const w = await this.wallets.open(walletIdOf(userId));
		return {
			summary: walletSummary(w),
			topups: [...this.topups.values()].filter(
				(t) => t.walletId === w.walletId,
			),
		};
	}

	// ---- reads

	/** The caller's own negotiations, each built from their role-scoped view. */
	async tradesFor(p: Principal) {
		const views = [];
		for (const r of await this.tradeRepo.all()) {
			const v = await this.trades.view(p, r.tradeId);
			if (v.ok) views.push(v.value);
		}
		return views;
	}

	async ordersFor(p: Principal): Promise<Order[]> {
		if (p.kind !== "user") return [];
		const all = await this.orders.all();
		return all.filter((o) => {
			if (p.role === "buyer") return o.buyerId === p.userId;
			if (p.role === "seller") return o.sellerId === p.userId;
			if (p.role === "agent") return o.shipment?.assignedAgentId === p.userId;
			return false;
		});
	}

	timeline(p: Principal, orderId: string) {
		return timelineFor(p, orderId, {
			orders: this.orders,
			walletSummary: async (o) =>
				walletSummary(await this.wallets.open(walletIdOf(o.buyerId))),
			caseAssignees: async (id) =>
				(await this.cases.casesForOrder(id)).flatMap((c) =>
					c.assigneeId ? [c.assigneeId] : [],
				),
			clock: this.clock,
		});
	}

	async sweep() {
		const interrupted = await (await this.doorstep()).sweepLapsedInspections(
			this.clock(),
		);
		const stale = await this.settlement.sweepStale();
		await this.syncCases();
		return { interrupted, stale };
	}
}

const holder = globalThis as typeof globalThis & {
	__alignSandbox?: Promise<SandboxApp>;
};

/** One sandbox per server process (kept across dev reloads). */
export function sandbox(): Promise<SandboxApp> {
	holder.__alignSandbox ??= (async () => {
		const app = new SandboxApp(serverEnv());
		await app.seed();
		return app;
	})();
	return holder.__alignSandbox;
}
