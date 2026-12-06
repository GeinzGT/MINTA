import { getActiveWorkspace, getDbForWorkspace, uid } from './db';
import { supabase } from './supabase';
import { loadAccountWorkspace } from './guestMigration';

const asIso = value => new Date(Number(value) || Date.now()).toISOString();
let activeSync = null;

async function pushTable(db, table, userId, rows, toPayload, extra = {}) {
  if (!rows.length) return 0;
  const snapshots = rows.map(row => ({ id: row.id, updatedAt: row.updatedAt, cloudId: row.cloudId }));
  const payload = rows.map(row => ({ ...toPayload(row), user_id: userId }));
  const { data, error } = await supabase.from(table).upsert(payload, {
    onConflict: extra.onConflict || 'id'
  }).select(extra.select || 'id');
  if (error) throw new Error(`Sync ${table} gagal: ${error.message}`);

  for (let i = 0; i < rows.length; i++) {
    const snapshot = snapshots[i];
    let cloudId = snapshot.cloudId;
    if (extra.resolveCloudId) cloudId = extra.resolveCloudId(rows[i], data || []) || cloudId;
    const current = await db.table(table).get(snapshot.id);
    if (current && current.updatedAt === snapshot.updatedAt) {
      await db.table(table).update(snapshot.id, { cloudId, synced: true });
    }
  }
  return rows.length;
}

async function pushBudgets(db, userId, rows) {
  let count = 0;
  for (const row of rows) {
    const month = `${String(row.month).slice(0, 7)}-01`;
    const snapshotUpdatedAt = row.updatedAt;
    const { data: existing, error: lookupError } = await supabase.from('budgets')
      .select('id').eq('user_id', userId).eq('category', row.category).eq('month', month).maybeSingle();
    if (lookupError) throw new Error(`Sync budgets gagal saat mencari data: ${lookupError.message}`);

    let cloudId = existing?.id || row.cloudId || uid();
    const payload = { id: cloudId, user_id: userId, category: row.category, month,
      amount: Number(row.limit || row.amount || 0), updated_at: asIso(row.updatedAt) };
    let result;
    if (existing) {
      result = await supabase.from('budgets').update({
        category: payload.category, month: payload.month, amount: payload.amount, updated_at: payload.updated_at
      }).eq('id', existing.id).eq('user_id', userId);
    } else {
      result = await supabase.from('budgets').insert(payload);
      if (result.error?.code === '23505') {
        const retry = await supabase.from('budgets').select('id').eq('user_id', userId)
          .eq('category', row.category).eq('month', month).maybeSingle();
        if (retry.error) throw new Error(`Sync budget gagal: ${retry.error.message}`);
        if (!retry.data) throw new Error(`Sync budget gagal: ${result.error.message}`);
        cloudId = retry.data.id;
        result = await supabase.from('budgets').update({
          category: payload.category, month: payload.month, amount: payload.amount, updated_at: payload.updated_at
        }).eq('id', cloudId).eq('user_id', userId);
      }
    }
    if (result.error) throw new Error(`Sync budget gagal: ${result.error.message}`);
    const current = await db.budgets.get(row.id);
    if (current && current.updatedAt === snapshotUpdatedAt) {
      await db.budgets.update(row.id, { cloudId, synced: true });
    }
    count += 1;
  }
  return count;
}

async function runSync() {
  if (!navigator.onLine || !supabase) return { synced: 0, configured: Boolean(supabase), offline: !navigator.onLine };
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user || user.is_anonymous) return { synced: 0, configured: true, authenticated: false };

  const workspace = `google-${user.id}`;
  if (getActiveWorkspace() !== workspace) {
    return { synced: 0, configured: true, authenticated: true, skipped: 'workspace-mismatch' };
  }
  const workspaceDb = getDbForWorkspace(workspace);
  await workspaceDb.open();

  // Pull first. The loader never overwrites local pending edits.
  await loadAccountWorkspace(user.id, workspaceDb);
  let synced = 0;

  let wallets = await workspaceDb.wallets.toArray();
  for (const row of wallets) {
    if (!row.cloudId) await workspaceDb.wallets.update(row.id, { cloudId: uid(), synced: false });
  }
  wallets = await workspaceDb.wallets.toArray();
  const walletMap = new Map(wallets.map(row => [String(row.id), row.cloudId]));

  const pendingWallets = wallets.filter(row => row.synced === false || !row.synced);
  synced += await pushTable(workspaceDb, 'wallets', user.id, pendingWallets, row => ({
    id: row.cloudId, name: row.name, type: row.type, balance: Number(row.balance || 0),
    created_at: asIso(row.createdAt), updated_at: asIso(row.updatedAt)
  }));

  const pendingTransactions = await workspaceDb.transactions.filter(row => row.synced === false || !row.synced).toArray();
  for (const row of pendingTransactions) if (!row.cloudId) await workspaceDb.transactions.update(row.id, { cloudId: uid() });
  const txRows = await workspaceDb.transactions.filter(row => row.synced === false || !row.synced).toArray();
  synced += await pushTable(workspaceDb, 'transactions', user.id, txRows, row => ({
    id: row.cloudId, wallet_id: walletMap.get(String(row.walletId)) || null, type: row.type,
    amount: Number(row.amount), category: row.category, note: row.note || null,
    transaction_date: row.date, deleted_at: row.deletedAt ? asIso(row.deletedAt) : null,
    created_at: asIso(row.createdAt), updated_at: asIso(row.updatedAt)
  }));

  const pendingBudgets = await workspaceDb.budgets.filter(row => row.synced === false || !row.synced).toArray();
  for (const row of pendingBudgets) if (!row.cloudId) await workspaceDb.budgets.update(row.id, { cloudId: uid() });
  const budgetRows = await workspaceDb.budgets.filter(row => row.synced === false || !row.synced).toArray();
  synced += await pushBudgets(workspaceDb, user.id, budgetRows);

  const pendingGoals = await workspaceDb.goals.filter(row => row.synced === false || !row.synced).toArray();
  for (const row of pendingGoals) if (!row.cloudId) await workspaceDb.goals.update(row.id, { cloudId: uid() });
  const goalRows = await workspaceDb.goals.filter(row => row.synced === false || !row.synced).toArray();
  synced += await pushTable(workspaceDb, 'goals', user.id, goalRows, row => ({
    id: row.cloudId, name: row.name, target_amount: Number(row.target || 0),
    saved_amount: Number(row.saved || 0), deadline: row.deadline || null, updated_at: asIso(row.updatedAt)
  }));

  // A final pull picks up server-assigned IDs for unique budgets and any newer
  // records created on another device during this sync cycle.
  await loadAccountWorkspace(user.id, workspaceDb);
  return { synced, configured: true, authenticated: true };
}

export async function syncPending() {
  if (activeSync) return activeSync;
  activeSync = runSync().finally(() => { activeSync = null; });
  return activeSync;
}

export function watchConnection(callback) {
  const update = () => callback(navigator.onLine);
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
}
