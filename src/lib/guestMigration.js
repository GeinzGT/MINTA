import { db, uid } from './db';
import { supabase } from './supabase';

// Idempotent local-first migration: cloud IDs are persisted locally before upload,
// so retrying after a dropped connection reuses the same IDs instead of duplicating rows.
export async function migrateGuestDataToAccount(userId) {
  if (!supabase) throw new Error('Supabase belum dikonfigurasi.');
  if (!userId) throw new Error('Akun belum terautentikasi.');

  const wallets = await db.wallets.toArray();
  const walletCloudIds = new Map();
  for (const wallet of wallets) {
    const cloudId = wallet.cloudId || uid();
    walletCloudIds.set(String(wallet.id), cloudId);
    if (!wallet.cloudId) await db.wallets.update(wallet.id, { cloudId });
  }

  const uploadTable = async (table, rows, mapRow) => {
    if (!rows.length) return;
    const payload = [];
    for (const row of rows) {
      const cloudId = row.cloudId || uid();
      if (!row.cloudId) await table.update(row.id, { cloudId });
      payload.push(mapRow(row, cloudId));
    }
    const { error } = await supabase.from(table.name).upsert(payload, { onConflict: 'id' });
    if (error) throw new Error(`Migrasi ${table.name} gagal: ${error.message}`);
    for (let i = 0; i < rows.length; i += 1) await table.update(rows[i].id, { synced: true, ownerId: userId });
  };

  await uploadTable(db.wallets, wallets, (row, id) => ({
    id, user_id: userId, name: row.name, type: row.type, balance: Number(row.balance || 0),
    created_at: new Date(row.createdAt || Date.now()).toISOString(), updated_at: new Date(row.updatedAt || Date.now()).toISOString()
  }));
  await uploadTable(db.transactions, await db.transactions.toArray(), (row, id) => ({
    id, user_id: userId, wallet_id: walletCloudIds.get(String(row.walletId)) || null,
    type: row.type, amount: Number(row.amount), category: row.category, note: row.note || null,
    transaction_date: row.date, created_at: new Date(row.createdAt || Date.now()).toISOString(), updated_at: new Date(row.updatedAt || Date.now()).toISOString()
  }));
  await uploadTable(db.budgets, await db.budgets.toArray(), (row, id) => ({
    id, user_id: userId, category: row.category, month: `${row.month}-01`, amount: Number(row.limit || row.amount || 0),
    updated_at: new Date(row.updatedAt || Date.now()).toISOString()
  }));
  await uploadTable(db.goals, await db.goals.toArray(), (row, id) => ({
    id, user_id: userId, name: row.name, target_amount: Number(row.target || 0), saved_amount: Number(row.saved || 0),
    deadline: row.deadline || null, updated_at: new Date(row.updatedAt || Date.now()).toISOString()
  }));
  await db.settings.put({ key: 'accountMode', value: 'account' });
  await db.settings.put({ key: 'ownerId', value: userId });
  return { migrated: true, counts: { wallets: wallets.length, transactions: await db.transactions.count(), budgets: await db.budgets.count(), goals: await db.goals.count() } };
}
