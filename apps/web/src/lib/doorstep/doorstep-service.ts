/**
 * Doorstep inspection service (W11–W14, FR-10, FR-12, FR-14, FR-15, FR-17).
 *
 * Every call: authorize (docs/AUTH.md matrix) → gather server-verified facts (inspection
 * token, step-up, agent presence, device signature) → domain state machine → compare-and-
 * swap write. The agent's check-in records presence only; acceptance needs the buyer's own
 * token and step-up while the agent's heartbeat is live; a lapsed heartbeat interrupts the
 * inspection and never accepts.
 */
import {
	type DomainError,
	err,
	type Order,
	type OrderCommand,
	ok,
	type RejectReason,
	type Result,
	transition,
} from "@align/domain";
import { type Action, authorize, type Principal } from "../authz/policy";
import {
	type CustodyEvent,
	issueInspectionToken,
	randomId,
	readInspectionToken,
	verifyCustodyEvent,
} from "./signatures";

export interface OrderRepository {
	load(orderId: string): Promise<Order | undefined>;
	save(next: Order, expectedVersion: number): Promise<boolean>;
	all(): Promise<readonly Order[]>;
}

export class MemoryOrderRepository implements OrderRepository {
	private readonly rows = new Map<string, Order>();
	async load(orderId: string) {
		return this.rows.get(orderId);
	}
	async save(next: Order, expectedVersion: number) {
		if ((this.rows.get(next.orderId)?.version ?? -1) !== expectedVersion)
			return false;
		this.rows.set(next.orderId, next);
		return true;
	}
	async all() {
		return [...this.rows.values()];
	}
}

/** Server-side agent heartbeats; presence lapses after `windowMs` without one. */
export class PresenceTracker {
	private readonly seen = new Map<string, { agentId: string; at: number }>();
	constructor(private readonly windowMs = 120_000) {}
	heartbeat(orderId: string, agentId: string, now: number): void {
		this.seen.set(orderId, { agentId, at: now });
	}
	isPresent(
		orderId: string,
		agentId: string | undefined,
		now: number,
	): boolean {
		const s = this.seen.get(orderId);
		return (
			s !== undefined && s.agentId === agentId && now - s.at <= this.windowMs
		);
	}
}

export interface DoorstepDeps {
	readonly orders: OrderRepository;
	readonly presence: PresenceTracker;
	readonly inspectionSecret: string;
	/** SHA-256 hex of the buyer's check-in code for the order. */
	readonly checkInCodeHash: (orderId: string) => string | undefined;
	/** Registered device public key for an agent's device. */
	readonly deviceKey: (
		agentId: string,
		deviceId: string,
	) => JsonWebKey | undefined;
}

export type DoorstepError =
	| DomainError
	| {
			readonly code: "FORBIDDEN" | "NOT_FOUND" | "CONCURRENT_UPDATE";
			readonly reason: string;
	  };
type Out<T> = Promise<Result<T, DoorstepError>>;

const sha256 = async (text: string) =>
	Array.from(
		new Uint8Array(
			await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
		),
		(b) => b.toString(16).padStart(2, "0"),
	).join("");

const sameHex = (a: string, b: string) =>
	a.length === b.length &&
	[...a].reduce((d, c, i) => d | (c.charCodeAt(0) ^ b.charCodeAt(i)), 0) === 0;

const userOf = (p: Principal) => (p.kind === "user" ? p : undefined);

export class DoorstepService {
	constructor(private readonly deps: DoorstepDeps) {}

	/** Authorize, build the command from server facts, transition, and write with CAS. */
	private async apply(
		principal: Principal,
		orderId: string,
		action: Action | null,
		build: (o: Order) => Promise<
			Result<
				{
					command: OrderCommand;
					stepUpFresh?: boolean;
					agentPresent?: boolean;
				},
				DoorstepError
			>
		>,
		now: number,
	): Out<Order> {
		for (let attempt = 0; attempt < 3; attempt++) {
			const o = await this.deps.orders.load(orderId);
			if (o === undefined)
				return err({ code: "NOT_FOUND", reason: "order_not_found" });
			if (action !== null) {
				const refs = {
					buyerId: o.buyerId,
					sellerId: o.sellerId,
					...(o.shipment?.assignedAgentId
						? { assignedAgentId: o.shipment.assignedAgentId }
						: {}),
				};
				const decision = authorize(action, principal, refs);
				if (!decision.allowed)
					return err({ code: "FORBIDDEN", reason: decision.reason });
			}
			const built = await build(o);
			if (!built.ok) return built;
			const user = userOf(principal);
			const actor = user
				? {
						role: user.role === "payment_ops" ? "reviewer" : user.role,
						userId: user.userId,
					}
				: { role: "system" as const, userId: "svc-web" };
			const out = transition(o, built.value.command, {
				actor,
				now,
				...(built.value.stepUpFresh !== undefined
					? { stepUpFresh: built.value.stepUpFresh }
					: {}),
				...(built.value.agentPresent !== undefined
					? { agentPresent: built.value.agentPresent }
					: {}),
			});
			if (!out.ok) return out;
			if (
				out.value.duplicate ||
				(await this.deps.orders.save(out.value.order, o.version))
			)
				return ok(out.value.order);
		}
		return err({ code: "CONCURRENT_UPDATE", reason: "retries_exhausted" });
	}

