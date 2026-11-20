import { approveAgreement, draftAgreement } from "../src/agreement";
import {
	applyProviderEvent,
	openWallet,
	requestTopup,
	reserve,
	type WalletMirror,
} from "../src/ledger";
import { paise } from "../src/money";
import { acceptOffer, openNegotiation, submitOffer } from "../src/negotiation";
import {
	type CommandContext,
	type Order,
	type OrderCommand,
	placeOrder,
	transition,
} from "../src/order";
import { markVerified } from "../src/provider-boundary";
import { must } from "./helpers";

export const T0 = 1_800_000_000_000;
export const PRICE = paise(4_350_000);

export const BUYER = { role: "buyer", userId: "u-buyer" } as const;
export const OTHER_BUYER = { role: "buyer", userId: "u-other" } as const;
export const SELLER = { role: "seller", userId: "u-seller" } as const;
export const AGENT = { role: "agent", userId: "agent-7" } as const;
export const OTHER_AGENT = { role: "agent", userId: "agent-9" } as const;
export const REVIEWER = { role: "reviewer", userId: "rev-1" } as const;
export const SYSTEM = { role: "system", userId: "svc-web" } as const;

export const SESSION = { sessionId: "insp-1", nonce: "nonce-abc" } as const;

export function lockedOrder(
	opts: { doorstepRejectionEligible?: boolean } = {},
): Order {
	return lockedOrderAndWallet(opts).order;
}

/** Negotiation → frozen agreement → reserved wallet funds → order in FUNDS_LOCKED, plus the buyer's wallet. */
export function lockedOrderAndWallet(
	opts: { doorstepRejectionEligible?: boolean } = {},
): { order: Order; wallet: WalletMirror } {
	const n = must(
		acceptOffer(
			must(
				submitOffer(
					openNegotiation({
						tradeId: "t-1",
						buyerId: "u-buyer",
						sellerId: "u-seller",
						listingPrice: paise(4_800_000),
						buyerCeiling: paise(4_500_000),
						sellerFloor: paise(4_200_000),
					}),
					{ party: "buyer", userId: "u-buyer" },
					PRICE,
				),
			),
			{ party: "seller", userId: "u-seller" },
		),
	);
	const draft = must(
		draftAgreement(
			{
				tradeId: "t-1",
				listingVersion: "listing-v3",
				item: {
					title: "Used phone",
					identity: "model-x-128-blue",
					condition: "minor scuffs",
				},
				price: PRICE,
				accessories: ["charger"],
				exclusions: [],
				inspectionChecklist: [
					{
						id: "req-1",
						requirement: "Screen has no cracks",
						method: "visual",
					},
				],
				evidenceRefs: ["ev-1"],
				doorstepRejectionEligible: opts.doorstepRejectionEligible ?? true,
				deliveryCity: "Hyderabad",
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
			must(requestTopup(openWallet("w-1"), "txn-1", paise(4_500_000))),
			markVerified({
				type: "TOPUP_CONFIRMED",
				eventId: "e-1",
				providerTxnId: "txn-1",
				amount: paise(4_500_000),
			}),
		),
	).wallet;
	const wallet = must(reserve(funded, "o-1", PRICE));
	const reservation = wallet.allocations["o-1"];
	if (!reservation) throw new Error("fixture: reservation missing");
	const order = must(
		placeOrder({
			orderId: "o-1",
			agreement,
			buyerId: "u-buyer",
			sellerId: "u-seller",
			reservation,
		}),
	);
	return { order, wallet };
}

export function ctx(
	actor: CommandContext["actor"],
	extra: Partial<Omit<CommandContext, "actor">> = {},
): CommandContext {
	return { actor, now: T0, ...extra };
}

/** Applies a command that must succeed and returns the new order. */
export function step(
	order: Order,
	command: OrderCommand,
	c: CommandContext,
): Order {
	return must(transition(order, command, c)).order;
}

export function inTransit(
	opts: { doorstepRejectionEligible?: boolean } = {},
): Order {
	const dispatched = step(
		lockedOrder(opts),
		{
			type: "SUBMIT_DISPATCH",
			courierRef: "courier-sbx",
			parcelId: "PCL-1",
			destinationCity: "Hyderabad",
			packagePhotoRefs: ["ev-pack-1"],
		},
		ctx(SELLER),
	);
	return step(
		dispatched,
		{ type: "CONFIRM_PICKUP", parcelId: "PCL-1", assignedAgentId: "agent-7" },
		ctx(SYSTEM),
	);
}

export function arrived(
	opts: { doorstepRejectionEligible?: boolean } = {},
): Order {
	return step(
		inTransit(opts),
		{ type: "AGENT_CHECK_IN", parcelId: "PCL-1", checkInCodeVerified: true },
		ctx(AGENT),
	);
}

export function inspecting(
	opts: { doorstepRejectionEligible?: boolean } = {},
): Order {
	return step(
		arrived(opts),
		{ type: "START_INSPECTION", ...SESSION, ttlMs: 15 * 60_000 },
		ctx(AGENT),
	);
}

/** A buyer acceptance that satisfies every precondition. */
export function acceptCommand(
	order: Order,
): Extract<OrderCommand, { type: "ACCEPT_ITEM" }> {
	return {
		type: "ACCEPT_ITEM",
		...SESSION,
		agreementHash: order.agreementHash,
		attestation: true,
	};
}

export const acceptCtx = (
	extra: Partial<Omit<CommandContext, "actor">> = {},
): CommandContext =>
	ctx(BUYER, { stepUpFresh: true, agentPresent: true, ...extra });

export function accepted(): Order {
	const o = inspecting();
	return step(o, acceptCommand(o), acceptCtx());
}

export function rejected(
	reason: "NOT_SATISFIED" | "MISMATCH" = "NOT_SATISFIED",
): Order {
	return step(
		inspecting(),
		{ type: "REJECT_ITEM", ...SESSION, reason },
		ctx(BUYER),
	);
}
