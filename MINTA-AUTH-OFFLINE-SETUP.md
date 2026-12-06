# MINTA Auth, Guest Migration & Cloud Sync Setup

## Important behavior

- Guest is local-only and stored in IndexedDB; it does not create a Supabase anonymous user.
- One Google account maps to one isolated cloud workspace and one account-scoped IndexedDB cache.
- Guest data is imported only when the authenticated Google account has no MINTA rows.
- If the Google account already has MINTA rows, its data is loaded without merging Guest records.
- Guest data is not deleted by migration, logout, or account switching.
- A failed migration/hydration leaves the app on the Guest workspace.
- Wallets, transactions, budgets, and goals are pulled and pushed. Pending local edits are not overwritten by a pull; the latest `updated_at` wins once both copies are synced.
- Recurring schedules and QRIS remain local-only in this version. On a successful Guest upgrade, recurring wallet references are remapped to the new account's local wallet IDs.

## 1. Environment

Create `.env.local` beside `package.json`:

```dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
```

Use only the Supabase publishable key or legacy anon key in the frontend. Never use `service_role`, `sb_secret_`, database passwords, or access tokens in `VITE_` variables. Keep `.env.local` out of ZIP files and Git.

Restart Vite after changing environment variables:

```bash
npm install
npm run dev
```

## 2. Supabase database setup — new/empty project

The MINTA project currently uses Supabase for Google authentication only and has no public MINTA data tables. In Supabase Dashboard → SQL Editor, run **`supabase-schema.sql` once**.

This creates:
- `wallets`
- `transactions`
- `budgets`
- `goals`
- RLS policies scoped to `auth.uid()`
- grants for authenticated users
- `minta_import_guest_data(...)` for atomic Guest import

Do not run `supabase-minta-auth-migration.sql` for this fresh setup. That file is only an incremental migration for a database where the four tables already exist. Do not run `supabase-additions.sql` unless you intentionally want the separate spending-limit and user-assets tables; the current app sync does not use them.

## 3. Google OAuth URLs

Supabase Dashboard → Authentication → URL Configuration:
- Site URL: production Vercel origin.
- Redirect URLs: add `http://localhost:5173/**` and the production app origin/pattern.

Google Cloud OAuth:
- Authorized JavaScript origins: `http://localhost:5173` and the production app origin.
- Authorized redirect URI: the Supabase callback URL shown in the Google provider settings.

## 4. First safe test

1. Back up the browser's existing MINTA IndexedDB data before testing.
2. Run the app locally and continue as Guest.
3. Use dummy data only: create a wallet, transaction, budget, and goal.
4. Upgrade to a brand-new test Google account.
5. Confirm the rows appear in Supabase and the Google workspace.
6. Sign out; confirm a new empty Guest workspace opens.
7. Sign into the same test Google account; confirm its data returns.
8. Sign into a second test Google account; confirm it cannot see the first account's data.
9. With a Google workspace already loaded, go offline, create a dummy transaction, reconnect, and confirm it syncs once.
10. Test Guest upgrade to a Google account that already has data; confirm Guest records are not merged or deleted.

Do not use important financial records until these tests pass. This implementation still needs real-device testing for simultaneous edits and long-offline conflict scenarios before production use.
