# Pageora MVP — Design & Implementation Plan

Status: working plan, 24 October 2026. Source requirements: the Pageora documentation pack (PRD, TRD, App Flow & Design Brief, Publishing, Security, QA/Roadmap).

## 1. Product understanding

Pageora is a Ghana-first digital bookstore. It sells its own ebooks and selected partner-author ebooks under written agreements. Prices are in Ghana cedis (GH₵).

The MVP has one critical journey: **find a book → pay → verified payment → download from My Library.** Everything else supports that journey or the people who run the store.

Three kinds of user:

| User | What they do |
|---|---|
| Reader | Browses, previews, buys, downloads later from their library |
| Administrator | Manages books, files, prices, categories, authors, orders, submissions, agreements, royalties |
| Independent author | Submits a manuscript through a form; publishing is manual and agreement-based |

Out of scope for MVP (per PRD): native apps, subscriptions, audiobooks, open self-publishing, advanced recommendations, complex DRM, multiple payment providers.

### Requirement conflicts resolved
- **Guest checkout:** PRD says "consider only if simple". Decision: **accounts required** to buy. A library tied to an account is simpler and more secure for re-downloads.
- **Previews:** treated as approved sample content, stored in a public bucket. Full ebooks live in a private bucket.
- **"Publish" rules:** the database refuses `published` unless the book has a cover, a private file, a price and `rights_cleared = true`.
- **Demonstration content:** seeded books are flagged `is_demo = true` and show a visible "Demonstration title" label. They must be unpublished before commercial launch.

## 2. Architecture

```
Browser (React, Vercel)
   │  sign-in only ──────────────► Supabase Auth
   │  everything else (Bearer JWT)
   ▼
Express API (Render) ──service key──► Supabase Postgres + Storage
   ▲
   └── payment webhook ◄── Flutterwave
```

- The browser never talks to the database directly for data, never sees the service key, never sees private file paths.
- The API checks each user's token with Supabase, then loads their role from `profiles`. Admin routes refuse non-admins.
- Row Level Security is enabled on **every** table as a second line of defence. Anonymous users can only read published books.
- Money-critical work (create order, mark paid, grant library access, accrue royalties) runs inside **Postgres functions** so each step is atomic: it either fully happens or doesn't happen at all.

## 3. Database schema (summary)

| Table | Purpose |
|---|---|
| profiles | One row per user; `role` = customer/admin. Users cannot change their own role. |
| categories | Book categories |
| authors | Author profiles (house and partner authors) |
| books | Listings. Price in pesewas (`price_minor`, integer). Status: draft / published / unpublished / archived |
| book_authors | Which authors wrote which book |
| orders, order_items | Orders with title/price snapshots taken at checkout |
| payments | One payment attempt per checkout, unique `tx_ref` |
| payment_events | Every processed provider event, unique key → repeated webhooks are ignored |
| entitlements | "User X owns book Y". Download access is checked against this table only |
| author_agreements | Rights scope, territory, term, revenue share, status, signed date, agreement file |
| author_royalties | One row per order item (unique) → no duplicate royalties |
| author_submissions | Author intake form submissions with a reference number |
| support_requests | Contact/help form messages |
| newsletter_subscribers | Email opt-ins |
| audit_log | Sensitive admin actions and payment state changes |

Storage buckets: `covers` (public), `previews` (public), `ebooks` (**private**, signed links valid 5 minutes).

## 4. Screens and navigation

**Header:** logo · Browse · Categories · About · Submit a Book · Help · search · cart · account/library. Mobile: compact header with search and a slide-down menu.

| Area | Screens |
|---|---|
| Storefront | Home, Browse (search/filter/sort), Categories, Book detail, About, Submit a Book, Help (FAQ), Contact, Privacy, Terms, Refunds, Copyright & takedown, 404 |
| Account | Sign in, Create account, Forgot password, Reset password |
| Customer | Cart, Checkout, Payment status (pending/success/failed/cancelled), My Library, Order history, Account |
| Admin | Dashboard, Books list, Book editor (details, files, publish), Categories, Authors, Orders + order detail, Submissions, Agreements & royalties, Support inbox |

Every data screen has loading, empty and error states. Payment status page polls the server and never trusts the redirect.

## 5. Payment provider recommendation

| | Flutterwave | Hubtel | ExpressPay |
|---|---|---|---|
| Ghana MoMo + cards | Yes (GHS) | Yes, strongest local MoMo coverage | Yes |
| Self-serve test mode | Yes, test keys from dashboard | Not clearly documented publicly | Sandbox exists (via SDK docs) |
| Webhook authenticity | `verif-hash` secret header + verify API | Callback + mandatory status check API; no signing documented | Post-URL + query API; official docs not publicly found |
| Public docs quality | Good | Good for checkout flow | Limited |

**Recommendation: Flutterwave (Standard hosted checkout)** for the MVP, because it can be built and tested end to end today with test keys, has documented webhook verification and a verify-transaction API, and supports MoMo and cards in GHS.

Must be confirmed by you directly with the provider (I could not verify from public sources): Ghana merchant onboarding for your business type, current fees, settlement time to a Ghana bank/MoMo wallet, refund process. Hubtel is a strong alternative if its fees or MoMo approval rates are better for you; the code isolates the provider behind one interface so switching later is contained.

Payment safety rules implemented:
1. Server creates the order from database prices; the browser only sends book IDs.
2. Webhook must carry the correct secret hash, then the server **re-fetches the transaction from Flutterwave** and checks status, amount, currency and reference against the stored order.
3. Processing is idempotent (unique event keys, unique entitlements, unique royalty rows).
4. A local "mock" provider exists for development tests only. The server refuses to start with it when `NODE_ENV=production`.

## 6. Implementation checklist (dependency order)

- [ ] **A** Monorepo, Vite + React + TS + Tailwind frontend, design system, routing, storefront pages
- [ ] **B** Migrations, RLS, Supabase Auth, profiles/roles, Express API, live catalogue, demo seed
- [ ] **C** Admin dashboard, book editor, uploads to storage, authors, categories, submissions, agreements
- [ ] **D** Orders, Flutterwave + mock provider, verified webhook, entitlements, signed downloads
- [ ] **E** Library, order history, email notifications (optional Resend), policies, SEO
- [ ] **F** Automated tests, end-to-end purchase test, production builds, security review, deploy docs

## 7. Testing and deployment

- **Unit tests (Vitest):** webhook signature check, input validation, price formatting, provider verification logic.
- **End-to-end API script:** creates two test customers, buys with the mock provider, replays the webhook, confirms one entitlement, confirms customer B is refused, confirms unpublished books are hidden, confirms non-admins get 403.
- **Builds:** `npm run build` for both apps; TypeScript type checks.
- **Supabase advisors:** security and performance checks after migrations.
- **Deploy:** Supabase (already created) → Render web service for the API → Vercel for the frontend. Step-by-step in `docs/DEPLOYMENT.md`.

## 8. Decisions and credentials needed from you

1. **Supabase secret (service-role) key** → paste into `backend/.env` yourself (never into chat or git).
2. **Flutterwave account** → test secret key and webhook secret hash for testing; live keys only after merchant approval.
3. **First admin account** → sign up on the site, then promote it with the SQL in the README.
4. **Support email/phone**, and whether to use Resend for receipt emails.
5. **Legal review** of terms, privacy, refund and author agreement by a Ghana-qualified lawyer before taking real money.
6. **First real, finished ebook** — the demo titles are placeholders and must not be sold.
