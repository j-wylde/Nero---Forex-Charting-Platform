import 'server-only';
import { lookup as dnsLookup } from 'node:dns';
import http, { type IncomingHttpHeaders } from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';

/** Why a guarded request failed, so each caller can word it for its own users. */
export class GuardedRequestError extends Error {
  constructor(public kind: 'blocked' | 'timeout' | 'unreachable' | 'unresolved', message: string) {
    super(message);
    this.name = 'GuardedRequestError';
  }
}

function ipv4Private(a: number, b: number, c: number): boolean {
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

/** The 8 groups of an IPv6 address as numbers, or null when the text is not one. Accepts a dotted IPv4 tail. */
function ipv6Groups(address: string): number[] | null {
  let text = address.toLowerCase();
  const zone = text.indexOf('%');
  if (zone >= 0) text = text.slice(0, zone);
  const tail = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (tail) {
    const [a, b, c, d] = tail.slice(1).map(Number);
    if ([a, b, c, d].some((n) => n > 255)) return null;
    text = `${text.slice(0, tail.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const read = (part: string) => (part ? part.split(':') : []);
  const head = read(halves[0]);
  const rest = halves.length === 2 ? read(halves[1]) : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...rest].map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  return groups.length === 8 && groups.every((g) => Number.isInteger(g)) ? groups : null;
}

/**
 * True for addresses a server must never be pointed at: loopback, private, link-local,
 * metadata, carrier-grade NAT, documentation and multicast ranges, in every spelling
 * (IPv4 inside IPv6 included). Anything that is not an IP address counts as unsafe.
 */
export function isPrivateAddress(address: string): boolean {
  const version = isIP(address.replace(/%.*$/, ''));
  if (version === 4) {
    const [a, b, c] = address.split('.').map(Number);
    return ipv4Private(a, b, c);
  }
  if (version !== 6) return true;
  const g = ipv6Groups(address);
  if (!g) return true;
  const embedded = (hi: number, lo: number) => ipv4Private(hi >> 8, hi & 255, lo >> 8);
  const first96Zero = g.slice(0, 6).every((n) => n === 0);
  if (first96Zero) return true; // ::, ::1 and IPv4-compatible addresses
  if (g.slice(0, 5).every((n) => n === 0) && g[5] === 0xffff) return embedded(g[6], g[7]); // ::ffff:a.b.c.d
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((n) => n === 0)) return embedded(g[6], g[7]); // NAT64
  if (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 1) return true; // local-use NAT64
  if (g[0] === 0x2002) return true; // 6to4
  if (g[0] === 0x2001 && g[1] === 0) return true; // Teredo
  if (g[0] === 0x2001 && g[1] === 0xdb8) return true; // documentation
  if ((g[0] & 0xfe00) === 0xfc00) return true; // unique local
  if ((g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0) return true; // link-local, site-local
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  if (g[0] === 0x100 && g.slice(1, 4).every((n) => n === 0)) return true; // discard prefix
  return false;
}

export interface GuardedOptions {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs: number;
  /** Most body bytes kept. 0 reads nothing. */
  maxBytes: number;
  /** Lets a test reach a stand-in server on this machine. Never true on a deployment. */
  allowPrivate?: boolean;
  /** Decides, from the status and headers, whether the body is read at all. */
  wantBody?: (status: number, headers: IncomingHttpHeaders) => boolean;
}

export interface GuardedResponse {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

/**
 * One request that cannot be turned on the server's own network. The address checked is
 * the address connected to (the check runs inside the connection's own lookup, so a name
 * that answers differently a moment later gains nothing), and redirects are never followed.
 */
export function guardedRequest(url: URL, options: GuardedOptions): Promise<GuardedResponse> {
  const secure = url.protocol === 'https:';
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!options.allowPrivate && isIP(host) && isPrivateAddress(host)) {
    return Promise.reject(new GuardedRequestError('blocked', 'This address is not allowed'));
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error: GuardedRequestError) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      request.destroy();
      reject(error);
    };
    const request = (secure ? https : http).request(
      url,
      {
        method: options.method ?? 'GET',
        headers: { 'Accept-Encoding': 'identity', ...options.headers },
        lookup: (hostname, lookupOptions, callback) => {
          dnsLookup(hostname, { ...lookupOptions, all: true, verbatim: true }, (error, addresses) => {
            const list = Array.isArray(addresses) ? addresses : [];
            if (error || !list.length) return (callback as (e: Error | null, a?: unknown, f?: number) => void)(new GuardedRequestError('unresolved', 'The address could not be found'));
            if (!options.allowPrivate && list.some((a) => isPrivateAddress(a.address))) {
              return (callback as (e: Error | null, a?: unknown, f?: number) => void)(new GuardedRequestError('blocked', 'This address is not allowed'));
            }
            if (lookupOptions.all) return (callback as (e: Error | null, a?: unknown) => void)(null, list);
            return (callback as (e: Error | null, a?: string, f?: number) => void)(null, list[0].address, list[0].family);
          });
        },
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const reads = options.maxBytes > 0 && (options.wantBody?.(status, response.headers) ?? true);
        if (!reads) {
          response.destroy();
          settled = true;
          clearTimeout(timer);
          return resolve({ status, headers: response.headers, body: Buffer.alloc(0) });
        }
        const chunks: Buffer[] = [];
        let size = 0;
        const done = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve({ status, headers: response.headers, body: Buffer.concat(chunks).subarray(0, options.maxBytes) });
        };
        response.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
          size += chunk.length;
          if (size >= options.maxBytes) {
            done();
            response.destroy();
          }
        });
        response.on('end', done);
        response.on('error', () => (size > 0 ? done() : fail(new GuardedRequestError('unreachable', 'The connection was lost'))));
        response.on('close', done);
      },
    );
    const timer = setTimeout(() => fail(new GuardedRequestError('timeout', 'The server did not answer in time')), options.timeoutMs);
    request.on('error', (error) => {
      if (error instanceof GuardedRequestError) return fail(error);
      const cause = (error as { cause?: unknown }).cause;
      fail(cause instanceof GuardedRequestError ? cause : new GuardedRequestError('unreachable', 'The server could not be reached'));
    });
    if (options.body !== undefined) request.write(options.body);
    request.end();
  });
}
