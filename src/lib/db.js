import Dexie from 'dexie';

export const db = new Dexie('minta-local');
db.version(1).stores({
  transactions: '++id, type, category, date, walletId, createdAt, updatedAt, synced',
  wallets: '++id, name, type, createdAt, updatedAt, synced',
  budgets: '++id, category, month, updatedAt, synced',
  goals: '++id, name, deadline, updatedAt, synced',
  settings: 'key'
});

// v2 adds independent recurring schedules and persistent QRIS storage.
db.version(2).stores({
  transactions: '++id, type, category, date, walletId, createdAt, updatedAt, synced, &scheduleKey',
  wallets: '++id, name, type, createdAt, updatedAt, synced',
  budgets: '++id, category, month, updatedAt, synced',
  goals: '++id, name, deadline, updatedAt, synced',
  settings: 'key',
  recurring: '++id, type, frequency, nextDate, active, updatedAt',
  qris: '&id, updatedAt'
});

export const uid = () => crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
export const money = (value) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(value || 0));
export const today = () => { const d = new Date(); const y = d.getFullYear(); const m = String(d.getMonth() + 1).padStart(2, '0'); const day = String(d.getDate()).padStart(2, '0'); return `${y}-${m}-${day}`; };
export const monthKey = (date = today()) => date.slice(0, 7);
export const monthLabel = (key) => new Date(`${key}-01T00:00:00`).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });

export async function seedIfEmpty() {
  // Remove the original demo records so every installation starts with a genuinely clean ledger.
  const demoTransactions = await db.transactions.filter(t =>
    (t.note === 'Lunch' && t.amount === 28000 && t.category === 'Food & Drink') ||
    (t.note === 'Ride' && t.amount === 15000 && t.category === 'Transport') ||
    (t.note === 'Monthly allowance' && t.amount === 750000 && t.category === 'Allowance')
  ).toArray();
  if (demoTransactions.length) await db.transactions.bulkDelete(demoTransactions.map(t => t.id));

  const demoWallets = await db.wallets.toArray();
  for (const w of demoWallets) {
    if ((w.name === 'Cash' && Number(w.balance) === 350000) ||
        (w.name === 'Main Bank' && Number(w.balance) === 2500000) ||
        (w.name === 'E-Wallet' && Number(w.balance) === 425000)) {
      const linked = await db.transactions.where('walletId').equals(w.id).count();
      if (!linked) await db.wallets.delete(w.id);
    }
  }

  // A zero-balance Cash wallet makes the first transaction flow usable without fake data.
  if (!(await db.wallets.count())) {
    const now = Date.now();
    await db.wallets.add({ name: 'Cash', type: 'cash', balance: 0, createdAt: now, updatedAt: now, synced: false });
  }

  // The first launch is the start of this local account's financial history.
  if (!(await db.settings.get('accountCreatedAt'))) {
    await db.settings.put({ key: 'accountCreatedAt', value: today() });
  }
}

export async function getAccountStartDate() {
  const setting = await db.settings.get('accountCreatedAt');
  return setting?.value || today();
}
