import { db } from './db';
import { supabase } from './supabase';

// Local-first by design. Cloud sync is enabled after the Supabase schema/auth is configured.
export async function syncPending() {
  if (!navigator.onLine || !supabase) return { synced: 0, configured: Boolean(supabase) };
  // Keep local data safe until a user-scoped Supabase schema and authentication are configured.
  return { synced: 0, configured: true, message: 'Supabase client connected; add authentication and user-scoped sync policy before enabling uploads.' };
}

export function watchConnection(callback) {
  const update = () => callback(navigator.onLine);
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
}
