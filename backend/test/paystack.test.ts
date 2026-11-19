import { createHmac } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';

/*
 * Paystack connector. Paystack and Supabase are both faked: no network, no database.
 * Checks the documented request format, the status mapping, that browser/webhook data is never trusted,
 * both webhook signature formats, and the settings guards.
 */

const rpcCalls: { fn: string; args: Record<string, unknown> }[] = [];
let tableRows: Record<string, unknown> = {};
let rpcResult = 'paid';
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
      from: (table: string) => chain(tableRows[table] ?? { data: null, error: null }),
      rpc: (fn: string, args: Record<string, unknown>) => {
        rpcCalls.push({ fn, args });
        return chain({ data: rpcResult, error: null });
      },
      storage: { from: () => chain({ data: null, error: null }) },
      auth: { getUser: async () => ({ data: { user: null }, error: { message: 'no' } }) },
    }),
    publicFileUrl: () => null,
  };
});

const SECRET = 'sk_test_' + 'a1b2c3d4e5'.repeat(4);
const WHSEC = 'whsec_' + 'z9'.repeat(16);
const ENV = {
  NODE_ENV: 'test',
  PAYMENT_PROVIDER: 'paystack',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'x'.repeat(40),
  FRONTEND_URL: 'https://shop.example',
  API_PUBLIC_URL: 'https://api.example',
  PAYSTACK_SECRET_KEY: SECRET,
};

let pk: typeof import('../src/payments/paystack.js');
let envMod: typeof import('../src/config/env.js');
let app: Express;
const realFetch = globalThis.fetch;
const fetchMock = vi.fn();
const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const txn = (over: Record<string, unknown> = {}) => ({
  status: true,
  message: 'Verification successful',
  data: { id: 4099260516, status: 'success', reference: 'PGT-ABCDEFGHJKLMNP', amount: 3500, currency: 'GHS', ...over },
});

beforeAll(async () => {
  Object.assign(process.env, ENV);
  envMod = await import('../src/config/env.js');
  envMod.resetEnvCache();
  pk = await import('../src/payments/paystack.js');
  const { createApp } = await import('../src/app.js');
  app = createApp();
});
beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  rpcCalls.length = 0;
  tableRows = {};
  rpcResult = 'paid';
  delete process.env.PAYSTACK_WEBHOOK_SECRET;
  envMod.resetEnvCache();
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('status mapping', () => {
  it('maps Paystack states without guessing', () => {
    expect(pk.mapPaystackStatus('success')).toBe('successful');
    expect(pk.mapPaystackStatus('failed')).toBe('failed');
    expect(pk.mapPaystackStatus('reversed')).toBe('failed');
    expect(pk.mapPaystackStatus('abandoned')).toBe('cancelled');
    for (const s of ['ongoing', 'pending', 'processing', 'queued', 'something-new']) expect(pk.mapPaystackStatus(s)).toBe('pending');
  });
});

describe('starting a payment', () => {
  const args = {
    txRef: 'PGT-ABCDEFGHJKLMNP',
    amountMinor: 3500,
    currency: 'GHS',
    customer: { email: 'reader@example.com', name: 'Reader' },
    redirectUrl: 'https://shop.example/checkout/status/PO-1',
    description: 'Money Is Blood (GH₵35.00)',
  };

  it('sends the documented request with the secret key and returns the hosted page', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { status: true, data: { authorization_url: 'https://checkout.paystack.com/abc', access_code: 'abc', reference: args.txRef } }));
    const out = await pk.paystack.initialize(args);
    expect(out.checkoutUrl).toBe('https://checkout.paystack.com/abc');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.paystack.co/transaction/initialize');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe(`Bearer ${SECRET}`);
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({
      email: 'reader@example.com',
      amount: '3500',
      currency: 'GHS',
      reference: args.txRef,
      callback_url: args.redirectUrl,
      channels: ['card', 'mobile_money'],
    });
  });
  it('refuses an answer for a different reference', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { status: true, data: { authorization_url: 'https://checkout.paystack.com/abc', reference: 'OTHER' } }));
    await expect(pk.paystack.initialize(args)).rejects.toMatchObject({ code: 'PAYMENT_PROVIDER_ERROR' });
  });
  it('reports a provider error without leaking details', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { status: false, message: 'Invalid key' }));
    await expect(pk.paystack.initialize(args)).rejects.toMatchObject({ status: 502, code: 'PAYMENT_PROVIDER_ERROR' });
  });
});

