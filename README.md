# MINTA — Personal Finance App

`make your money make sense.`

MINTA is a mobile-first React + Vite personal finance app. It uses IndexedDB for local/offline data and Supabase Auth + Postgres for Google-account workspaces.

## Requirements

- Node.js 20+
- npm
- Supabase project for Google sign-in and cloud sync

## Run locally

```bash
npm install
npm run dev
```

Create `.env.local` in the project root:

```dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
```

Only use a publishable/anon key in browser code. Never use `service_role`, `sb_secret_`, database passwords, or access tokens in `VITE_` variables. Keep `.env.local` out of Git and shared ZIP files.

## Guest and Google workspace model

- Guest data is local-only in IndexedDB.
- Each Google user has an isolated cloud workspace and account-specific IndexedDB cache.
- Guest → Google imports financial records only if that Google account has no MINTA records.
- If that account already has data, MINTA loads it without merging Guest records.
- Guest data is never automatically deleted.
- Signing out opens a new empty Guest workspace; signing into the same Google account restores its account workspace.
- Wallets, transactions, budgets, and goals sync between IndexedDB and Supabase. Recurring schedules and QRIS remain local-only in this version.

## Supabase setup

The current Supabase project was confirmed to have Auth tables but no MINTA tables. Open Supabase Dashboard → SQL Editor and run **`supabase-schema.sql` once**. It creates the four MINTA tables, RLS policies, authenticated-role grants, and the atomic `minta_import_guest_data` RPC.

See `MINTA-AUTH-OFFLINE-SETUP.md` for OAuth redirect configuration and the safe test sequence. Do not run `supabase-minta-auth-migration.sql` for a fresh/empty project; that is an incremental migration file for an existing schema.

## Build and deploy

```bash
npm run build
npm run preview
```

Deploy the project to Vercel and configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the appropriate Vercel environment scopes. Redeploy after changing environment variables.

## Important limitations

- First-time Google login and first cloud hydration require internet.
- Recurring schedules and QRIS are device-local and do not sync across devices.
- Conflict resolution uses `updated_at` timestamps; device clock differences and simultaneous offline edits should be tested before relying on it for important records.
- Use dummy data for the first migration and multi-account tests. Back up existing browser data before testing.
