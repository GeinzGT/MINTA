import { getDbForWorkspace, uid } from './db';
import { supabase } from './supabase';

const TABLES = ['wallets', 'transactions', 'budgets', 'goals'];
const toMillis = value => {
  const parsed = value ? Date.parse(value) : Date.now();
  return Number.isFinite(parsed) ? parsed : Date.now();
};
const toIso = value => new Date(Number(value) || Date.now()).toISOString();

export async function migrateGuestDataToAccount(userId, guestWorkspace = 'guest-default') {
  if (!supabase) throw new Error('Supabase belum dikonfigurasi.');
  if (!userId) throw new Error('Akun Google belum terautentikasi.');
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user || user.id !== userId || user.is_anonymous) {
    throw new Error('Sesi akun tidak cocok. Migrasi Guest dibatalkan.');
  }

  const source = getDbForWorkspace(guestWorkspace);
  const [wallets, transactions, budgets, goals] = await Promise.all([
    source.wallets.toArray(), source.transactions.toArray(), source.budgets.toArray(), source.goals.toArray()
  ]);
  const walletIds = new Map();
  for (const wallet of wallets) walletIds.set(String(wallet.id), wallet.cloudId || uid());

  // Persist stable IDs locally before calling the atomic server import. If the
  // request is retried, the same IDs are reused rather than duplicating rows.
  await source.transaction('rw', source.wallets, source.transactions, source.budgets, source.goals, async () => {
    for (const wallet of wallets) if (!wallet.cloudId) await source.wallets.update(wallet.id, { cloudId: walletIds.get(String(wallet.id)) });
    for (const row of transactions) if (!row.cloudId) await source.transactions.update(row.id, { cloudId: uid() });
    for (const row of budgets) if (!row.cloudId) await source.budgets.update(row.id, { cloudId: uid() });
    for (const row of goals) if (!row.cloudId) await source.goals.update(row.id, { cloudId: uid() });
  });

  const [savedWallets, savedTransactions, savedBudgets, savedGoals] = await Promise.all([
    source.wallets.toArray(), source.transactions.toArray(), source.budgets.toArray(), source.goals.toArray()
  ]);
  const walletCloudIds = new Set(savedWallets.map(w => w.cloudId));
  const walletRows = savedWallets.map(w => ({
    id: w.cloudId, name: w.name, type: w.type, balance: Number(w.balance || 0),
    created_at: toIso(w.createdAt), updated_at: toIso(w.updatedAt)
  }));
  const transactionRows = savedTransactions.map(t => ({
    id: t.cloudId,
    wallet_id: walletIds.get(String(t.walletId)) || null,
    type: t.type, amount: Number(t.amount), category: t.category, note: t.note || null,
    transaction_date: t.date, deleted_at: t.deletedAt ? toIso(t.deletedAt) : null,
    created_at: toIso(t.createdAt), updated_at: toIso(t.updatedAt)
  }));
  const budgetRows = savedBudgets.map(b => ({
    id: b.cloudId, category: b.category, month: `${String(b.month).slice(0, 7)}-01`,
    amount: Number(b.limit ?? b.amount ?? 0), updated_at: toIso(b.updatedAt)
  }));
  const goalRows = savedGoals.map(g => ({
    id: g.cloudId, name: g.name, target_amount: Number(g.target || 0), saved_amount: Number(g.saved || 0),
    deadline: g.deadline || null, updated_at: toIso(g.updatedAt)
  }));

  if (transactionRows.some(row => row.wallet_id && !walletCloudIds.has(row.wallet_id))) {
    throw new Error('Ada transaksi yang mengarah ke wallet Guest yang tidak ditemukan. Data lokal tetap aman.');
  }

  const { data, error } = await supabase.rpc('minta_import_guest_data', {
    p_wallets: walletRows, p_transactions: transactionRows, p_budgets: budgetRows, p_goals: goalRows
  });
  if (error) throw new Error(`Migrasi Guest gagal. Periksa SQL MINTA: ${error.message}`);
  if (data?.existing_account) return { migrated: false, existingAccount: true };
  if (!data?.migrated) throw new Error('Server tidak mengonfirmasi hasil migrasi. Data Guest tetap dipertahankan.');
  return { migrated: true, counts: { wallets: wallets.length, transactions: transactions.length, budgets: budgets.length, goals: goals.length } };
}

