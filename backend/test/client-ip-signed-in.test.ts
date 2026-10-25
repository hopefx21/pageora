import { beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';

/*
 * Signed-in limits through the real app, in cloudflare mode: the download limit (30 per 10 minutes)
 * counts the signed-in user, so changing address does not reset it and another user is not affected.
 * Supabase is faked: each test token maps to one user, and no one owns the book (403 until limited).
 */
const USERS: Record<string, string> = {
  'token-reader-one-0123456789abcdef': '6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
  'token-reader-two-0123456789abcdef': '7b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e',
};

vi.mock('../src/lib/supabase.js', () => {
  const chain = (result: unknown): any => {
    const proxy: any = new Proxy(function () {}, {
      get: (_t, prop) => (prop === 'then' ? (resolve: (v: unknown) => void) => resolve(result) : () => proxy),
      apply: () => proxy,
    });
    return proxy;
  };
  return {
    db: () => ({
      auth: {
        getUser: async (token: string) =>
          USERS[token] ? { data: { user: { id: USERS[token], email: 'reader@example.com' } }, error: null } : { data: { user: null }, error: { message: 'bad' } },
      },
      from: (table: string) => chain(table === 'profiles' ? { data: { role: 'customer', display_name: 'Reader', email: 'reader@example.com' }, error: null } : { data: null, error: null }),
      rpc: () => chain({ data: null, error: null }),
      storage: { from: () => chain({ data: null, error: null }) },
    }),
    publicFileUrl: () => null,
  };
});

let app: Express;
const BOOK = '2b6f1c3e-8d4a-4f1b-9c2e-1a2b3c4d5e6f';
const download = (token: string, ip: string) =>
  request(app).post(`/api/downloads/${BOOK}`).set('Authorization', `Bearer ${token}`).set('CF-Connecting-IP', ip);

beforeAll(async () => {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    PAYMENT_PROVIDER: 'none',
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'x'.repeat(40),
    TRUST_PROXY: '1',
    CLIENT_IP_SOURCE: 'cloudflare',
  });
  const { resetEnvCache } = await import('../src/config/env.js');
  resetEnvCache();
  const { createApp } = await import('../src/app.js');
  app = createApp() as Express;
});

describe('signed-in rate limits (cloudflare mode)', () => {
  it('changing address does not reset a signed-in user’s download limit', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) statuses.push((await download('token-reader-one-0123456789abcdef', `203.0.113.${i + 1}`)).status);
    expect(statuses.slice(0, 30).every((s) => s === 403)).toBe(true);
    expect(statuses[30]).toBe(429);
  });

  it('another user on the same address keeps their own limit', async () => {
    expect((await download('token-reader-two-0123456789abcdef', '203.0.113.31')).status).toBe(403);
  });
});
