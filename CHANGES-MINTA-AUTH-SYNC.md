# MINTA Auth & Sync — Files Changed

## Changed

- `src/App.jsx` — account activation now completes migration and hydration before switching the active workspace. Failed migration/hydration returns to Guest rather than opening an empty Google workspace. Wallet balance changes caused by transaction edits/deletes are marked pending for sync.
- `src/lib/db.js` — IndexedDB v3 adds cloud ID indexes; workspace switching no longer closes a DB that may have active operations; UUID generation uses cryptographic randomness.
- `src/lib/guestMigration.js` — verifies the active Supabase user, persists stable IDs before import, hydrates cloud rows table-by-table without clearing pending local edits, supports offline cached account workspaces, and remaps recurring wallet references when copying local-only Guest data.
- `src/lib/sync.js` — prevents Guest or mismatched workspaces from syncing, pulls cloud changes, pushes pending changes, serializes concurrent sync calls, and handles the unique budget key without changing the remote budget ID on every device.
- `supabase-schema.sql` — full initial schema for an empty project, RLS, grants, owner-matched transaction-wallet foreign key, indexes, and atomic Guest import RPC.
- `MINTA-AUTH-OFFLINE-SETUP.md` and `README.md` — updated setup and testing instructions.

## Not changed

- `src/lib/supabase.js` already reads the public URL and anon/publishable key from environment variables; no code change was needed.
- `src/lib/auth.js` remains a small wrapper; the current App uses the Supabase client directly for its auth lifecycle.
- `supabase-additions.sql` is optional and not required for the four core finance tables.
- `supabase-minta-auth-migration.sql` is for incremental migration of a pre-existing schema; do not run it for the confirmed empty public schema.

## Apply

1. Back up local browser data.
2. In Supabase SQL Editor, run `supabase-schema.sql` once.
3. Confirm the four tables exist under `public` and RLS is enabled.
4. Configure Google OAuth redirect URLs and frontend environment variables.
5. Run the app with dummy data and follow `MINTA-AUTH-OFFLINE-SETUP.md`.

Do not import important financial data until the test sequence passes. Build parsing was checked for the modified JS/JSX files; a full Vite production build could not be completed in this environment because the uploaded `node_modules` is missing the Linux Rollup optional binary.
