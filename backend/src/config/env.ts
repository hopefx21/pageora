import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0', ''])
  .optional()
  .transform((v) => v === 'true' || v === '1');

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    // Comma-separated list of allowed browser origins. The first one is used for redirects.
    FRONTEND_URL: z.string().min(1).default('http://localhost:5173'),
    // Public URL of this API (used for the development mock checkout page).
    API_PUBLIC_URL: z.string().url().default('http://localhost:4000'),
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    // Which address the rate limiters count per visitor.
    //   proxy      = Express's req.ip, using TRUST_PROXY (default; right for local development).
    //   cloudflare = the CF-Connecting-IP header. Only for a public Render web service, where Cloudflare
    //                sets it on every request and overwrites any copy the visitor sends.
    CLIENT_IP_SOURCE: z.enum(['proxy', 'cloudflare']).default('proxy'),

    SUPABASE_URL: z.string().url(),
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),

    // 'disabled' (or 'none') = purchases switched off (free books still work). This is also what you get
    // when the variable is not set, so a missing setting can never switch payments on.
    // 'mock' = development test payments only (refused in production).
    // 'payswitch' = PaySwitch theTeller hosted checkout. 'flutterwave' = Flutterwave hosted checkout.
    // 'paystack' = Paystack hosted checkout (test or live, decided by the secret key).
    PAYMENT_PROVIDER: z
      .preprocess(
        (v) => (typeof v === 'string' && v.trim().toLowerCase() === 'disabled' ? 'none' : v),
        z.enum(['flutterwave', 'mock', 'payswitch', 'paystack', 'none']),
      )
      .default('none'),
    // PaySwitch theTeller (merchant dashboard -> My Account). Server-side only; never sent to the browser.
    PAYSWITCH_MERCHANT_ID: z.string().optional(),
    PAYSWITCH_API_USER: z.string().optional(),
    PAYSWITCH_API_KEY: z.string().optional(),
    // Test: https://checkout-test.theteller.net and https://test.theteller.net
    // Live: https://checkout.theteller.net and https://prod.theteller.net
    PAYSWITCH_CHECKOUT_BASE: z.string().url().optional(),
    PAYSWITCH_API_BASE: z.string().url().optional(),
    FLUTTERWAVE_SECRET_KEY: z.string().optional(),
    FLUTTERWAVE_WEBHOOK_HASH: z.string().optional(),
    FLUTTERWAVE_API_BASE: z.string().url().default('https://api.flutterwave.com/v3'),
    MOCK_WEBHOOK_SECRET: z.string().optional(),
    // Paystack (dashboard -> Settings -> API Keys & Webhooks). Server-side only; never sent to the browser.
    // sk_test_... = test mode (no real money). sk_live_... also needs PAYSTACK_ALLOW_LIVE=true.
    PAYSTACK_SECRET_KEY: z.string().optional(),
    // Optional webhook signing secret (whsec_...). When set, webhooks must carry a valid Paystack-Signature;
    // otherwise the x-paystack-signature header (signed with the secret key) is checked.
    PAYSTACK_WEBHOOK_SECRET: z.string().optional(),
    PAYSTACK_API_BASE: z.string().url().default('https://api.paystack.co'),
    PAYSTACK_ALLOW_LIVE: bool,
    // Test keys on the production server: only these signed-in emails may start a payment (comma-separated),
    // so the public cannot unlock paid books with Paystack test cards.
    PAYSTACK_TEST_BUYERS: z.string().optional(),

    // Demonstration books can be bought only when this is true (never enable with live payments).
    ALLOW_DEMO_PURCHASES: bool,
    DOWNLOAD_URL_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),

    RESEND_API_KEY: z.string().optional(),
    EMAIL_FROM: z.string().optional(),
    SUPPORT_EMAIL: z.string().email().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.PAYMENT_PROVIDER === 'mock' && env.NODE_ENV === 'production') {
      ctx.addIssue({
        code: 'custom',
        path: ['PAYMENT_PROVIDER'],
        message: 'The mock payment provider is for development only and cannot run in production.',
      });
    }
    if (env.PAYMENT_PROVIDER === 'mock' && !env.MOCK_WEBHOOK_SECRET) {
      ctx.addIssue({ code: 'custom', path: ['MOCK_WEBHOOK_SECRET'], message: 'Required when PAYMENT_PROVIDER=mock.' });
    }
    if (env.PAYMENT_PROVIDER === 'payswitch') {
      for (const key of ['PAYSWITCH_MERCHANT_ID', 'PAYSWITCH_API_USER', 'PAYSWITCH_API_KEY', 'PAYSWITCH_CHECKOUT_BASE', 'PAYSWITCH_API_BASE'] as const) {
        if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'Required when PAYMENT_PROVIDER=payswitch.' });
      }
      // theTeller sends customers back to this API, so it must be the real public address in production.
      if (env.NODE_ENV === 'production' && !env.API_PUBLIC_URL.startsWith('https://')) {
        ctx.addIssue({ code: 'custom', path: ['API_PUBLIC_URL'], message: 'Must be the public https address of this API when PAYMENT_PROVIDER=payswitch.' });
      }
    }
    if (env.PAYMENT_PROVIDER === 'paystack') {
      const key = env.PAYSTACK_SECRET_KEY ?? '';
      if (!/^sk_(test|live)_[A-Za-z0-9]{10,}$/.test(key)) {
        ctx.addIssue({ code: 'custom', path: ['PAYSTACK_SECRET_KEY'], message: 'Required when PAYMENT_PROVIDER=paystack (sk_test_... or sk_live_...).' });
      } else if (key.startsWith('sk_live_') && !env.PAYSTACK_ALLOW_LIVE) {
        ctx.addIssue({ code: 'custom', path: ['PAYSTACK_ALLOW_LIVE'], message: 'A live Paystack key also needs PAYSTACK_ALLOW_LIVE=true.' });
      } else if (key.startsWith('sk_test_') && env.NODE_ENV === 'production' && !env.PAYSTACK_TEST_BUYERS) {
        ctx.addIssue({ code: 'custom', path: ['PAYSTACK_TEST_BUYERS'], message: 'Required in production with a Paystack test key: the emails allowed to make test purchases.' });
      }
      if (env.PAYSTACK_WEBHOOK_SECRET && !env.PAYSTACK_WEBHOOK_SECRET.startsWith('whsec_')) {
        ctx.addIssue({ code: 'custom', path: ['PAYSTACK_WEBHOOK_SECRET'], message: 'Must be the whsec_... signing secret from the Paystack dashboard.' });
      }
    }
    if (env.PAYMENT_PROVIDER === 'flutterwave') {
      if (!env.FLUTTERWAVE_SECRET_KEY) {
        ctx.addIssue({ code: 'custom', path: ['FLUTTERWAVE_SECRET_KEY'], message: 'Required when PAYMENT_PROVIDER=flutterwave.' });
      }
      if (!env.FLUTTERWAVE_WEBHOOK_HASH || env.FLUTTERWAVE_WEBHOOK_HASH.length < 16) {
        ctx.addIssue({
          code: 'custom',
          path: ['FLUTTERWAVE_WEBHOOK_HASH'],
          message: 'Required (at least 16 random characters) when PAYMENT_PROVIDER=flutterwave.',
        });
      }
    }
  });

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

export function env(): Env {
  if (cached) return cached;
  // A blank line like "SUPPORT_EMAIL=" means "not set", not "set to an empty value".
  const vars = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined && v.trim() !== ''));
  const parsed = schema.safeParse(vars);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  cached = parsed.data;
  return cached;
}

export function frontendOrigins(): string[] {
  return env()
    .FRONTEND_URL.split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean);
}

export function primaryFrontendUrl(): string {
  return frontendOrigins()[0];
}

/** True while Pageora uses Paystack test keys (no real money moves). */
export function paystackTestMode(): boolean {
  return (env().PAYSTACK_SECRET_KEY ?? '').startsWith('sk_test_');
}

/** Test helper: clear the cached config so tests can change process.env. */
export function resetEnvCache() {
  cached = null;
}
