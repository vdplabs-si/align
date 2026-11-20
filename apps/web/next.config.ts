import type { NextConfig } from "next";

const securityHeaders = [
	{ key: "X-Frame-Options", value: "DENY" },
	{ key: "X-Content-Type-Options", value: "nosniff" },
	{ key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
	{
		key: "Strict-Transport-Security",
		value: "max-age=63072000; includeSubDomains",
	},
	{
		key: "Content-Security-Policy",
		value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
	},
];

const config: NextConfig = {
	poweredByHeader: false,
	transpilePackages: ["@align/domain"],
	async headers() {
		return [{ source: "/:path*", headers: securityHeaders }];
	},
};

export default config;
