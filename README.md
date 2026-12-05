# MINTA — Personal Finance App

`make your money make sense.`

MINTA is a mobile-first React + Vite personal finance app. This revision keeps the existing app structure and adds a local MINTA Intelligence experience, Smart Money Allocation, What If Simulation, simpler navigation, and broader dark-mode contrast fixes.

## Requirements

- Node.js 20+
- npm
- Optional: a Supabase project (cloud authentication and sync are not active yet)

## Run locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite.

## What's included in this revision

- **MINTA Intelligence (local):** common finance questions are answered using local calculations and the user's locally stored balance, income, expenses, and category totals. It does not call Gemini, OpenAI, or another model API.
- **Smart Money Allocation:** enter newly received money, choose how many days it must last, and select Balanced, Needs First, or Saving Focus. The suggested categories and daily average are calculated locally.
- **Apply allocation:** applies the recommended food, transport, education, and entertainment amounts as monthly category budget limits. Savings and emergency-fund amounts remain recommendations; they are not treated as expenses or transfers.
- **What If Simulation:** adjust a savings target and see the remaining amount and indicative daily allowance. Simulation does not change the actual balance, transactions, or budgets.
- **Simplified navigation:** the five main destinations remain Home, Activity, Insights, Goals, and AI. Wallets and Budget are accessed from Home; Patungan from Activity; Monthly History from Insights; Settings from the top-right settings control.
- **Dark mode contrast:** additional theme-aware styles cover text, controls, forms, chat, and new AI panels.

## Current implementation boundaries

- Supabase client configuration exists, but real Google/Apple authentication, Guest-to-account migration, user-scoped cloud sync, and conflict resolution are **not implemented**.
- Offline transaction storage uses IndexedDB. MINTA Intelligence and the new allocation/simulation calculations run locally.
- The current Patungan page is still an equal-split calculator. QRIS upload and sharing an image with WhatsApp are **not implemented in this revision**.
- Uang Batasan with configurable weekly/monthly cycles and automatic allowance schedules are **not implemented in this revision**.
- The app does not connect to bank accounts or verify that an allowance transfer was actually received.
- The What If tool is a simple cash-allocation simulation, not a forecast or financial guarantee.

## Supabase configuration

The Supabase client placeholder is in `src/lib/supabase.js`. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` only when you are ready to configure Supabase Auth, database schema, and Row Level Security (RLS). Do not expose a Supabase service-role key in the frontend.

## Build and preview

```bash
npm run build
npm run preview
```

## Deploy to Vercel

Import the project/repository into Vercel. The included `vercel.json` routes app navigation to the Vite single-page application. No AI API key is needed for MINTA Intelligence.

## First-run data

New installations start with a zero-balance Cash wallet and no sample transactions. The first local launch date is saved as the beginning of the local financial history. This is device-local and is not yet tied to a real user account.

## Recent feature updates
- Patungan supports QRIS image upload saved in IndexedDB for reuse on the same device, plus WhatsApp sharing. If the browser supports file sharing, the QRIS image can be attached to the share sheet; otherwise the WhatsApp message opens and the image must be attached manually.
- Pemasukan Pasti and Pengeluaran Pasti are separate schedule pages. Daily, weekly, and monthly schedules can be created, paused, resumed, or deleted. Automatic schedules catch up when the app is reopened and use a per-schedule/per-date key to prevent duplicate ledger entries. Optional confirmation mode queues missed occurrences until the user confirms them.
- Scheduled transactions update the selected wallet and appear in the regular transaction history only when processed. MINTA does not verify actual bank transfers.

## Authentication setup (Google, Apple, Guest)

The app now includes an authentication entry screen and Supabase Auth actions.
Before enabling account login in production:

1. In Supabase Authentication > Providers, enable Google and Apple and enter each provider's OAuth credentials.
2. Add the deployed Vercel origin to Authentication > URL Configuration > Redirect URLs (for example `https://your-minta-domain.vercel.app/**`).
3. In Supabase Authentication settings, enable Anonymous Sign-Ins and enable identity linking if you want cloud Guest sessions to be upgraded to Google/Apple without changing the Supabase user ID.
4. Keep `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` set in Vercel for Production, Preview, and Development as needed, then redeploy.

Guest mode can also run locally without Supabase. Local-only Guest data remains in IndexedDB on that browser/device. Cross-device cloud backup/synchronization and automatic migration of local-only Guest data are a separate integration step and are not claimed as complete by this authentication UI update.
