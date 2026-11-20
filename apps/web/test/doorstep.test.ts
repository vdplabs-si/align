import { describe, expect, test } from "bun:test";
import {
	acceptOffer,
	applyProviderEvent,
	approveAgreement,
	draftAgreement,
	type Order,
	openNegotiation,
	openWallet,
	paise,
	placeOrder,
	requestTopup,
	reserve,
	submitOffer,
	transition,
} from "@align/domain";
import { markVerified } from "@align/domain/provider-boundary";
import type { Principal } from "../src/lib/authz/policy";
import {
	DoorstepService,
	MemoryOrderRepository,
	PresenceTracker,
} from "../src/lib/doorstep/doorstep-service";
import {
	type CustodyEvent,
	newDeviceKeyPair,
	readInspectionToken,
	signCustodyEvent,
} from "../src/lib/doorstep/signatures";

const T0 = 1_800_000_000_000;
const SECRET = "inspection-secret-0123456789-abcdefghijk";
const CODE = "4821";
const BUYER: Principal = {
	kind: "user",
	userId: "u-buyer",
	role: "buyer",
	stepUpFresh: true,
};
const BUYER_NO_STEP: Principal = {
	kind: "user",
	userId: "u-buyer",
	role: "buyer",
	stepUpFresh: false,
};
const OTHER_BUYER: Principal = {
	kind: "user",
	userId: "u-other",
	role: "buyer",
	stepUpFresh: true,
};
const AGENT: Principal = { kind: "user", userId: "agent-7", role: "agent" };
const OTHER_AGENT: Principal = {
	kind: "user",
	userId: "agent-9",
	role: "agent",
};

const must = <T>(
	r: { ok: true; value: T } | { ok: false; error: unknown },
): T => {
	if (!r.ok) throw new Error(JSON.stringify(r.error));
	return r.value;
};
const reason = (r: { ok: boolean; error?: unknown }) =>
	r.ok ? "ok" : (r.error as { reason: string }).reason;

