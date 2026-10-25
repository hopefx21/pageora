import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Request } from 'express';
import request from 'supertest';
import type { Express } from 'express';
import { resetEnvCache } from '../src/config/env.js';
import { clientAddress, clientIpFallbacks, clientIpKey } from '../src/lib/clientIp.js';
import { userOrIp } from '../src/middleware/rateLimits.js';

/*
 * Which visitor address the rate limiters count (CLIENT_IP_SOURCE).
 * All addresses are from the reserved documentation ranges (RFC 5737 / RFC 3849).
 */
const saved = { ...process.env };
const setSource = (source?: 'proxy' | 'cloudflare') => {
  if (source) process.env.CLIENT_IP_SOURCE = source;
  else delete process.env.CLIENT_IP_SOURCE;
  resetEnvCache();
};
const fakeReq = (headers: Record<string, string | string[]>, ip = '192.0.2.10', user?: { id: string }) =>
  ({ headers, ip, user }) as unknown as Request;

beforeAll(() => {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'x'.repeat(40),
    PAYMENT_PROVIDER: 'none',
    TRUST_PROXY: '1',
  });
});
afterAll(() => {
  process.env = saved;
  resetEnvCache();
});

describe('CLIENT_IP_SOURCE setting', () => {
  it('defaults to proxy when not set', async () => {
    setSource();
    const { env } = await import('../src/config/env.js');
    expect(env().CLIENT_IP_SOURCE).toBe('proxy');
  });
  it('rejects an unknown value instead of guessing', async () => {
    process.env.CLIENT_IP_SOURCE = 'header';
    resetEnvCache();
    const { env } = await import('../src/config/env.js');
    expect(() => env()).toThrow(/CLIENT_IP_SOURCE/);
    setSource();
  });
});

describe('proxy mode (default)', () => {
  beforeEach(() => setSource('proxy'));
  it('ignores CF-Connecting-IP, so it cannot be faked locally', () => {
    expect(clientAddress(fakeReq({ 'cf-connecting-ip': '203.0.113.7' }))).toBe('192.0.2.10');
  });
});

describe('cloudflare mode', () => {
  beforeEach(() => setSource('cloudflare'));

  it('uses a valid IPv4 CF-Connecting-IP', () => {
    expect(clientAddress(fakeReq({ 'cf-connecting-ip': '203.0.113.7' }))).toBe('203.0.113.7');
    expect(clientAddress(fakeReq({ 'cf-connecting-ip': ' 203.0.113.7 ' }))).toBe('203.0.113.7');
  });

  it('groups IPv6 by /56, the same key express-rate-limit uses by default', () => {
    const a = clientIpKey(fakeReq({ 'cf-connecting-ip': '2001:db8:1:2a00::1' }));
    const b = clientIpKey(fakeReq({ 'cf-connecting-ip': '2001:db8:1:2aff:ffff::9' }));
    const other = clientIpKey(fakeReq({ 'cf-connecting-ip': '2001:db8:1:2b00::1' }));
    expect(a).toBe('2001:db8:1:2a00::/56');
    expect(b).toBe(a);
    expect(other).not.toBe(a);
  });

  it('treats an IPv4 address written in IPv6 form as the IPv4 address', () => {
    expect(clientIpKey(fakeReq({ 'cf-connecting-ip': '::ffff:203.0.113.7' }))).toBe('203.0.113.7');
  });

  it.each([
    ['a list', '203.0.113.7, 198.51.100.9'],
    ['an address with a port', '203.0.113.7:5555'],
    ['a bracketed IPv6 with a port', '[2001:db8::1]:443'],
    ['blank', '   '],
    ['garbage', 'not-an-ip'],
  ])('refuses %s and falls back to req.ip', (_label, value) => {
    expect(clientAddress(fakeReq({ 'cf-connecting-ip': value }))).toBe('192.0.2.10');
  });

  it('refuses a header repeated as a list', () => {
    expect(clientAddress(fakeReq({ 'cf-connecting-ip': ['203.0.113.7', '198.51.100.9'] }))).toBe('192.0.2.10');
  });

  it('falls back to req.ip when the header is missing, and counts it', () => {
    const before = clientIpFallbacks();
    expect(clientAddress(fakeReq({}))).toBe('192.0.2.10');
    expect(clientIpFallbacks()).toBe(before + 1);
  });

  it('signed-in limits still count the user, not the address', () => {
    const user = { id: '7c1e2d3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f' };
    expect(userOrIp(fakeReq({ 'cf-connecting-ip': '203.0.113.7' }, '192.0.2.10', user))).toBe(user.id);
    expect(userOrIp(fakeReq({ 'cf-connecting-ip': '203.0.113.7' }))).toBe('203.0.113.7');
  });
});

/*
 * Through the real app. The newsletter form limit is 8 per 10 minutes per visitor; an empty body is
 * refused (400) before the database, but the limiter still counts it. Each test uses its own addresses.
 */
