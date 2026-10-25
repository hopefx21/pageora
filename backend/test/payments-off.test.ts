import { beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';

/*
 * PAYMENT_PROVIDER=none (launch before real payments): paid books cannot be ordered or paid for,
 * no mock routes exist, and free books can still be claimed. Supabase is faked; the test records
 * every database function the server tries to call.
 */
const rpcCalls: string[] = [];
let claimResult: { data: unknown; error: { message: string } | null } = { data: 'added', error: null };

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
      auth: { getUser: async () => ({ data: { user: { id: '11111111-1111-1111-1111-111111111111', email: 'reader@example.com' } }, error: null }) },
      from: (table: string) => chain(table === 'profiles' ? { data: { role: 'customer', display_name: 'Reader', email: 'reader@example.com' }, error: null } : { data: null, error: null }),
      rpc: (fn: string) => { rpcCalls.push(fn); return chain(fn === 'claim_free_book' ? claimResult : { data: null, error: { message: 'should not be called' } }); },
      storage: { from: () => chain({ data: null, error: null }) },
    }),
    publicFileUrl: () => null,
  };
});

let app: Express;
const AUTH = 'Bearer fake-reader-session-token-0123456789';

beforeAll(async () => {
  Object.assign(process.env, {
    NODE_ENV: 'production',
    PAYMENT_PROVIDER: 'none',
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'x'.repeat(40),
    FRONTEND_URL: 'https://pageora.example',
  });
  delete process.env.FLUTTERWAVE_SECRET_KEY;
  delete process.env.FLUTTERWAVE_WEBHOOK_HASH;
  delete process.env.MOCK_WEBHOOK_SECRET;
  const { resetEnvCache } = await import('../src/config/env.js');
  resetEnvCache();
  const { createApp } = await import('../src/app.js');
  app = createApp() as Express;
});

describe('payments switched off (PAYMENT_PROVIDER=none)', () => {
  it('starts in production without any payment keys and says purchases are closed', async () => {
    const res = await request(app).get('/api/config');
    expect(res.body).toMatchObject({ payment_provider: 'none', payments_enabled: false, test_payments: false });
  });

  it('refuses to create an order, before touching the database', async () => {
    rpcCalls.length = 0;
    const res = await request(app).post('/api/orders').set('Authorization', AUTH).send({ book_ids: ['2b6f1c3e-8d4a-4f1b-9c2e-1a2b3c4d5e6f'] });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('PAYMENTS_DISABLED');
    expect(rpcCalls).toEqual([]);
  });

  it('refuses to start a payment', async () => {
    const res = await request(app).post('/api/payments/initialize').set('Authorization', AUTH).send({ order_number: 'PGO-000000-ABCDEF' });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('PAYMENTS_DISABLED');
  });

  it('has no mock payment routes', async () => {
    expect((await request(app).post('/api/payments/webhook/mock').send({})).status).toBe(404);
    expect((await request(app).get('/api/payments/mock/checkout/PGT-X')).status).toBe(404);
  });

  it('still lets a signed-in reader claim a free book', async () => {
    claimResult = { data: 'added', error: null };
    const res = await request(app).post('/api/me/library/3c7a2d4f-9e5b-4a2c-8d3f-2b3c4d5e6f70/claim').set('Authorization', AUTH);
    expect(res.status).toBe(201);
    expect(res.body.result).toBe('added');
    expect(rpcCalls).toContain('claim_free_book');
  });

  it('claiming twice is harmless, and paid books cannot be claimed', async () => {
    claimResult = { data: 'already_in_library', error: null };
    expect((await request(app).post('/api/me/library/3c7a2d4f-9e5b-4a2c-8d3f-2b3c4d5e6f70/claim').set('Authorization', AUTH)).body.result).toBe('already_in_library');
    claimResult = { data: null, error: { message: 'NOT_FREE' } };
    const paid = await request(app).post('/api/me/library/4d8b3e5a-0f6c-4b3d-9e4a-3c4d5e6f7081/claim').set('Authorization', AUTH);
    expect(paid.status).toBe(409);
    expect(paid.body.error.code).toBe('NOT_FREE');
  });

  it('requires sign-in to claim a free book', async () => {
    expect((await request(app).post('/api/me/library/3c7a2d4f-9e5b-4a2c-8d3f-2b3c4d5e6f70/claim')).status).toBe(401);
  });
});
