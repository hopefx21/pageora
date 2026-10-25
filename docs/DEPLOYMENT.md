# Deploying Pageora

Pageora has three parts. Each is deployed separately and talks to the others over HTTPS.

| Part | Where | What it holds |
|---|---|---|
| Frontend (React) | **Vercel**, root directory `frontend/` | The website. Only public settings. |
| Backend (Express API) | **Render**, root directory `backend/` (`render.yaml`) | All business rules and the Supabase secret key. |
| Database, sign-in, files | **Supabase** project **Pageora** (`cqiaofoiphsntzbtukmx`) | Data, accounts, private ebooks and manuscripts. |

Nothing here touches CediFlow. Never reuse CediFlow's repository, keys or Supabase project.

## Launch mode: free stories now, paid books later

Set `PAYMENT_PROVIDER=disabled` on Render (`none` means the same; if the variable is missing, payments are also off). Then:

- free books can be added to a reader's library and downloaded;
- paid books are listed with their price and "Purchases open soon"; no order or payment can be created;
- the mock (test) payment pages do not exist; the server refuses to start with `PAYMENT_PROVIDER=mock` in production.

Switch to `flutterwave` only after the merchant account is approved and a full test-mode purchase,
webhook and refund have been verified (see QA release gates).

## Before the first deploy (owner actions)

1. **Create a dedicated GitHub repository** (e.g. `pageora`, private) under your account. Do not reuse the CediFlow repository.
2. **Decide which Pageora books are public at launch.** Demonstration books must be unpublished first (see "Launch blockers").
3. **Supabase → Authentication → URL Configuration**: set *Site URL* to the Vercel address and add it to *Redirect URLs*
   (needed for sign-up confirmation and password-reset links).
4. **Supabase → Authentication → SMTP** (recommended): the built-in email sender is for testing and sends very few emails per hour.

## Push the code

```bash
git remote add origin https://github.com/YOUR-ACCOUNT/pageora.git
```

```bash
git push -u origin main
```

## Backend on Render

1. Render → New → Blueprint → choose the Pageora repository. Render reads `render.yaml`.
2. Fill the values marked *sync: false*:

| Variable | Value | Secret? |
|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API Keys → **secret** key of the **Pageora** project | **Yes** |
| `FRONTEND_URL` | The Vercel site address, e.g. `https://pageora.vercel.app` | No |
| `API_PUBLIC_URL` | The Render service address, e.g. `https://pageora-api.onrender.com` | No |
| `SUPPORT_EMAIL` | Support mailbox, once it exists | No |
| `RESEND_API_KEY`, `EMAIL_FROM` | Only if transactional email is set up | Key: **yes** |

Already set by `render.yaml`: `NODE_VERSION=22.12.0`, `NODE_ENV=production`, `PAYMENT_PROVIDER=disabled`,
`ALLOW_DEMO_PURCHASES=false`, `TRUST_PROXY=1`, `DOWNLOAD_URL_TTL_SECONDS=300`, `SUPABASE_URL`.

Not used in launch mode: `MOCK_WEBHOOK_SECRET`, `FLUTTERWAVE_SECRET_KEY`, `FLUTTERWAVE_WEBHOOK_HASH`.

Rate limiting per visitor: leave `CLIENT_IP_SOURCE` unset (`proxy`) at first. On Render, switch it to `cloudflare`
only after checking that each visitor gets their own limit and that a visitor-sent `CF-Connecting-IP` is ignored;
remove it again to roll back (no redeploy of code needed).

3. Health check: `https://<render-address>/api/health` must return `{"status":"ok","database":"ok","payment_provider":"none",...}` (`none` is how the API reports `disabled`).

## Frontend on Vercel

1. Vercel → Add New → Project → import the Pageora repository. **Root Directory: `frontend`**. Framework: Vite.
2. Environment variables (all public — they end up in the browser):

| Variable | Value |
|---|---|
| `VITE_API_URL` | The Render address, e.g. `https://pageora-api.onrender.com` |
| `VITE_SUPABASE_URL` | `https://cqiaofoiphsntzbtukmx.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase → API Keys → **publishable** key (never the secret key) |
| `VITE_SITE_URL` | The Vercel address |
| `VITE_SUPPORT_EMAIL` | Optional, once the mailbox exists |
| `VITE_LEGAL_NAME`, `VITE_LEGAL_ADDRESS` | Optional, once confirmed |
| `VITE_POLICIES_STATUS` | Leave **unset** until a lawyer has reviewed the policies |

3. After the first deploy, put the final Vercel address into Render's `FRONTEND_URL` and redeploy the backend (CORS).

## After deploying: checks

- `GET /api/health` → ok, database ok, payment_provider `none`.
- `GET /api/config` → `payments_enabled: false`, `test_payments: false`.
- Home, Browse, a book page and the policy pages load on phone and desktop.
- Sign up, confirm email, sign in, password reset.
- A free book: "Get it free" → appears in My library → Download works.
- A paid book: shows "Purchases open soon"; `POST /api/orders` returns 503 `PAYMENTS_DISABLED`.
- Admin: `/admin` works for the admin account and refuses a customer.

## Rolling back

- Vercel and Render both keep previous deployments: use "Redeploy"/"Rollback" on the last good one.
- Database migrations are additive; restore from Supabase backups only if data was damaged (Pro plan has daily backups).

## Helper commands (backend)

```bash
npm run assets:sync
```
Shows (and with `-- --apply` fixes) books whose cover/preview are in the wrong public/private place.

```bash
npm run catalogue:plan
```
Lists (and with `-- --apply` adds) the planned launch titles as hidden drafts.
