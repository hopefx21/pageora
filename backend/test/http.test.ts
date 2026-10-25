import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';

// These tests exercise security checks that run BEFORE any database call,
// so they need no Supabase project. Database-backed flows are covered by scripts/e2e.ts.
let app: Express;

beforeAll(async () => {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'x'.repeat(40),
    PAYMENT_PROVIDER: 'flutterwave',
    FLUTTERWAVE_SECRET_KEY: 'FLWSECK_TEST-unit',
    FLUTTERWAVE_WEBHOOK_HASH: 'unit-test-webhook-hash-123',
    FRONTEND_URL: 'http://localhost:5173',
    // The real limits (3/hour, 10/day) are tested in submission-limits.test.ts.
    SUBMISSIONS_PER_HOUR: '1000',
    SUBMISSIONS_PER_DAY: '1000',
  });
  const { createApp } = await import('../src/app.js');
  app = createApp() as Express;
});

describe('authentication is required', () => {
  it.each([
    ['get', '/api/me'],
    ['get', '/api/me/library'],
    ['get', '/api/me/orders'],
    ['post', '/api/orders'],
    ['post', '/api/payments/initialize'],
    ['post', '/api/payments/verify'],
    ['post', '/api/downloads/00000000-0000-0000-0000-000000000000'],
    ['get', '/api/admin/stats'],
    ['get', '/api/admin/books'],
    ['post', '/api/admin/books'],
    ['post', '/api/admin/orders/00000000-0000-0000-0000-000000000000/refund'],
    ['get', '/api/admin/submissions'],
    ['get', '/api/admin/submissions/00000000-0000-0000-0000-000000000000'],
    ['post', '/api/admin/submissions/00000000-0000-0000-0000-000000000000/file-link'],
    ['patch', '/api/admin/submissions/00000000-0000-0000-0000-000000000000'],
    ['post', '/api/admin/submissions/00000000-0000-0000-0000-000000000000/convert'],
    ['get', '/api/admin/books/00000000-0000-0000-0000-000000000000/preview'],
    ['post', '/api/admin/books/00000000-0000-0000-0000-000000000000/files/ebook'],
  ])('%s %s returns 401 without a token', async (method, path) => {
    const res = await (request(app) as any)[method](path).send({});
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects malformed bearer tokens', async () => {
    const res = await request(app).get('/api/admin/stats').set('Authorization', 'Bearer short');
    expect(res.status).toBe(401);
  });
});

describe('payment webhooks', () => {
  it('rejects a Flutterwave webhook without the secret hash', async () => {
    const res = await request(app)
      .post('/api/payments/webhook/flutterwave')
      .send({ event: 'charge.completed', data: { id: 1, tx_ref: 'PGT-X', status: 'successful', amount: 29, currency: 'GHS' } });
    expect(res.status).toBe(401);
  });
  it('rejects a Flutterwave webhook with the wrong hash', async () => {
    const res = await request(app)
      .post('/api/payments/webhook/flutterwave')
      .set('verif-hash', 'wrong-hash-value-000000000')
      .send({ data: { id: 1, tx_ref: 'PGT-X' } });
    expect(res.status).toBe(401);
  });
  it('does not expose mock payment routes when a real provider is configured', async () => {
    const res = await request(app).post('/api/payments/webhook/mock').send({});
    expect(res.status).toBe(404);
    const page = await request(app).get('/api/payments/mock/checkout/PGT-ABC');
    expect(page.status).toBe(404);
  });
});

describe('input validation', () => {
  it('rejects an author submission without rights confirmation', async () => {
    const res = await request(app).post('/api/submissions').send({
      full_name: 'Test Author',
      email: 'author@example.com',
      working_title: 'A Book',
      synopsis: 'x'.repeat(60),
      confirms_rights: false,
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.fields.some((f: { path: string }) => f.path === 'confirms_rights')).toBe(true);
  });
  it('rejects invalid JSON cleanly', async () => {
    const res = await request(app).post('/api/support').set('Content-Type', 'application/json').send('{bad json');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });
  it('returns JSON 404 for unknown routes', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
  });
});

describe('security headers and CORS', () => {
  it('sets helmet headers and hides the framework', async () => {
    const res = await request(app).get('/');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBeDefined();
  });
  it('only allows the configured frontend origin', async () => {
    const ok = await request(app).get('/').set('Origin', 'http://localhost:5173');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    const bad = await request(app).get('/').set('Origin', 'https://evil.example');
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
  });
});

// A small but complete, harmless PDF (over the 1 KB minimum).
const GOOD_PDF = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n% ' + 'manuscript text '.repeat(80) + '\ntrailer << /Root 1 0 R >>\n%%EOF\n', 'latin1');

describe('author submission upload', () => {
  const valid = {
    full_name: 'Test Author',
    email: 'author@example.com',
    working_title: 'A Test Book',
    synopsis: 'x'.repeat(120),
    intended_audience: 'Young professionals in Ghana',
    author_bio: 'A writer based in Accra who has written for many years.',
    confirms_rights: 'true',
    privacy_consent: 'true',
  };
  const form = (fields: Record<string, string>) => {
    const r = request(app).post('/api/submissions');
    for (const [k, v] of Object.entries(fields)) r.field(k, v);
    return r;
  };

  it('requires rights and privacy confirmation', async () => {
    const { confirms_rights: _a, privacy_consent: _b, ...rest } = valid;
    const res = await form(rest).attach('manuscript', Buffer.from('%PDF-1.4 test'), 'book.pdf');
    expect(res.status).toBe(400);
    const paths = res.body.error.fields.map((f: { path: string }) => f.path);
    expect(paths).toEqual(expect.arrayContaining(['confirms_rights', 'privacy_consent']));
  });
  it('requires a manuscript', async () => {
    const res = await form(valid);
    expect(res.status).toBe(400);
    expect(res.body.error.details.field).toBe('manuscript');
  });
  it('rejects a file that only pretends to be a PDF', async () => {
    const res = await form(valid).attach('manuscript', Buffer.from('<html><script>alert(1)</script></html>'), 'book.pdf');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_FILE_TYPE');
  });
  it('rejects a cover that is not an image', async () => {
    const res = await form(valid)
      .attach('manuscript', GOOD_PDF, 'book.pdf')
      .attach('cover', Buffer.from('%PDF-1.4 not an image'), 'cover.jpg');
    expect(res.status).toBe(400);
    expect(res.body.error.details.field).toBe('cover');
  });
  it('rejects an almost empty manuscript', async () => {
    const res = await form(valid).attach('manuscript', Buffer.from('%PDF-1.4\n%%EOF'), 'book.pdf');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('FILE_TOO_SMALL');
  });
  it('rejects a PDF containing JavaScript before storing anything', async () => {
    const bad = Buffer.from(GOOD_PDF.toString('latin1').replace('/Type /Catalog', '/Type /Catalog /OpenAction << /S /JavaScript /JS (app.alert(1)) >>'), 'latin1');
    const res = await form(valid).attach('manuscript', bad, 'book.pdf');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('UNSAFE_FILE');
    expect(res.body.error.details.field).toBe('manuscript');
  });
});
