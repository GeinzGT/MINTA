import Dexie from 'dexie';

function createWorkspaceDb(name) {
  const workspaceDb = new Dexie(name);
  workspaceDb.version(1).stores({
    transactions: '++id, type, category, date, walletId, createdAt, updatedAt, synced',
    wallets: '++id, name, type, createdAt, updatedAt, synced',
    budgets: '++id, category, month, updatedAt, synced',
    goals: '++id, name, deadline, updatedAt, synced',
    settings: 'key'
  });
  workspaceDb.version(2).stores({
    transactions: '++id, type, category, date, walletId, createdAt, updatedAt, synced, &scheduleKey',
    wallets: '++id, name, type, createdAt, updatedAt, synced',
    budgets: '++id, category, month, updatedAt, synced',
    goals: '++id, name, deadline, updatedAt, synced',
    settings: 'key',
    recurring: '++id, type, frequency, nextDate, active, updatedAt',
    qris: '&id, updatedAt'
  });
  // v3 adds cloud identifiers for safe local/cloud reconciliation.
  workspaceDb.version(3).stores({
    transactions: '++id, type, category, date, walletId, createdAt, updatedAt, synced, &scheduleKey, cloudId',
    wallets: '++id, name, type, createdAt, updatedAt, synced, cloudId',
    budgets: '++id, category, month, updatedAt, synced, cloudId',
    goals: '++id, name, deadline, updatedAt, synced, cloudId',
    settings: 'key',
    recurring: '++id, type, frequency, nextDate, active, updatedAt',
    qris: '&id, updatedAt'
  });
  return workspaceDb;
}

const workspaceCache = new Map();
export function getDbForWorkspace(workspace = 'guest-default') {
  const raw = String(workspace || 'guest-default');
  const safe = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100) || 'guest-default';
  const name = safe === 'guest-default' ? 'minta-local' : `minta-${safe}`;
  if (!workspaceCache.has(name)) workspaceCache.set(name, createWorkspaceDb(name));
  return workspaceCache.get(name);
}

let activeWorkspace = localStorage.getItem('minta-active-workspace') || 'guest-default';
let activeDb = getDbForWorkspace(activeWorkspace);

// Do not close the previous DB during a workspace switch: outstanding Dexie
// transactions may still be using it. Callers should capture a workspace DB
// instead of relying on the proxy during long-running async work.
export async function setActiveWorkspace(workspace) {
  const next = String(workspace || 'guest-default');
  if (next === activeWorkspace) return activeDb;
  const nextDb = getDbForWorkspace(next);
  await nextDb.open();
  activeWorkspace = next;
  activeDb = nextDb;
  localStorage.setItem('minta-active-workspace', next);
  return activeDb;
}
export function getActiveWorkspace() { return activeWorkspace; }

export const db = new Proxy({}, {
  get(_target, prop) {
    const value = activeDb[prop];
    return typeof value === 'function' ? value.bind(activeDb) : value;
  },
  set(_target, prop, value) { activeDb[prop] = value; return true; }
});

export const uid = () => {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  if (!globalThis.crypto?.getRandomValues) throw new Error('Browser tidak mendukung pembuatan ID aman.');
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
};

export const money = (value) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(value || 0));
export const today = () => { const d = new Date(); const y = d.getFullYear(); const m = String(d.getMonth() + 1).padStart(2, '0'); const day = String(d.getDate()).padStart(2, '0'); return `${y}-${m}-${day}`; };
export const monthKey = (date = today()) => date.slice(0, 7);
export const monthLabel = (key) => new Date(`${key}-01T00:00:00`).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });

export async function seedIfEmpty() {
  if (!(await db.wallets.count())) {
    const now = Date.now();
    await db.wallets.add({ name: 'Cash', type: 'cash', balance: 0, createdAt: now, updatedAt: now, synced: false });
  }
  if (!(await db.settings.get('accountCreatedAt'))) {
    await db.settings.put({ key: 'accountCreatedAt', value: today() });
  }
}

export async function getAccountStartDate() {
  const setting = await db.settings.get('accountCreatedAt');
  return setting?.value || today();
}