describe('verifying a payment', () => {
  it('calls the documented verify endpoint with our reference', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, txn()));
    const v = await pk.paystack.verify({ txRef: 'PGT-ABCDEFGHJKLMNP', providerTransactionId: '999' });
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.paystack.co/transaction/verify/PGT-ABCDEFGHJKLMNP');
    expect(v).toEqual({ txRef: 'PGT-ABCDEFGHJKLMNP', providerTransactionId: '4099260516', status: 'successful', amountMinor: 3500, currency: 'GHS' });
  });
  it('refuses a transaction whose reference does not match', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, txn({ reference: 'PGT-SOMEONEELSE' })));
    expect(await pk.paystack.verify({ txRef: 'PGT-ABCDEFGHJKLMNP' })).toBeNull();
  });
  it('treats an unknown reference as not found', async () => {
    fetchMock.mockResolvedValue(jsonResponse(400, { status: false, message: 'Transaction reference not found' }));
    expect(await pk.paystack.verify({ txRef: 'PGT-ABCDEFGHJKLMNP' })).toBeNull();
  });
  it('throws (so nothing is recorded) when Paystack is down', async () => {
    fetchMock.mockResolvedValue(jsonResponse(503, {}));
    await expect(pk.paystack.verify({ txRef: 'PGT-ABCDEFGHJKLMNP' })).rejects.toMatchObject({ status: 502 });
  });
  it('marks a non-integer amount as invalid so the amount check fails', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, txn({ amount: '35.5' })));
    const v = await pk.paystack.verify({ txRef: 'PGT-ABCDEFGHJKLMNP' });
    expect(Number.isNaN(v!.amountMinor)).toBe(true);
  });
  it('passes failed and abandoned results through', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, txn({ status: 'failed' })));
    expect((await pk.paystack.verify({ txRef: 'PGT-ABCDEFGHJKLMNP' }))!.status).toBe('failed');
    fetchMock.mockResolvedValue(jsonResponse(200, txn({ status: 'abandoned' })));
    expect((await pk.paystack.verify({ txRef: 'PGT-ABCDEFGHJKLMNP' }))!.status).toBe('cancelled');
  });
});

describe('webhook signatures', () => {
  const raw = Buffer.from(JSON.stringify({ event: 'charge.success', data: { id: 1, reference: 'PGT-ABCDEFGHJKLMNP' } }));
  const legacy = (key: string, body: Buffer) => createHmac('sha512', key).update(body).digest('hex');
  const signed = (t: number, body: Buffer, secret = WHSEC) => `t=${t},v1=whk_1:${createHmac('sha512', secret).update(`${t}.`).update(body).digest('hex')}`;

  it('accepts a correct x-paystack-signature and rejects others', () => {
    expect(pk.verifyLegacyHeader(raw, legacy(SECRET, raw), SECRET)).toBe(true);
    expect(pk.verifyLegacyHeader(raw, legacy('sk_test_wrong', raw), SECRET)).toBe(false);
    expect(pk.verifyLegacyHeader(Buffer.from(raw.toString() + ' '), legacy(SECRET, raw), SECRET)).toBe(false);
    expect(pk.verifyLegacyHeader(raw, undefined, SECRET)).toBe(false);
    expect(pk.verifyLegacyHeader(raw, 'not-hex', SECRET)).toBe(false);
  });
  it('accepts a fresh Paystack-Signature and rejects stale, forged or malformed ones', () => {
    const now = 1_800_000_000;
    expect(pk.verifySignedHeader(raw, signed(now, raw), WHSEC, now)).toBe(true);
    expect(pk.verifySignedHeader(raw, `${signed(now, raw)},v1=whk_2:${'0'.repeat(128)}`, WHSEC, now)).toBe(true);
    expect(pk.verifySignedHeader(raw, signed(now - 301, raw), WHSEC, now)).toBe(false);
    expect(pk.verifySignedHeader(raw, signed(now, raw, 'whsec_other'), WHSEC, now)).toBe(false);
    expect(pk.verifySignedHeader(raw, `t=${now}`, WHSEC, now)).toBe(false);
    expect(pk.verifySignedHeader(raw, `t=${now},t=${now},v1=x:y`, WHSEC, now)).toBe(false);
  });
});

