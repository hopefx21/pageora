import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';

/*
 * PaySwitch theTeller connector. theTeller and Supabase are both faked: no network, no database.
 * Checks the documented request format, that nothing from the browser or the return URL is trusted,
 * the result-code mapping, and the background check for waiting payments.
 */

// ---- fake Supabase: configurable rows, records every rpc call ----
const rpcCalls: { fn: string; args: Record<string, unknown> }[] = [];
let tableRows: Record<string, unknown> = {};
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
        return chain({ data: 'paid', error: null });
      },
      storage: { from: () => chain({ data: null, error: null }) },
      auth: { getUser: async () => ({ data: { user: null }, error: { message: 'no' } }) },
    }),
    publicFileUrl: () => null,
  };
});

const ENV = {
  NODE_ENV: 'test',
  PAYMENT_PROVIDER: 'payswitch',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'x'.repeat(40),
  FRONTEND_URL: 'https://shop.example',
  API_PUBLIC_URL: 'https://api.example',
  PAYSWITCH_MERCHANT_ID: 'TTM-00000001',
  PAYSWITCH_API_USER: 'apiuser',
  PAYSWITCH_API_KEY: 'apikey-secret',
  PAYSWITCH_CHECKOUT_BASE: 'https://checkout-test.theteller.net',
  PAYSWITCH_API_BASE: 'https://test.theteller.net',
};

let ps: typeof import('../src/payments/payswitch.js');
let envMod: typeof import('../src/config/env.js');
const realFetch = globalThis.fetch;
const fetchMock = vi.fn();

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeAll(async () => {
  Object.assign(process.env, ENV);
  envMod = await import('../src/config/env.js');
  envMod.resetEnvCache();
  ps = await import('../src/payments/payswitch.js');
});
beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  rpcCalls.length = 0;
  tableRows = {};
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('theTeller formats', () => {
  it('writes amounts as 12-digit pesewas', () => {
    expect(ps.tellerAmount(2500)).toBe('000000002500');
    expect(ps.tellerAmount(100)).toBe('000000000100');
    expect(() => ps.tellerAmount(0)).toThrow();
    expect(() => ps.tellerAmount(12.5)).toThrow();
  });
  it('creates 12-digit references that vary', () => {
    const refs = new Set(Array.from({ length: 200 }, () => ps.tellerReference()));
    for (const r of refs) expect(r).toMatch(/^\d{12}$/);
    expect(refs.size).toBeGreaterThan(195);
  });
  it('maps documented result codes without guessing failures', () => {
    expect(ps.mapTellerStatus({ code: '000', status: 'approved' })).toBe('successful');
    expect(ps.mapTellerStatus({ code: '000', status: 'successful' })).toBe('successful');
    expect(ps.mapTellerStatus({ code: '000', status: 'something else' })).toBe('pending');
    for (const c of ['100', '101', '102', '103', '104', '105', '107', '114']) expect(ps.mapTellerStatus({ code: c, status: 'x' })).toBe('failed');
    expect(ps.mapTellerStatus({ code: '111', status: 'pending' })).toBe('pending');
    expect(ps.mapTellerStatus({ code: '999', status: '' })).toBe('pending');
  });
  it('refuses a status answer for a different reference', () => {
    expect(ps.toVerifiedTeller('000000000001', { code: '000', status: 'approved', transaction_id: '000000000002', amount: 25 })).toBeNull();
  });
  it('converts the amount to pesewas and treats a missing amount as unknown', () => {
    expect(ps.toVerifiedTeller('000000000001', { code: '000', status: 'approved', transaction_id: '000000000001', amount: 25 })).toMatchObject({
      status: 'successful', amountMinor: 2500, currency: 'GHS', providerTransactionId: '000000000001',
    });
    expect(Number.isNaN(ps.toVerifiedTeller('000000000001', { code: '000', status: 'approved', transaction_id: '000000000001' })!.amountMinor)).toBe(true);
  });
});

