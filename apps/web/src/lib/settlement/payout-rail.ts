/**
 * Outbound settlement calls to the licensed payment partner (D-02, FR-13, FR-16).
 *
 * ALIGN never holds funds: it asks the partner to pay the seller or refund the buyer and
 * waits for the partner's signed webhook. Every request carries an idempotency key, so a
 * retry can never pay twice. Amounts come from the server's locked amount, never from a
 * client. The sandbox rail records requests and never contacts a real provider.
 */
import type { Paise } from "@align/domain";

export interface SettlementRequest {
	readonly orderId: string;
	readonly amount: Paise;
	readonly idempotencyKey: string;
}

export interface RailReceipt {
	/** The partner's reference for this request. */
	readonly providerRef: string;
	/** True when the partner had already seen this idempotency key. */
	readonly replayed: boolean;
}

export interface PayoutRail {
	requestPayout(req: SettlementRequest): Promise<RailReceipt>;
	requestRefund(req: SettlementRequest): Promise<RailReceipt>;
}

/** Sandbox partner: idempotent on the key, records every call, moves no real money. */
export class SandboxPayoutRail implements PayoutRail {
	readonly calls: { kind: "PAYOUT" | "REFUND"; req: SettlementRequest }[] = [];
	/** Every call, including replays of a key the partner already saw. */
	attempts = 0;
	private readonly seen = new Map<string, string>();

	private record(
		kind: "PAYOUT" | "REFUND",
		req: SettlementRequest,
	): RailReceipt {
		this.attempts += 1;
		const prior = this.seen.get(req.idempotencyKey);
		if (prior !== undefined) return { providerRef: prior, replayed: true };
		const providerRef = `sbx-${kind.toLowerCase()}-${req.orderId}`;
		this.seen.set(req.idempotencyKey, providerRef);
		this.calls.push({ kind, req });
		return { providerRef, replayed: false };
	}

	async requestPayout(req: SettlementRequest) {
		return this.record("PAYOUT", req);
	}
	async requestRefund(req: SettlementRequest) {
		return this.record("REFUND", req);
	}
}