describe('webhook endpoint', () => {
  const event = { event: 'charge.success', data: { id: 4099260516, reference: 'PGT-ABCDEFGHJKLMNP', amount: 1, status: 'success' } };
  const body = JSON.stringify(event);
  const sig = createHmac('sha512', SECRET).update(body).digest('hex');
  const post = (headers: Record<string, string>, payload = body) =>
    request(app).post('/api/payments/webhook/paystack').set('Content-Type', 'application/json').set(headers).send(payload);

  it('rejects a missing or wrong signature with 401 and records nothing', async () => {
    expect((await post({})).status).toBe(401);
    expect((await post({ 'x-paystack-signature': createHmac('sha512', 'sk_test_x').update(body).digest('hex') })).status).toBe(401);
    expect(rpcCalls).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('re-fetches the transaction from Paystack instead of trusting the webhook body', async () => {
    tableRows.payments = { data: { tx_ref: 'PGT-ABCDEFGHJKLMNP' }, error: null };
    fetchMock.mockResolvedValue(jsonResponse(200, txn()));
    const res = await post({ 'x-paystack-signature': sig });
    expect(res.status).toBe(200);
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.paystack.co/transaction/verify/PGT-ABCDEFGHJKLMNP');
    expect(rpcCalls[0].args).toMatchObject({ p_provider: 'paystack', p_status: 'successful', p_amount_minor: 3500, p_event_key: 'paystack:4099260516:successful' });
  });
  it('sends a replayed webhook to the database with the same event key (applied once there)', async () => {
    tableRows.payments = { data: { tx_ref: 'PGT-ABCDEFGHJKLMNP' }, error: null };
    fetchMock.mockImplementation(async () => jsonResponse(200, txn()));
    await post({ 'x-paystack-signature': sig });
    rpcResult = 'duplicate';
    const second = await post({ 'x-paystack-signature': sig });
    expect(second.body.outcome).toBe('duplicate');
    expect(rpcCalls.map((c) => c.args.p_event_key)).toEqual(['paystack:4099260516:successful', 'paystack:4099260516:successful']);
  });
  it('ignores an unknown reference and non-charge events', async () => {
    tableRows.payments = { data: null, error: null };
    expect((await post({ 'x-paystack-signature': sig })).body.ignored).toBe('unknown reference');
    const other = JSON.stringify({ event: 'transfer.success', data: { reference: 'X' } });
    const res = await post({ 'x-paystack-signature': createHmac('sha512', SECRET).update(other).digest('hex') }, other);
    expect(res.status).toBe(200);
    expect(rpcCalls).toHaveLength(0);
  });
  it('requires Paystack-Signature once a signing secret is configured', async () => {
    process.env.PAYSTACK_WEBHOOK_SECRET = WHSEC;
    envMod.resetEnvCache();
    expect((await post({ 'x-paystack-signature': sig })).status).toBe(401);
    tableRows.payments = { data: { tx_ref: 'PGT-ABCDEFGHJKLMNP' }, error: null };
    fetchMock.mockResolvedValue(jsonResponse(200, txn()));
    const t = Math.floor(Date.now() / 1000);
    const header = `t=${t},v1=whk_1:${createHmac('sha512', WHSEC).update(`${t}.`).update(body).digest('hex')}`;
    expect((await post({ 'paystack-signature': header })).status).toBe(200);
  });
});

describe('settings', () => {
  const withEnv = (vars: Record<string, string | undefined>, fn: () => void) => {
    const saved: Record<string, string | undefined> = {};
    for (const [k, v] of Object.entries(vars)) {
      saved[k] = process.env[k];
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    envMod.resetEnvCache();
    try {
      fn();
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      envMod.resetEnvCache();
    }
  };

  it('requires a well-formed secret key', () => {
    withEnv({ PAYSTACK_SECRET_KEY: undefined }, () => expect(() => envMod.env()).toThrow(/PAYSTACK_SECRET_KEY/));
    withEnv({ PAYSTACK_SECRET_KEY: 'pk_test_abcdefghijkl' }, () => expect(() => envMod.env()).toThrow(/PAYSTACK_SECRET_KEY/));
  });
  it('refuses a live key unless explicitly allowed', () => {
    withEnv({ PAYSTACK_SECRET_KEY: 'sk_live_abcdefghijklmnop' }, () => expect(() => envMod.env()).toThrow(/PAYSTACK_ALLOW_LIVE/));
    withEnv({ PAYSTACK_SECRET_KEY: 'sk_live_abcdefghijklmnop', PAYSTACK_ALLOW_LIVE: 'true' }, () => expect(envMod.paystackTestMode()).toBe(false));
  });
  it('requires a test-buyer list for test keys in production', () => {
    withEnv({ NODE_ENV: 'production' }, () => expect(() => envMod.env()).toThrow(/PAYSTACK_TEST_BUYERS/));
    withEnv({ NODE_ENV: 'production', PAYSTACK_TEST_BUYERS: 'me@example.com' }, () => expect(envMod.paystackTestMode()).toBe(true));
  });
  it('reports test mode to the storefront', async () => {
    const res = await request(app).get('/api/config');
    expect(res.body).toMatchObject({ payment_provider: 'paystack', payments_enabled: true, test_payments: true });
  });
});
