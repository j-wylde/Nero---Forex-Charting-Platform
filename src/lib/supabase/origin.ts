/**
 * The address the visitor used, not the server's internal one. Behind a proxy (Fly) the
 * request URL says https://localhost:3000, so redirects built from it send people to localhost.
 * Falls back to the request URL's own origin when no usable host header is present.
 */
export function publicOrigin(headers: Headers, fallback: string): string {
  const host = (headers.get('x-forwarded-host') ?? headers.get('host') ?? '').split(',')[0].trim();
  if (!/^[A-Za-z0-9.-]+(:\d{1,5})?$/.test(host)) return fallback;
  const forwarded = (headers.get('x-forwarded-proto') ?? '').split(',')[0].trim();
  const fallbackProto = new URL(fallback).protocol.replace(':', '');
  const proto = forwarded === 'http' || forwarded === 'https' ? forwarded : fallbackProto;
  return `${proto}://${host}`;
}