async function fetchAll(table, userId) {
  const pageSize = 1000;
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase.from(table).select('*').eq('user_id', userId).range(from, from + pageSize - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

export async function loadAccountWorkspace(userId, destination) {
  if (!supabase || !userId) throw new Error('Tidak dapat memuat data akun.');
  if (!navigator.onLine) {
    const cached = await Promise.all(TABLES.map(table => destination.table(table).count()));
    if (cached.some(count => count > 0)) return { offline: true };
    throw new Error('Akun ini belum memiliki cache lokal. Hubungkan internet untuk memuat data pertama kali.');
  }

  const [cloudWallets, cloudTransactions, cloudBudgets, cloudGoals] = await Promise.all(
    TABLES.map(table => fetchAll(table, userId))
  );

  await destination.transaction('rw', destination.wallets, destination.transactions, destination.budgets, destination.goals, async () => {
    const localWallets = await destination.wallets.toArray();
    const walletByCloudId = new Map(localWallets.filter(row => row.cloudId).map(row => [row.cloudId, row]));
    for (const row of cloudWallets) {
      const local = walletByCloudId.get(row.id);
      const cloudUpdated = toMillis(row.updated_at);
      if (local) {
        if (local.synced === false && Number(local.updatedAt || 0) > cloudUpdated) continue;
        if (cloudUpdated >= Number(local.updatedAt || 0)) await destination.wallets.update(local.id, {
          name: row.name, type: row.type, balance: Number(row.balance || 0),
          createdAt: toMillis(row.created_at), updatedAt: cloudUpdated, synced: true
        });
      } else {
        const id = await destination.wallets.add({ cloudId: row.id, name: row.name, type: row.type,
          balance: Number(row.balance || 0), createdAt: toMillis(row.created_at), updatedAt: cloudUpdated, synced: true });
        walletByCloudId.set(row.id, { id, cloudId: row.id });
      }
    }

    const currentWallets = await destination.wallets.toArray();
    const localWalletIdByCloud = new Map(currentWallets.filter(row => row.cloudId).map(row => [row.cloudId, row.id]));
    const localTransactions = await destination.transactions.toArray();
    const transactionByCloudId = new Map(localTransactions.filter(row => row.cloudId).map(row => [row.cloudId, row]));
    for (const row of cloudTransactions) {
      const local = transactionByCloudId.get(row.id);
      const cloudUpdated = toMillis(row.updated_at);
      const payload = { walletId: localWalletIdByCloud.get(row.wallet_id) ?? null, type: row.type,
        amount: Number(row.amount), category: row.category, note: row.note || '', date: row.transaction_date,
        deletedAt: row.deleted_at ? toMillis(row.deleted_at) : null, createdAt: toMillis(row.created_at),
        updatedAt: cloudUpdated, synced: true };
      if (local) {
        if (local.synced === false && Number(local.updatedAt || 0) > cloudUpdated) continue;
        if (cloudUpdated >= Number(local.updatedAt || 0)) await destination.transactions.update(local.id, payload);
      } else {
        await destination.transactions.add({ ...payload, cloudId: row.id });
      }
    }

    const localBudgets = await destination.budgets.toArray();
    const budgetByCloudId = new Map(localBudgets.filter(row => row.cloudId).map(row => [row.cloudId, row]));
    for (const row of cloudBudgets) {
      const month = String(row.month).slice(0, 7);
      const local = budgetByCloudId.get(row.id) || localBudgets.find(item => item.category === row.category && String(item.month).slice(0, 7) === month);
      const cloudUpdated = toMillis(row.updated_at);
      if (local) {
        if (local.synced === false && Number(local.updatedAt || 0) > cloudUpdated) continue;
        if (cloudUpdated >= Number(local.updatedAt || 0)) await destination.budgets.update(local.id, {
          cloudId: row.id, category: row.category, month, limit: Number(row.amount), updatedAt: cloudUpdated, synced: true
        });
      } else {
        await destination.budgets.add({ cloudId: row.id, category: row.category, month,
          limit: Number(row.amount), updatedAt: cloudUpdated, synced: true });
      }
    }

    const localGoals = await destination.goals.toArray();
    const goalByCloudId = new Map(localGoals.filter(row => row.cloudId).map(row => [row.cloudId, row]));
    for (const row of cloudGoals) {
      const local = goalByCloudId.get(row.id);
      const cloudUpdated = toMillis(row.updated_at);
      const payload = { name: row.name, target: Number(row.target_amount), saved: Number(row.saved_amount || 0),
        deadline: row.deadline || '', updatedAt: cloudUpdated, synced: true };
      if (local) {
        if (local.synced === false && Number(local.updatedAt || 0) > cloudUpdated) continue;
        if (cloudUpdated >= Number(local.updatedAt || 0)) await destination.goals.update(local.id, payload);
      } else {
        await destination.goals.add({ ...payload, cloudId: row.id, createdAt: cloudUpdated });
      }
    }
  });
  return { offline: false, counts: { wallets: cloudWallets.length, transactions: cloudTransactions.length, budgets: cloudBudgets.length, goals: cloudGoals.length } };
}

export async function copyGuestLocalOnlyData(guestWorkspace, destination) {
  const source = getDbForWorkspace(guestWorkspace);
  const [recurring, qris, guestWallets, accountWallets] = await Promise.all([
    source.recurring.toArray(), source.qris.toArray(), source.wallets.toArray(), destination.wallets.toArray()
  ]);
  const guestCloudByLocalId = new Map(guestWallets.map(row => [String(row.id), row.cloudId]));
  const accountLocalByCloudId = new Map(accountWallets.filter(row => row.cloudId).map(row => [row.cloudId, row.id]));
  await destination.transaction('rw', destination.recurring, destination.qris, async () => {
    if (recurring.length && !(await destination.recurring.count())) {
      const rows = recurring.flatMap(({ id, ...row }) => {
        const cloudId = guestCloudByLocalId.get(String(row.walletId));
        const walletId = accountLocalByCloudId.get(cloudId);
        return walletId == null ? [] : [{ ...row, walletId }];
      });
      if (rows.length) await destination.recurring.bulkAdd(rows);
    }
    if (qris.length && !(await destination.qris.count())) await destination.qris.bulkAdd(qris);
  });
}