	async checkIn(
		agent: Principal,
		orderId: string,
		parcelId: string,
		code: string,
		now: number,
	): Out<Order> {
		const expected = this.deps.checkInCodeHash(orderId);
		const verified =
			expected !== undefined && sameHex(await sha256(code), expected);
		const out = await this.apply(
			agent,
			orderId,
			"agent.checkin",
			async () =>
				ok({
					command: {
						type: "AGENT_CHECK_IN",
						parcelId,
						checkInCodeVerified: verified,
					},
				}),
			now,
		);
		const user = userOf(agent);
		if (out.ok && user) this.deps.presence.heartbeat(orderId, user.userId, now);
		return out;
	}

	heartbeat(agent: Principal, orderId: string, now: number): void {
		const user = userOf(agent);
		if (user?.role === "agent")
			this.deps.presence.heartbeat(orderId, user.userId, now);
	}

	/** Starts the session; the returned token goes only to the buyer's authenticated client. */
	async startInspection(
		agent: Principal,
		orderId: string,
		ttlMs: number,
		now: number,
	): Out<{ order: Order; buyerToken: string }> {
		const sessionId = randomId();
		const nonce = randomId();
		const out = await this.apply(
			agent,
			orderId,
			"inspection.start",
			async () =>
				ok({ command: { type: "START_INSPECTION", sessionId, nonce, ttlMs } }),
			now,
		);
		if (!out.ok) return out;
		const o = out.value;
		const buyerToken = await issueInspectionToken(
			{
				orderId,
				sessionId,
				nonce,
				agreementHash: o.agreementHash,
				buyerId: o.buyerId,
				expiresAt: now + ttlMs,
			},
			this.deps.inspectionSecret,
		);
		return ok({ order: o, buyerToken });
	}

	private async claims(
		buyer: Principal,
		orderId: string,
		token: string,
		now: number,
	) {
		const read = await readInspectionToken(
			token,
			this.deps.inspectionSecret,
			now,
		);
		const user = userOf(buyer);
		if (!read.ok)
			return err({ code: "FORBIDDEN" as const, reason: `token_${read.error}` });
		if (read.value.orderId !== orderId || read.value.buyerId !== user?.userId)
			return err({ code: "FORBIDDEN" as const, reason: "token_not_for_you" });
		return ok(read.value);
	}

	async accept(
		buyer: Principal,
		orderId: string,
		token: string,
		attestation: boolean,
		now: number,
	): Out<Order> {
		return this.apply(
			buyer,
			orderId,
			"order.accept",
			async (o) => {
				const c = await this.claims(buyer, orderId, token, now);
				if (!c.ok) return c;
				const command: OrderCommand = {
					type: "ACCEPT_ITEM",
					sessionId: c.value.sessionId,
					nonce: c.value.nonce,
					agreementHash: c.value.agreementHash,
					attestation,
				};
				return ok({
					command,
					stepUpFresh: userOf(buyer)?.stepUpFresh === true,
					agentPresent: this.deps.presence.isPresent(
						orderId,
						o.inspection?.agentId,
						now,
					),
				});
			},
			now,
		);
	}

	async reject(
		buyer: Principal,
		orderId: string,
		token: string,
		reason: RejectReason,
		now: number,
	): Out<Order> {
		return this.apply(
			buyer,
			orderId,
			"order.handback",
			async () => {
				const c = await this.claims(buyer, orderId, token, now);
				if (!c.ok) return c;
				return ok({
					command: {
						type: "REJECT_ITEM",
						sessionId: c.value.sessionId,
						nonce: c.value.nonce,
						reason,
					},
				});
			},
			now,
		);
	}

	/** Agent custody of a returned parcel; an offline event counts only with a valid device signature. */
	async confirmHandback(
		agent: Principal,
		orderId: string,
		event: CustodyEvent,
		signature: string | null,
		scanVerified: boolean,
		now: number,
	): Out<Order> {
		return this.apply(
			agent,
			orderId,
			"order.handback",
			async () => {
				const user = userOf(agent);
				const jwk = user
					? this.deps.deviceKey(user.userId, event.deviceId)
					: undefined;
				const signed =
					event.orderId === orderId &&
					jwk !== undefined &&
					signature !== null &&
					(await verifyCustodyEvent(event, signature, jwk));
				return ok({
					command: {
						type: "CONFIRM_HANDBACK",
						parcelId: event.parcelId,
						scanVerified,
						custodyEventSigned: signed,
						receiptRef: `rcpt-${orderId}-${event.at}`,
					},
				});
			},
			now,
		);
	}

	/** Interrupts every inspection whose agent heartbeat has lapsed (FR-17). Never accepts. */
	async sweepLapsedInspections(now: number): Promise<string[]> {
		const interrupted: string[] = [];
		for (const o of await this.deps.orders.all()) {
			const live =
				o.status === "INSPECTION_IN_PROGRESS" || o.status === "AGENT_ARRIVED";
			const agentId = o.inspection?.agentId ?? o.shipment?.assignedAgentId;
			if (!live || this.deps.presence.isPresent(o.orderId, agentId, now))
				continue;
			const out = await this.apply(
				{ kind: "system" },
				o.orderId,
				null,
				async () =>
					ok({
						command: { type: "INTERRUPT_INSPECTION", reason: "AGENT_LEFT" },
					}),
				now,
			);
			if (out.ok) interrupted.push(o.orderId);
		}
		return interrupted;
	}
}