/** Negotiate → freeze → fund → reserve → place → dispatch → pickup: an order IN_TRANSIT. */
function inTransitOrder(): Order {
	const P = paise;
	const n = must(
		acceptOffer(
			must(
				submitOffer(
					openNegotiation({
						tradeId: "t-1",
						buyerId: "u-buyer",
						sellerId: "u-seller",
						listingPrice: P(5_000),
						buyerCeiling: P(4_500),
						sellerFloor: P(4_000),
					}),
					{ party: "buyer", userId: "u-buyer" },
					P(4_350),
				),
			),
			{ party: "seller", userId: "u-seller" },
		),
	);
	const draft = must(
		draftAgreement(
			{
				tradeId: "t-1",
				listingVersion: "v1",
				item: { title: "Phone", identity: "x", condition: "scuffs" },
				price: P(4_350),
				accessories: [],
				exclusions: [],
				inspectionChecklist: [
					{ id: "req-1", requirement: "Screen", method: "visual" },
				],
				evidenceRefs: [],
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
	const funded = must(
		applyProviderEvent(
			must(requestTopup(openWallet("w"), "txn", P(4_500))),
			markVerified({
				type: "TOPUP_CONFIRMED",
				eventId: "e",
				providerTxnId: "txn",
				amount: P(4_500),
			}),
		),
	).wallet;
	const reservation = must(reserve(funded, "o-1", P(4_350))).allocations["o-1"];
	if (!reservation) throw new Error("no reservation");
	let o = must(
		placeOrder({
			orderId: "o-1",
			agreement,
			buyerId: "u-buyer",
			sellerId: "u-seller",
			reservation,
		}),
	);
	const seller = {
		actor: { role: "seller" as const, userId: "u-seller" },
		now: T0,
	};
	const system = { actor: { role: "system" as const, userId: "svc" }, now: T0 };
	o = must(
		transition(
			o,
			{
				type: "SUBMIT_DISPATCH",
				courierRef: "c",
				parcelId: "PCL-1",
				destinationCity: "Pune",
				packagePhotoRefs: ["ev"],
			},
			seller,
		),
	).order;
	return must(
		transition(
			o,
			{ type: "CONFIRM_PICKUP", parcelId: "PCL-1", assignedAgentId: "agent-7" },
			system,
		),
	).order;
}

async function setup() {
	const orders = new MemoryOrderRepository();
	await orders.save(inTransitOrder(), -1);
	const presence = new PresenceTracker();
	const device = await newDeviceKeyPair();
	const codeHash = Array.from(
		new Uint8Array(
			await crypto.subtle.digest("SHA-256", new TextEncoder().encode(CODE)),
		),
		(b) => b.toString(16).padStart(2, "0"),
	).join("");
	const service = new DoorstepService({
		orders,
		presence,
		inspectionSecret: SECRET,
		checkInCodeHash: (id) => (id === "o-1" ? codeHash : undefined),
		deviceKey: (agentId, deviceId) =>
			agentId === "agent-7" && deviceId === "dev-1"
				? device.publicJwk
				: undefined,
	});
	const inspecting = async () => {
		must(await service.checkIn(AGENT, "o-1", "PCL-1", CODE, T0));
		return must(await service.startInspection(AGENT, "o-1", 15 * 60_000, T0))
			.buyerToken;
	};
	return { service, orders, presence, device, inspecting };
}

describe("check-in proves presence only", () => {
	test("AT-08: the agent's check-in with the buyer's code records presence; nothing is accepted", async () => {
		const { service } = await setup();
		const o = must(await service.checkIn(AGENT, "o-1", "PCL-1", CODE, T0));
		expect(o.status).toBe("AGENT_ARRIVED");
		expect(o.decision).toBeUndefined();
	});

	test("FR-10: only the assigned agent can check in, and only with the right code", async () => {
		const { service } = await setup();
		expect(
			reason(await service.checkIn(OTHER_AGENT, "o-1", "PCL-1", CODE, T0)),
		).toBe("not_related");
		expect(
			reason(await service.checkIn(AGENT, "o-1", "PCL-1", "0000", T0)),
		).toBe("check_in_code_invalid");
	});

	test("AT-08: the agent cannot accept for the buyer, even holding the buyer's token", async () => {
		const { service, inspecting } = await setup();
		const token = await inspecting();
		expect(reason(await service.accept(AGENT, "o-1", token, true, T0))).toBe(
			"role_not_permitted",
		);
	});
});

describe("acceptance needs the buyer, step-up and a present agent", () => {
	test("FR-12: the buyer accepts with their own token and step-up while the agent is present", async () => {
		const { service, inspecting } = await setup();
		const token = await inspecting();
		const o = must(
			await service.accept(BUYER, "o-1", token, true, T0 + 60_000),
		);
		expect(o.status).toBe("BUYER_ACCEPTED");
	});

	test("FR-12: a stale step-up, a tampered token or another buyer's session is refused", async () => {
		const { service, inspecting } = await setup();
		const token = await inspecting();
		expect(
			reason(await service.accept(BUYER_NO_STEP, "o-1", token, true, T0)),
		).toBe("step_up_required");
		expect(
			reason(await service.accept(BUYER, "o-1", `${token}x`, true, T0)),
		).toBe("token_bad_signature");
		expect(
			reason(await service.accept(OTHER_BUYER, "o-1", token, true, T0)),
		).toBe("not_related");
		const claims = must(await readInspectionToken(token, SECRET, T0));
		expect(claims.buyerId).toBe("u-buyer");
	});

	test("AT-09: acceptance is refused once the agent's heartbeat has lapsed", async () => {
		const { service, inspecting } = await setup();
		const token = await inspecting();
		expect(
			reason(await service.accept(BUYER, "o-1", token, true, T0 + 3 * 60_000)),
		).toBe("agent_not_present");
	});

	test("AT-10: no AI result is needed or used: acceptance rests on the buyer and agent proof only", async () => {
		const { service, inspecting, presence } = await setup();
		const token = await inspecting();
		presence.heartbeat("o-1", "agent-7", T0 + 4 * 60_000);
		expect(
			must(await service.accept(BUYER, "o-1", token, true, T0 + 4 * 60_000))
				.status,
		).toBe("BUYER_ACCEPTED");
	});
});

describe("rejection, handback and fail-closed paths", () => {
	test("AT-11: the buyer can return the item as 'not satisfied'", async () => {
		const { service, inspecting } = await setup();
		const token = await inspecting();
		expect(
			must(await service.reject(BUYER, "o-1", token, "NOT_SATISFIED", T0))
				.status,
		).toBe("BUYER_REJECTED");
	});

	test("AT-12: a handback signed by the agent's registered device sets custody", async () => {
		const { service, inspecting, device } = await setup();
		must(
			await service.reject(BUYER, "o-1", await inspecting(), "MISMATCH", T0),
		);
		const event: CustodyEvent = {
			orderId: "o-1",
			parcelId: "PCL-1",
			deviceId: "dev-1",
			at: T0,
		};
		const o = must(
			await service.confirmHandback(
				AGENT,
				"o-1",
				event,
				await signCustodyEvent(event, device.privateKey),
				true,
				T0,
			),
		);
		expect(o.status).toBe("RETURN_IN_AGENT_CUSTODY");
	});

	test("AT-13: a failed scan or the wrong parcel opens a return exception", async () => {
		const { service, inspecting, device } = await setup();
		must(await service.reject(BUYER, "o-1", await inspecting(), "DAMAGE", T0));
		const wrong: CustodyEvent = {
			orderId: "o-1",
			parcelId: "PCL-X",
			deviceId: "dev-1",
			at: T0,
		};
		const o = must(
			await service.confirmHandback(
				AGENT,
				"o-1",
				wrong,
				await signCustodyEvent(wrong, device.privateKey),
				true,
				T0,
			),
		);
		expect(o.status).toBe("RETURN_EXCEPTION");
	});

	test("FR-15: an unsigned or forged offline custody event waits instead of counting", async () => {
		const { service, inspecting } = await setup();
		must(
			await service.reject(BUYER, "o-1", await inspecting(), "MISMATCH", T0),
		);
		const event: CustodyEvent = {
			orderId: "o-1",
			parcelId: "PCL-1",
			deviceId: "dev-1",
			at: T0,
		};
		const forged = await newDeviceKeyPair();
		const o = must(
			await service.confirmHandback(
				AGENT,
				"o-1",
				event,
				await signCustodyEvent(event, forged.privateKey),
				true,
				T0,
			),
		);
		expect(o.status).toBe("RETURN_HANDOFF_PENDING");
	});

	test("AT-14: accept and reject racing on one session give exactly one outcome or human review", async () => {
		const { service, inspecting, orders } = await setup();
		const token = await inspecting();
		const [a, r] = await Promise.all([
			service.accept(BUYER, "o-1", token, true, T0),
			service.reject(BUYER, "o-1", token, "MISMATCH", T0),
		]);
		const final = (await orders.load("o-1"))?.status;
		expect([a.ok, r.ok].some(Boolean)).toBe(true);
		expect([
			"BUYER_ACCEPTED",
			"BUYER_REJECTED",
			"HUMAN_REVIEW_REQUIRED",
		]).toContain(final ?? "");
		expect(
			final === "HUMAN_REVIEW_REQUIRED" ||
				[a.ok, r.ok].filter(Boolean).length === 1,
		).toBe(true);
	});

	test("FR-17: a lapsed agent heartbeat interrupts the inspection and nothing is accepted", async () => {
		const { service, inspecting, orders } = await setup();
		const token = await inspecting();
		expect(await service.sweepLapsedInspections(T0 + 5 * 60_000)).toEqual([
			"o-1",
		]);
		expect((await orders.load("o-1"))?.status).toBe("INSPECTION_INTERRUPTED");
		expect(
			reason(await service.accept(BUYER, "o-1", token, true, T0 + 5 * 60_000)),
		).toBe("invalid_transition");
	});
});