describe('form rate limit through the app', () => {
  let app: Express;
  const hit = (headers: Record<string, string>) => {
    let r = request(app).post('/api/newsletter');
    for (const [k, v] of Object.entries(headers)) r = r.set(k, v);
    return r.send({});
  };
  beforeAll(async () => {
    setSource('cloudflare');
    const { createApp } = await import('../src/app.js');
    app = createApp() as Express;
  });

  it('cloudflare mode: a fake X-Forwarded-For does not get around the limit', async () => {
    setSource('cloudflare');
    const statuses: number[] = [];
    for (let i = 0; i < 9; i++) {
      statuses.push((await hit({ 'CF-Connecting-IP': '203.0.113.20', 'X-Forwarded-For': `198.51.100.${i + 1}` })).status);
    }
    expect(statuses.slice(0, 8).every((s) => s === 400)).toBe(true);
    expect(statuses[8]).toBe(429);
  });

  it('cloudflare mode: different visitors have separate limits', async () => {
    setSource('cloudflare');
    for (let i = 0; i < 9; i++) await hit({ 'CF-Connecting-IP': '203.0.113.30' });
    expect((await hit({ 'CF-Connecting-IP': '203.0.113.30' })).status).toBe(429);
    expect((await hit({ 'CF-Connecting-IP': '203.0.113.31' })).status).toBe(400);
  });

  it('proxy mode: a different CF-Connecting-IP each time does not reset the limit', async () => {
    setSource('proxy');
    const statuses: number[] = [];
    for (let i = 0; i < 9; i++) statuses.push((await hit({ 'CF-Connecting-IP': `203.0.113.${100 + i}` })).status);
    expect(statuses.slice(0, 8).every((s) => s === 400)).toBe(true);
    expect(statuses[8]).toBe(429);
  });

  /*
   * Which key was counted: express-rate-limit returns a short hash of the key in the RateLimit-Policy
   * header (pk = base64 of the first 12 hex characters of sha256(key)). Comparing it with the hash of an
   * expected address shows exactly which address the limiter used, without the server revealing it.
   */
  const pkOf = (key: string) => Buffer.from(createHash('sha256').update(key).digest('hex').slice(0, 12)).toString('base64');
  const pkFrom = (headers: Record<string, string | string[] | undefined>) => String(headers['ratelimit-policy'] ?? '').match(/pk=:([^:]+):/)?.[1];
  const LOCAL = '127.0.0.1'; // supertest's socket address (::ffff:127.0.0.1, which the key turns into IPv4)

  it('cloudflare mode: counts the CF-Connecting-IP address', async () => {
    setSource('cloudflare');
    const res = await hit({ 'CF-Connecting-IP': '203.0.113.60' });
    expect(pkFrom(res.headers)).toBe(pkOf('203.0.113.60'));
  });

  it('cloudflare mode: a spoofed X-Forwarded-For is not the counted address', async () => {
    setSource('cloudflare');
    const res = await hit({ 'CF-Connecting-IP': '203.0.113.61', 'X-Forwarded-For': '198.51.100.61' });
    expect(pkFrom(res.headers)).toBe(pkOf('203.0.113.61'));
    expect(pkFrom(res.headers)).not.toBe(pkOf('198.51.100.61'));
  });

  it('proxy mode: a spoofed CF-Connecting-IP is not the counted address', async () => {
    setSource('proxy');
    const res = await hit({ 'CF-Connecting-IP': '203.0.113.62' });
    expect(pkFrom(res.headers)).toBe(pkOf(LOCAL));
  });

  it('cloudflare mode: an invalid CF-Connecting-IP falls back to the connection address', async () => {
    setSource('cloudflare');
    for (const bad of ['203.0.113.63:5555', '203.0.113.63, 198.51.100.63', 'not-an-ip']) {
      const res = await hit({ 'CF-Connecting-IP': bad });
      expect(pkFrom(res.headers)).toBe(pkOf(LOCAL));
    }
  });

  it('cloudflare mode: CF-Connecting-IP sent twice on the wire is refused', async () => {
    setSource('cloudflare');
    // A real HTTP request with two separate CF-Connecting-IP lines (supertest cannot send that).
    const server = http.createServer(app).listen(0);
    try {
      const { port } = server.address() as AddressInfo;
      const headers = await new Promise<http.IncomingHttpHeaders>((resolve, reject) => {
        const r = http.request(
          {
            host: '127.0.0.1',
            port,
            method: 'POST',
            path: '/api/newsletter',
            headers: { 'content-type': 'application/json', 'cf-connecting-ip': ['203.0.113.64', '198.51.100.64'] },
          },
          (res) => {
            res.resume();
            resolve(res.headers);
          },
        );
        r.on('error', reject);
        r.end('{}');
      });
      expect(pkFrom(headers)).toBe(pkOf(LOCAL));
      expect(pkFrom(headers)).not.toBe(pkOf('203.0.113.64'));
      expect(pkFrom(headers)).not.toBe(pkOf('198.51.100.64'));
    } finally {
      server.close();
    }
  });

  it('the refusal does not reveal the address', async () => {
    setSource('cloudflare');
    for (let i = 0; i < 8; i++) await hit({ 'CF-Connecting-IP': '203.0.113.40' });
    const res = await hit({ 'CF-Connecting-IP': '203.0.113.40' });
    expect(res.status).toBe(429);
    expect(JSON.stringify(res.body) + JSON.stringify(res.headers)).not.toContain('203.0.113.40');
  });
});