describe('starting a payment', () => {
  const args = {
    txRef: '123456789012',
    amountMinor: 3500,
    currency: 'GHS',
    customer: { email: 'reader@example.com', name: 'Reader' },
    redirectUrl: 'https://api.example/api/payments/return/payswitch',
    description: 'Money Is Blood (GH₵35.00)',
  };

  it('sends the documented request with Basic auth and returns the hosted page', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { status: 'success', code: 200, token: 't', checkout_url: 'https://checkout-test.theteller.net/checkout/t' }));
    const out = await ps.payswitch.initialize(args);
    expect(out.checkoutUrl).toBe('https://checkout-test.theteller.net/checkout/t');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://checkout-test.theteller.net/initiate');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe(`Basic ${Buffer.from('apiuser:apikey-secret').toString('base64')}`);
    expect(JSON.parse(init.body)).toEqual({
      merchant_id: 'TTM-00000001',
      transaction_id: '123456789012',
      desc: 'Money Is Blood (GH₵35.00)',
      amount: '000000003500',
      redirect_url: 'https://api.example/api/payments/return/payswitch',
      email: 'reader@example.com',
    });
  });
  it('refuses a checkout link that is not on theteller.net', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { status: 'success', checkout_url: 'https://evil.example/pay' }));
    await expect(ps.payswitch.initialize(args)).rejects.toMatchObject({ code: 'PAYMENT_PROVIDER_ERROR' });
  });
  it('reports a provider error without leaking details', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { status: 'failed', code: '979', reason: 'Access Denied. Invalid Credential' }));
    await expect(ps.payswitch.initialize(args)).rejects.toMatchObject({ status: 502, code: 'PAYMENT_PROVIDER_ERROR' });
  });
  it('only charges in cedis', async () => {
    await expect(ps.payswitch.initialize({ ...args, currency: 'USD' })).rejects.toMatchObject({ code: 'UNSUPPORTED_CURRENCY' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('checking a payment', () => {
  it('calls the documented status endpoint with the Merchant-Id header', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { code: '000', status: 'approved', transaction_id: '123456789012', amount: 35 }));
    const v = await ps.payswitch.verify({ txRef: '123456789012' });
    expect(v).toMatchObject({ status: 'successful', amountMinor: 3500, currency: 'GHS' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://test.theteller.net/v1.1/users/transactions/123456789012/status');
    expect(init.headers['Merchant-Id']).toBe('TTM-00000001');
  });
  it('ignores the transaction id sent by the browser', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { code: '000', status: 'approved', transaction_id: '123456789012', amount: 35 }));
    await ps.payswitch.verify({ txRef: '123456789012', providerTransactionId: '999999999999' });
    expect(fetchMock.mock.calls[0][0]).toContain('/123456789012/status');
  });
  it('returns null when theTeller has no such transaction', async () => {
    fetchMock.mockResolvedValue(jsonResponse(404, { code: '105', reason: 'not found' }));
    expect(await ps.payswitch.verify({ txRef: '123456789012' })).toBeNull();
  });
  it('throws (so nothing is recorded) when theTeller is down', async () => {
    fetchMock.mockResolvedValue(jsonResponse(503, {}));
    await expect(ps.payswitch.verify({ txRef: '123456789012' })).rejects.toMatchObject({ status: 502 });
    fetchMock.mockRejectedValue(new Error('timeout'));
    await expect(ps.payswitch.verify({ txRef: '123456789012' })).rejects.toMatchObject({ status: 502 });
  });
  it('never calls theTeller for a malformed reference', async () => {
    expect(await ps.payswitch.verify({ txRef: 'PGT-ABC' })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('accepts no webhooks', () => {
    expect(() => ps.payswitch.authenticateWebhook({} as never)).toThrow();
  });
});

describe('settings', () => {
  it('requires every PaySwitch setting when it is the active provider', () => {
    const saved = process.env.PAYSWITCH_API_KEY;
    delete process.env.PAYSWITCH_API_KEY;
    envMod.resetEnvCache();
    expect(() => envMod.env()).toThrow(/PAYSWITCH_API_KEY/);
    process.env.PAYSWITCH_API_KEY = saved;
    envMod.resetEnvCache();
    expect(envMod.env().PAYMENT_PROVIDER).toBe('payswitch');
  });
});

describe('background check', () => {
  const now = new Date('2026-11-20T12:00:00Z');
  const waiting = (ref: string, hoursAgo: number) => ({
    tx_ref: ref, amount_minor: 3500, currency: 'GHS', created_at: new Date(now.getTime() - hoursAgo * 3_600_000).toISOString(),
  });

  it('applies verified results, leaves waiting ones, and cancels long-abandoned ones', async () => {
    const { reconcileWaitingPayments } = await import('../src/services/reconcile.js');
    tableRows.payments = {
      data: [waiting('000000000001', 1), waiting('000000000002', 1), waiting('000000000003', 2), waiting('000000000004', 72)],
      error: null,
    };
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('000000000001')) return jsonResponse(200, { code: '000', status: 'approved', transaction_id: '000000000001', amount: 35 });
      if (url.includes('000000000002')) return jsonResponse(200, { code: '111', status: 'pending', transaction_id: '000000000002', amount: 35 });
      return jsonResponse(404, {}); // 3: not paid yet (recent); 4: never paid (72 h old)
    });
    const s = await reconcileWaitingPayments(ps.payswitch, now);
    expect(s).toEqual({ checked: 4, applied: 1, abandoned: 1, errors: 0 });
    expect(rpcCalls.map((c) => [c.args.p_tx_ref, c.args.p_status])).toEqual([
      ['000000000001', 'successful'],
      ['000000000004', 'cancelled'],
    ]);
    expect(rpcCalls[0].args.p_amount_minor).toBe(3500);
  });

  it('records nothing when theTeller cannot be reached', async () => {
    const { reconcileWaitingPayments } = await import('../src/services/reconcile.js');
    tableRows.payments = { data: [waiting('000000000005', 72)], error: null };
    fetchMock.mockRejectedValue(new Error('network down'));
    const s = await reconcileWaitingPayments(ps.payswitch, now);
    expect(s.errors).toBe(1);
    expect(rpcCalls).toHaveLength(0);
  });
});

