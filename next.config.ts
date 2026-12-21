import type { NextConfig } from 'next';

const isProduction = process.env.NODE_ENV === 'production';

/** The origin of an address from the environment, or nothing when it is unset or not an address. */
function originOf(value: string | undefined): string[] {
  try {
    return value ? [new URL(value).origin] : [];
  } catch {
    return [];
  }
}

const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseOrigins = originOf(supabase).flatMap((origin) => [origin, origin.replace(/^https:/, 'wss:')]);

/**
 * What the browser may contact from a page: our own server, Supabase, and the two broker
 * sockets the chart connects to directly. Everything else is refused, so an injected script
 * has nowhere to send data. Scripts and styles keep 'unsafe-inline' because Next.js writes
 * inline hydration scripts and a nonce would force every page to render per request.
 */
const pageSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  // News stories bring their own pictures from the publisher.
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src ${['\'self\'', ...supabaseOrigins,
    ...originOf(process.env.NEXT_PUBLIC_BINANCE_WS_URL || 'wss://data-stream.binance.vision'),
    ...originOf(process.env.NEXT_PUBLIC_DERIV_WS_URL || 'wss://api.derivws.com')].join(' ')}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/**
 * A Web Worker follows the policy of the script file it was started from. The Pine script
 * worker needs 'unsafe-eval' (PineTS compiles to JavaScript, see AGENTS.md), so it gets no
 * network at all: a script cannot send anything anywhere. The page itself never gets
 * 'unsafe-eval'; this policy on the script files does not apply to the page.
 */
const scriptFileSecurityPolicy = "default-src 'none'; script-src 'self' 'unsafe-eval'; connect-src 'none'";

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const nextConfig: NextConfig = {
  // The calendar CSV import posts a file of many years (tens of MB). Without this, the proxy layer keeps only the first 10 MB.
  experimental: { proxyClientMaxBodySize: '150mb' },
  reactStrictMode: true,
  poweredByHeader: false,
  // Bundling `ws` breaks its optional native helpers.
  serverExternalPackages: ['ws'],
  async headers() {
    // The development server needs eval and a hot-reload socket, so the policies are production only.
    if (!isProduction) return [{ source: '/(.*)', headers: securityHeaders }];
    return [
      {
        source: '/((?!_next/static).*)',
        headers: [...securityHeaders, { key: 'Content-Security-Policy', value: pageSecurityPolicy }],
      },
      {
        source: '/_next/static/:path*',
        headers: [...securityHeaders, { key: 'Content-Security-Policy', value: scriptFileSecurityPolicy }],
      },
    ];
  },
};

export default nextConfig;
