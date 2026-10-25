import { beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { Express, Router } from 'express';

/*
 * Every /api/admin route must refuse a signed-in customer, even one whose sign-in token
 * metadata claims to be an admin. The role must come only from the profiles table.
 * Supabase is replaced with a fake so no real account or database is needed, and the test
 * records whether any route touched any table other than "profiles" (it must not).
 */
const state = { role: 'customer' as 'customer' | 'admin', touched: [] as string[] };

vi.mock('../src/lib/supabase.js', () => {
  const chain = (table: string): any => {
    const result = table === 'profiles'
      ? { data: { role: state.role, display_name: 'Test', email: 'customer@example.com' }, error: null }
      : { data: null, error: { message: 'fake db' } };
    if (table !== 'profiles') state.touched.push(table);
    const proxy: any = new Proxy(function () {}, {
      get: (_t, prop) => {
        if (prop === 'then') return (resolve: (v: unknown) => void) => resolve(result);
        return () => proxy;
      },
      apply: () => proxy,
    });
    return proxy;
  };
  const fake = {
    auth: {
      getUser: async (token: string) => ({
        data: { user: { id: '11111111-1111-1111-1111-111111111111', email: 'customer@example.com', user_metadata: { role: 'admin' }, app_metadata: { role: 'admin' } } },
        error: token ? null : { message: 'no token' },
      }),
    },
    from: (table: string) => chain(table),
    rpc: (fn: string) => chain(`rpc:${fn}`),
    storage: { from: (bucket: string) => chain(`storage:${bucket}`) },
  };
  return { db: () => fake, publicFileUrl: () => null };
});

let app: Express;
let routes: { method: string; path: string }[] = [];
const TOKEN = 'Bearer fake-customer-session-token-0123456789';

beforeAll(async () => {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'x'.repeat(40),
    PAYMENT_PROVIDER: 'flutterwave',
    FLUTTERWAVE_SECRET_KEY: 'FLWSECK_TEST-unit',
    FLUTTERWAVE_WEBHOOK_HASH: 'unit-test-webhook-hash-123',
  });
  const { createApp } = await import('../src/app.js');
  app = createApp() as Express;
  const routers: Router[] = [
    (await import('../src/routes/admin/catalogue.js')).adminCatalogueRouter,
    (await import('../src/routes/admin/operations.js')).adminOpsRouter,
    (await import('../src/routes/admin/submissions.js')).adminSubmissionsRouter,
  ];
  for (const r of routers) {
    for (const layer of (r as any).stack) {
      if (!layer.route) continue;
      for (const m of Object.keys(layer.route.methods)) routes.push({ method: m, path: layer.route.path });
    }
  }
});

const fill = (p: string) => p.replace(/:id/g, '00000000-0000-0000-0000-000000000000').replace(/:kind/g, 'ebook');

describe('admin authorization', () => {
  it('finds the admin routes to test', () => {
    // If someone adds a new admin route it is picked up here automatically.
    console.log(`admin routes under test: ${routes.length}`);
    expect(routes.length).toBeGreaterThanOrEqual(35);
  });

  it('refuses a signed-in customer on every admin route, even with "admin" in token metadata', async () => {
    state.role = 'customer';
    state.touched = [];
    const failures: string[] = [];
    for (const r of routes) {
      const res = await (request(app) as any)[r.method](`/api/admin${fill(r.path)}`).set('Authorization', TOKEN).send({});
      if (res.status !== 403) failures.push(`${r.method.toUpperCase()} ${r.path} -> ${res.status}`);
    }
    expect(failures).toEqual([]);
    // No admin route reached any table: refused before doing any work.
    expect(state.touched).toEqual([]);
  });

  it('refuses file uploads from a customer before reading the file', async () => {
    state.role = 'customer';
    const res = await request(app)
      .post('/api/admin/books/00000000-0000-0000-0000-000000000000/files/ebook')
      .set('Authorization', TOKEN)
      .attach('file', Buffer.from('%PDF-1.4 test'), 'book.pdf');
    expect(res.status).toBe(403);
  });

  it('control: the same request as an admin gets past the role check', async () => {
    state.role = 'admin';
    const res = await request(app).get('/api/admin/stats').set('Authorization', TOKEN);
    expect([401, 403]).not.toContain(res.status);
    state.role = 'customer';
  });
});
