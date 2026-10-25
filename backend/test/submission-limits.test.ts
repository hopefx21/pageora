import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';

// Uses the real default limits (3 submissions per hour per address). The submissions are
// invalid on purpose, so nothing reaches the database; the limiter still counts every attempt.
let app: Express;

beforeAll(async () => {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'x'.repeat(40),
    PAYMENT_PROVIDER: 'flutterwave',
    FLUTTERWAVE_SECRET_KEY: 'FLWSECK_TEST-unit',
    FLUTTERWAVE_WEBHOOK_HASH: 'unit-test-webhook-hash-123',
  });
  delete process.env.SUBMISSIONS_PER_HOUR;
  delete process.env.SUBMISSIONS_PER_DAY;
  const { createApp } = await import('../src/app.js');
  app = createApp() as Express;
});

describe('submission rate limit', () => {
  it('allows 3 attempts per hour from one address, then refuses', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      const res = await request(app).post('/api/submissions').field('full_name', 'X');
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 3)).toEqual([400, 400, 400]);
    expect(statuses[3]).toBe(429);
  });
});