describe('return from theTeller', () => {
  let app: Express;
  beforeAll(async () => {
    const { createApp } = await import('../src/app.js');
    app = createApp();
  });

  it('sends the customer to the status page and checks with theTeller, ignoring the status in the URL', async () => {
    tableRows.payments = { data: { tx_ref: '123456789012', status: 'initialized', order: { order_number: 'PGA-1234' } }, error: null };
    fetchMock.mockResolvedValue(jsonResponse(200, { code: '104', status: 'declined', transaction_id: '123456789012', amount: 35 }));
    const res = await request(app).get('/api/payments/return/payswitch?code=000&status=successful&transaction_id=123456789012');
    expect(res.status).toBe(303);
    expect(res.headers.location).toBe('https://shop.example/checkout/status/PGA-1234');
    await vi.waitFor(() => expect(rpcCalls).toHaveLength(1));
    expect(rpcCalls[0].args.p_status).toBe('failed'); // theTeller's answer wins over the URL's "successful"
  });

  it('accepts the form-post variant', async () => {
    tableRows.payments = { data: { tx_ref: '123456789012', status: 'successful', order: { order_number: 'PGA-1234' } }, error: null };
    const res = await request(app).post('/api/payments/return/payswitch').type('form').send({ transaction_id: '123456789012' });
    expect(res.status).toBe(303);
    expect(res.headers.location).toBe('https://shop.example/checkout/status/PGA-1234');
    expect(fetchMock).not.toHaveBeenCalled(); // already settled: nothing to check
  });

  it('sends unknown or malformed references to the orders page without touching anything', async () => {
    for (const q of ['', '?transaction_id=abc', '?transaction_id=123456789012']) {
      const res = await request(app).get(`/api/payments/return/payswitch${q}`);
      expect(res.status).toBe(303);
      expect(res.headers.location).toBe('https://shop.example/account/orders');
    }
    expect(rpcCalls).toHaveLength(0);
  });
});
