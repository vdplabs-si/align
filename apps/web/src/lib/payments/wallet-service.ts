/**
 * Wallet application service: domain ledger + compare-and-swap persistence (PRD §12.3).
 *
 * Every write is conditional on the version that was read. Two requests racing for the
 * same balance cannot both succeed: the loser re-reads and is re-evaluated against the
 * new state (AT-06). The repository interface is implemented with Prisma on AlloyDB; the
 * in-memory version here backs tests and the sandbox.
 */
import {
	applyProviderEvent,
	type DomainError,
	err,
	ok,
	openWallet,
	type Paise,
	type PayoutAuthorization,
	type ProviderEvent,
	type RefundAuthorization,
	type Result,
	requestPayout,
	requestRefund,
	requestTopup,
	reserve,
	type Verified,
	type WalletMirror,
} from "@align/domain";

export interface WalletRepository {
	load(walletId: string): Promise<WalletMirror | undefined>;
	/** Saves only if the stored version still equals `expectedVersion` (-1: must not exist). */
	save(next: WalletMirror, expectedVersion: number): Promise<boolean>;
}

export class MemoryWalletRepository implements WalletRepository {
	private readonly rows = new Map<string, WalletMirror>();

	async load(walletId: string): Promise<WalletMirror | undefined> {
		return this.rows.get(walletId);
	}

	async save(next: WalletMirror, expectedVersion: number): Promise<boolean> {
		const current = this.rows.get(next.walletId);
		if ((current?.version ?? -1) !== expectedVersion) return false;
		this.rows.set(next.walletId, next);
		return true;
	}
}

export type ServiceError =
	| DomainError
	| {
			readonly code: "CONCURRENT_UPDATE";
			readonly reason: "retries_exhausted";
	  };

const MAX_ATTEMPTS = 3;

export class WalletService {
	constructor(private readonly repo: WalletRepository) {}

	async open(walletId: string): Promise<WalletMirror> {
		const existing = await this.repo.load(walletId);
		if (existing) return existing;
		await this.repo.save(openWallet(walletId), -1);
		return (await this.repo.load(walletId)) ?? openWallet(walletId);
	}

	/** Read, apply a pure ledger step, write with CAS; on conflict re-read and re-apply. */
	private async mutate(
		walletId: string,
		step: (w: WalletMirror) => Result<WalletMirror, DomainError>,
	): Promise<Result<WalletMirror, ServiceError>> {
		for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
			const current = await this.open(walletId);
			const next = step(current);
			if (!next.ok) return next;
			if (await this.repo.save(next.value, current.version)) return next;
		}
		return err({ code: "CONCURRENT_UPDATE", reason: "retries_exhausted" });
	}

	requestTopup(walletId: string, providerTxnId: string, amount: Paise) {
		return this.mutate(walletId, (w) => requestTopup(w, providerTxnId, amount));
	}

	reserveForOrder(walletId: string, orderId: string, amount: Paise) {
		return this.mutate(walletId, (w) => reserve(w, orderId, amount));
	}

	/** Applies a webhook-verified provider event; a duplicate is a no-op. */
	applyVerifiedEvent(walletId: string, event: Verified<ProviderEvent>) {
		return this.mutate(walletId, (w) => {
			const out = applyProviderEvent(w, event);
			return out.ok ? ok(out.value.wallet) : out;
		});
	}

	/** Locked funds move only with the authorization minted by the order state machine. */
	requestPayout(walletId: string, auth: PayoutAuthorization) {
		return this.mutate(walletId, (w) => requestPayout(w, auth));
	}

	requestRefund(walletId: string, auth: RefundAuthorization) {
		return this.mutate(walletId, (w) => requestRefund(w, auth));
	}
}
