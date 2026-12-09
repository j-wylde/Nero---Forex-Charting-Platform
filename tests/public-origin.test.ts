import { describe, expect, it } from 'vitest';
import { publicOrigin } from '@/lib/supabase/origin';

const fallback = 'https://localhost:3000';

describe('publicOrigin', () => {
  it('uses the host the visitor used behind a proxy', () => {
    const h = new Headers({ host: 'chartingpips.fly.dev', 'x-forwarded-proto': 'https' });
    expect(publicOrigin(h, fallback)).toBe('https://chartingpips.fly.dev');
  });
  it('prefers x-forwarded-host and takes the first entry', () => {
    const h = new Headers({ host: 'localhost:3000', 'x-forwarded-host': 'a.example.com, b.example.com', 'x-forwarded-proto': 'https' });
    expect(publicOrigin(h, fallback)).toBe('https://a.example.com');
  });
  it('keeps a local port and protocol in development', () => {
    expect(publicOrigin(new Headers({ host: 'localhost:3000' }), 'http://localhost:3000')).toBe('http://localhost:3000');
  });
  it('falls back for a missing or malformed host', () => {
    expect(publicOrigin(new Headers(), fallback)).toBe(fallback);
    expect(publicOrigin(new Headers({ host: 'evil.com/path?x=1' }), fallback)).toBe(fallback);
  });
});
