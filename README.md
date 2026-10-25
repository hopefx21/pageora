# Pageora

A Ghana-first digital bookstore: free stories and paid ebooks in Ghana cedis, with secure private downloads,
author submissions and an admin publishing workflow.

*Every page opens a new world.*

## Structure

| Folder | What |
|---|---|
| `frontend/` | React + Vite + TypeScript + Tailwind website (deploys to Vercel) |
| `backend/` | Express + TypeScript API (deploys to Render via `render.yaml`) |
| `supabase/migrations/` | Database schema, security rules and functions, in order |
| `docs/` | `PLAN.md` (design), `DEPLOYMENT.md` (how to deploy) |

## Run locally

1. Copy `backend/.env.example` to `backend/.env` and fill in the Pageora Supabase secret key.
2. Copy `frontend/.env.example` to `frontend/.env.local` and fill in the publishable key.
3. Install and start each part:

```bash
npm --prefix backend install
```

```bash
npm --prefix frontend install
```

```bash
npm --prefix backend run dev
```

```bash
npm --prefix frontend run dev
```

The site runs at http://localhost:5173 and the API at http://localhost:4000.
Locally, `PAYMENT_PROVIDER=mock` gives a simulated checkout: **no real money moves**, and such orders are labelled as tests.

## Checks

```bash
npm --prefix backend test
```

```bash
npm --prefix frontend run build
```

## Safety rules built in

- Prices come from the database, never the browser. Paid ebooks download only with a verified purchase.
- Free books are added to a reader's library without payment; they cannot be put through checkout.
- Mock payments are refused in production and labelled as tests everywhere else; revenue counts real payments only.
- Covers and previews are public only while a book is published; ebooks and manuscripts are always private.
- Secrets live only in `backend/.env` (never committed) and the Render dashboard.
