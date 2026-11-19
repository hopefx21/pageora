# Paystack payments

Pageora takes payments through Paystack's hosted checkout. The customer pays on Paystack's page
(Mobile Money or card); Pageora never sees card details. A book is unlocked only after the server
asks Paystack directly (`GET /transaction/verify/:reference`) and the amount, currency and reference match.

## How a purchase works
1. **Buy Now → Checkout.** The server creates the order with server-side prices (GHS, stored in pesewas).
2. **Pay.** `POST /api/payments/initialize` creates a payment row with a unique reference (`PGT-…`) and calls
   Paystack `POST /transaction/initialize` (amount in pesewas, `currency: GHS`, `channels: card, mobile_money`,
   `callback_url` = the payment status page). The customer is sent to Paystack's `authorization_url`.
3. **Return.** Paystack sends the customer to `/checkout/status/<order>`. That page asks
   `POST /api/payments/verify`, which re-fetches the transaction from Paystack. The redirect itself unlocks nothing.
4. **Webhook.** Paystack calls `POST /api/payments/webhook/paystack`. The signature is checked on the raw body,
   then the transaction is re-fetched from Paystack anyway.
5. **Recording.** `apply_payment_result` (Postgres) is atomic and idempotent: each Paystack transaction + status is
   applied once (`payment_events.event_key` is unique). On success it marks the order paid and adds the books
   to the customer's library (`entitlements`). Amount below the order total or a different currency → `mismatch`,
   nothing unlocked. A second payment for an already-paid order is flagged for refund review.

Paystack states: `success` → paid, `failed`/`reversed` → failed, `abandoned` → cancelled (a later success still
applies), anything else → pending (the status page keeps checking for about 2 minutes).

## Settings (Render → service `pageora` → Environment). Never in Vercel.
| Variable | Value |
| --- | --- |
| `PAYMENT_PROVIDER` | `paystack` (`disabled` switches purchases off again) |
| `PAYSTACK_SECRET_KEY` | `sk_test_…` now; `sk_live_…` at launch |
| `PAYSTACK_TEST_BUYERS` | required with a test key in production: emails allowed to make test purchases |
| `PAYSTACK_WEBHOOK_SECRET` | optional `whsec_…` signing secret (Developers → API configuration) |
| `PAYSTACK_ALLOW_LIVE` | `true` only when switching to a live key |

The frontend needs no Paystack key (hosted checkout). Nothing is added to Vercel.

**Paystack dashboard → Settings → API Keys & Webhooks:** Test Webhook URL =
`https://pageora-0tba.onrender.com/api/payments/webhook/paystack`. No callback URL is needed there: each payment
returns to the first `FRONTEND_URL` (`https://pageora-rose.vercel.app`) at `/checkout/status/<order>`.

## Test mode
- Orders paid with `sk_test_` keys are labelled `is_test` and excluded from real revenue and royalties.
- With a test key on the production server, only `PAYSTACK_TEST_BUYERS` can start a payment, so the public
  cannot unlock paid books with Paystack test cards.
- Use Paystack's published test cards and test Mobile Money numbers (paystack.com/docs/payments/test-payments).

## Going live
1. Complete Paystack business verification (registered business documents) so live mode is enabled.
2. Run a full test purchase, a failed payment and a webhook replay in test mode.
3. On Render: `PAYSTACK_SECRET_KEY=sk_live_…`, `PAYSTACK_ALLOW_LIVE=true`, remove `PAYSTACK_TEST_BUYERS`.
4. Set the **Live** Webhook URL in the Paystack dashboard to the same address.
5. Make one small real purchase and refund it from the Paystack dashboard, then mark the order refunded in Pageora admin.
