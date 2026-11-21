/**
 * The server-side environment variables apps/web reads, by name (see .env.example).
 * Values come from apps/web/.env.local locally and Secret Manager in the cloud.
 */
export interface ServerEnv {
	readonly ALIGN_ENV?: string | undefined;
	readonly SANDBOX_AUTH_ENABLED?: string | undefined;
	readonly SESSION_SECRET?: string | undefined;
	readonly SANDBOX_DEMO_PINS?: string | undefined;
	readonly AI_SERVICE_URL?: string | undefined;
	readonly AI_SANDBOX_CALLER_TOKEN?: string | undefined;
	readonly PAYMENTS_LIVE_ENABLED?: string | undefined;
	readonly COURIER_LIVE_ENABLED?: string | undefined;
	readonly PAYMENT_PROVIDER?: string | undefined;
}

export const serverEnv = (): ServerEnv => process.env as ServerEnv;
