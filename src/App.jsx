import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Activity, ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Bell, Bot, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, CreditCard, Download, Ellipsis, FileText, Filter, Goal, House, LayoutDashboard, Lightbulb, LogOut, Menu, Moon, Plus, Search, Send, Settings, ShieldCheck, Sparkles, Sun, Target, TrendingDown, TrendingUp, Wallet, X, PieChart, Trash2, Pencil, ReceiptText, Users, Calculator, Upload, ImagePlus, CalendarClock, Repeat } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart as RePieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { db, money, today, monthKey, monthLabel, seedIfEmpty, getAccountStartDate, setActiveWorkspace, getDbForWorkspace } from './lib/db';
import { answerFinanceQuestion, createAllocation } from './lib/intelligence';
import { syncPending, watchConnection } from './lib/sync';
import { supabase } from './lib/supabase';
import { migrateGuestDataToAccount, loadAccountWorkspace, copyGuestLocalOnlyData } from './lib/guestMigration';

const navItems = [
  { id: 'home', label: 'Home', icon: House },
  { id: 'activity', label: 'Activity', icon: Activity },
  { id: 'insights', label: 'Insights', icon: PieChart },
  { id: 'goals', label: 'Goals', icon: Target },
  { id: 'ai', label: 'MINTA AI', icon: Bot }
];
const categories = ['Food & Drink','Transport','Shopping','Bills','Health','Education','Entertainment','Groceries','Personal Care','Family','Subscriptions','Travel','Housing','Gift & Donation','Fees & Tax','Other'];
const incomeCategories = ['Salary','Freelance','Business','Allowance','Investment','Gift','Refund','Other'];
const palette = ['#68c9a2','#a7d9c8','#9cb9e9','#e8b6ca','#f0c88e','#b9a7e8','#8ecbd2','#e5a58f'];
const fmtShort = n => new Intl.NumberFormat('id-ID',{notation:'compact',maximumFractionDigits:1}).format(n || 0);
const isNavActive = (current, id) => current === id || (id === 'home' && ['wallets','budget','fixed-income','fixed-expense'].includes(current)) || (id === 'activity' && current === 'split') || (id === 'insights' && current === 'history');

function nextRecurringDate(date, frequency, dayOfWeek, dayOfMonth) {
  const d = new Date(`${date}T12:00:00`);
  if (frequency === 'daily') d.setDate(d.getDate()+1);
  else if (frequency === 'weekly') d.setDate(d.getDate()+7);
  else { const target = Number(dayOfMonth || d.getDate()); const y=d.getFullYear(), m=d.getMonth()+1; const last=new Date(y,m,0).getDate(); d.setFullYear(y,m,Math.min(target,last)); }
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function dueScheduleDates(schedule, through=today()) {
  const dates=[]; let cursor=schedule.nextDate; let guard=0;
  while(cursor && cursor<=through && guard++<500) { dates.push(cursor); cursor=nextRecurringDate(cursor,schedule.frequency,schedule.dayOfWeek,schedule.dayOfMonth); }
  return {dates,nextDate:cursor};
}

function App() {
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [localGuest, setLocalGuest] = useState(localStorage.getItem('minta-local-guest') === '1');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');

  const guestWorkspace = () => localStorage.getItem('minta-guest-workspace') || 'guest-default';

  const activateSession = async (nextSession) => {
    if (!nextSession?.user || nextSession.user.is_anonymous) return false;
    const userId = nextSession.user.id;
    const accountWorkspace = `google-${userId}`;
    const pendingGuest = localStorage.getItem('minta-pending-guest-upgrade');
    const migratedMarker = `minta-migrated-guest-${userId}`;
    const destination = getDbForWorkspace(accountWorkspace);

    if (pendingGuest) {
      const result = await migrateGuestDataToAccount(userId, pendingGuest);
      if (result.migrated) localStorage.setItem(migratedMarker, pendingGuest);
      const thisGuestWasAlreadyImported = localStorage.getItem(migratedMarker) === pendingGuest;
      await loadAccountWorkspace(userId, destination);
      // Copy local-only Guest features only when this exact Guest workspace was
      // successfully imported by this Google account (including a safe retry).
      if (thisGuestWasAlreadyImported) {
        await copyGuestLocalOnlyData(pendingGuest, destination);
        localStorage.removeItem(migratedMarker);
      }
      localStorage.removeItem('minta-pending-guest-upgrade');
      if (result.existingAccount && !thisGuestWasAlreadyImported) {
        setAuthError('Akun Google ini sudah memiliki data MINTA. Data Guest tetap tersimpan terpisah.');
      }
    } else {
      await loadAccountWorkspace(userId, destination);
    }

    // Switch only after migration and hydration have completed successfully.
    await setActiveWorkspace(accountWorkspace);
    localStorage.removeItem('minta-local-guest');
    setLocalGuest(false);
    setSession(nextSession);
    return true;
  };

  useEffect(() => {
    let alive = true;
    let eventVersion = 0;
    const restore = async (initialSession) => {
      if (!alive) return;
      try {
        if (initialSession?.user && !initialSession.user.is_anonymous) {
          await activateSession(initialSession);
        } else {
          if (initialSession?.user?.is_anonymous && supabase) await supabase.auth.signOut();
          const guest = guestWorkspace();
          await setActiveWorkspace(guest);
          setSession(null);
          setLocalGuest(localStorage.getItem('minta-local-guest') === '1');
        }
      } catch (error) {
        if (alive) {
          setAuthError(error.message || 'Gagal memulihkan workspace akun. Data lokal tetap dipertahankan.');
          const fallbackGuest = localStorage.getItem('minta-pending-guest-upgrade') || guestWorkspace();
          await setActiveWorkspace(fallbackGuest);
          setSession(null);
          if (localStorage.getItem('minta-pending-guest-upgrade')) localStorage.setItem('minta-local-guest', '1');
          setLocalGuest(localStorage.getItem('minta-local-guest') === '1');
        }
      } finally { if (alive) setAuthReady(true); }
    };

    if (!supabase) {
      setActiveWorkspace(guestWorkspace()).finally(() => { if (alive) setAuthReady(true); });
      return () => { alive = false; };
    }

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'INITIAL_SESSION') return;
      eventVersion += 1;
      const version = eventVersion;
      setAuthReady(false);
      Promise.resolve().then(async () => {
        if (!alive || version !== eventVersion) return;
        if (nextSession?.user && !nextSession.user.is_anonymous) {
          try { await activateSession(nextSession); }
          catch (error) {
            setAuthError(error.message || 'Workspace akun belum siap. Data Guest tetap aman.');
            const fallbackGuest = localStorage.getItem('minta-pending-guest-upgrade') || guestWorkspace();
            await setActiveWorkspace(fallbackGuest);
            setSession(null);
            if (localStorage.getItem('minta-pending-guest-upgrade')) localStorage.setItem('minta-local-guest', '1');
            setLocalGuest(localStorage.getItem('minta-local-guest') === '1');
          }
        } else {
          await setActiveWorkspace(guestWorkspace());
          setSession(null);
          setLocalGuest(localStorage.getItem('minta-local-guest') === '1');
        }
        if (alive) setAuthReady(true);
      });
    });

    supabase.auth.getSession().then(({ data, error }) => {
      if (error) throw error;
      if (eventVersion === 0) return restore(data?.session || null);
    }).catch(error => {
      if (alive) { setAuthError(error.message || 'Gagal memeriksa sesi akun.'); setActiveWorkspace(guestWorkspace()).finally(() => setAuthReady(true)); }
    });
    return () => { alive = false; listener.subscription.unsubscribe(); };
  }, []);

  const continueAsGuest = async () => {
    setAuthBusy(true); setAuthError('');
    try {
      const workspace = guestWorkspace();
      await setActiveWorkspace(workspace);
      localStorage.setItem('minta-local-guest', '1');
      setLocalGuest(true);
    } catch (error) { setAuthError(error.message || 'Guest lokal tidak bisa dibuka.'); }
    finally { setAuthBusy(false); }
  };

  const authenticate = async () => {
    if (!supabase) { setAuthError('Koneksi Supabase belum tersedia. Periksa VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY.'); return; }
    if (!navigator.onLine) { setAuthError('Login Google memerlukan koneksi internet.'); return; }
    setAuthBusy(true); setAuthError('');
    try {
      if (localGuest) localStorage.setItem('minta-pending-guest-upgrade', guestWorkspace());
      const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } });
      if (error) throw error;
    } catch (error) {
      localStorage.removeItem('minta-pending-guest-upgrade');
      setAuthError(error.message || 'Login Google belum berhasil.');
      setAuthBusy(false);
    }
  };

  const signOut = async () => {
    const freshGuest = `guest-${crypto.randomUUID()}`;
    // Set the destination before Supabase emits SIGNED_OUT so the auth listener
    // cannot briefly reopen the previous Guest workspace.
    localStorage.setItem('minta-guest-workspace', freshGuest);
    localStorage.setItem('minta-local-guest', '1');
    if (supabase && session) {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    }
    await setActiveWorkspace(freshGuest);
    setSession(null); setLocalGuest(true); setAuthError('');
  };

  if (!authReady) return <div className="auth-loading">MINTA</div>;
  if (session || localGuest) return <FinanceApp authUser={session?.user || null} authMode={session ? 'account' : 'guest-local'} onUpgrade={() => { window.dispatchEvent(new Event('minta-open-auth')); }} onSignOut={signOut} onGoogle={authenticate} authBusy={authBusy} authError={authError} />;
  return <AuthWelcome onGoogle={authenticate} onGuest={continueAsGuest} busy={authBusy} error={authError} />;
}

function AuthWelcome({ onGoogle, onGuest, busy, error, showGuest = true }) {
  return <div className="auth-screen"><div className="auth-card"><div className="auth-logo"><img src="/minta-logo.png" alt="MINTA" /></div><div className="auth-eyebrow">MAKE YOUR MONEY MAKE SENSE</div><h1>atur uangmu,<br/>tanpa ribet.</h1><p>kelola keuanganmu dengan lebih sadar, satu langkah kecil setiap hari.</p><div className="auth-actions"><button className="auth-provider" onClick={onGoogle} disabled={busy}><span className="google-g">G</span> Lanjutkan dengan Google</button>{showGuest&&<><div className="auth-divider"><span>atau</span></div><button className="auth-guest" onClick={onGuest} disabled={busy}>Lanjutkan sebagai Guest</button></>}</div><small className="auth-privacy">Dengan melanjutkan, data keuanganmu tetap menjadi milikmu.</small>{busy&&<div className="auth-message">menghubungkan akun...</div>}{error&&<div className="auth-error">{error}</div>}</div></div>;
}

function FinanceApp({ authUser, authMode, onUpgrade, onSignOut, onGoogle, authBusy, authError }) {
  const [page, setPage] = useState('home');
  const [dark, setDark] = useState(localStorage.getItem('minta-theme') === 'dark');
  const [online, setOnline] = useState(navigator.onLine);
  const [transactions, setTransactions] = useState([]);
  const [wallets, setWallets] = useState([]);
  const [budgets, setBudgets] = useState([]);
  const [goals, setGoals] = useState([]);
  const [recurring, setRecurring] = useState([]);
  const [month, setMonth] = useState(monthKey());
  const [modal, setModal] = useState(null);
  const [editing, setEditing] = useState(null);
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState('all');
  const [toast, setToast] = useState('');
  const [aiInput, setAiInput] = useState('');
  const [aiMessages, setAiMessages] = useState([{ role: 'assistant', text: 'haii! aku MINTA AI 👋\naku bisa bantu kamu memahami pengeluaran, menyusun budget, dan membaca kebiasaan keuanganmu. mau mulai dari mana?' }]);
  const [syncLabel, setSyncLabel] = useState('');
  const [accountStart, setAccountStart] = useState(today());
  const [showAuthUpgrade, setShowAuthUpgrade] = useState(false);
  useEffect(() => { const open = () => setShowAuthUpgrade(true); window.addEventListener('minta-open-auth', open); return () => window.removeEventListener('minta-open-auth', open); }, []);
  useEffect(() => { if (authMode === 'account') setShowAuthUpgrade(false); }, [authMode]);

  const refresh = async () => {
    const [t,w,b,g,r] = await Promise.all([db.transactions.toArray(),db.wallets.toArray(),db.budgets.toArray(),db.goals.toArray(),db.recurring.toArray()]);
    setTransactions(t.filter(row=>!row.deletedAt).sort((a,b)=>b.date.localeCompare(a.date) || b.id-a.id)); setWallets(w); setBudgets(b); setGoals(g); setRecurring(r);
  };
  useEffect(() => { (async()=>{ await seedIfEmpty(); await processRecurringSchedules(); setAccountStart(await getAccountStartDate()); await refresh(); })(); const stop=watchConnection(setOnline); const onVisible=()=>{if(document.visibilityState==='visible')processRecurringSchedules().then(refresh)}; const timer=setInterval(()=>processRecurringSchedules().then(refresh),60000); document.addEventListener('visibilitychange',onVisible); return ()=>{stop();clearInterval(timer);document.removeEventListener('visibilitychange',onVisible)}; }, []);
  useEffect(() => { localStorage.setItem('minta-theme', dark?'dark':'light'); document.documentElement.dataset.theme=dark?'dark':'light'; }, [dark]);
  useEffect(() => { if(!toast) return; const t=setTimeout(()=>setToast(''),2600); return ()=>clearTimeout(t); },[toast]);
  useEffect(() => { if(online && authMode==='account') syncPending().then(r=>setSyncLabel(r.authenticated?`${r.synced} perubahan tersinkron`:'Menunggu akun Google')).catch(error=>setSyncLabel(`Sync tertunda: ${error.message}`)); else setSyncLabel('Tersimpan lokal · Guest tidak disinkronkan'); },[online,authMode,transactions,wallets,budgets,goals]);

  const processRecurringSchedules = async () => {
    const schedules=await db.recurring.where('active').equals(1).toArray();
    for(const schedule of schedules){
      const {dates,nextDate}=dueScheduleDates(schedule);
      if(!dates.length) continue;
      if(schedule.confirmFirst){
        const pending=[...new Set([...(schedule.pendingDates||[]),...dates])];
        await db.recurring.update(schedule.id,{pendingDates:pending,nextDate,updatedAt:Date.now()});
      } else {
        await db.transaction('rw',db.recurring,db.transactions,db.wallets,async()=>{
          const wallet=await db.wallets.get(Number(schedule.walletId));
          for(const date of dates){
            const scheduleKey=`recurring-${schedule.id}-${date}`;
            if(await db.transactions.where('scheduleKey').equals(scheduleKey).first()) continue;
            const amount=Number(schedule.amount);
            await db.transactions.add({type:schedule.type,amount,category:schedule.category,date,note:schedule.name,walletId:Number(schedule.walletId),scheduleId:schedule.id,scheduleKey,createdAt:Date.now(),updatedAt:Date.now(),synced:false});
            if(wallet){wallet.balance=Number(wallet.balance||0)+(schedule.type==='income'?amount:-amount);wallet.updatedAt=Date.now();wallet.synced=false;}
          }
          if(wallet) await db.wallets.put(wallet);
          await db.recurring.update(schedule.id,{nextDate,updatedAt:Date.now()});
        });
      }
    }
  };
  const confirmRecurring = async (schedule) => {
    const pending=schedule.pendingDates||[]; if(!pending.length)return;
    await db.transaction('rw',db.recurring,db.transactions,db.wallets,async()=>{
      const wallet=await db.wallets.get(Number(schedule.walletId));
      for(const date of pending){const scheduleKey=`recurring-${schedule.id}-${date}`;if(await db.transactions.where('scheduleKey').equals(scheduleKey).first())continue;const amount=Number(schedule.amount);await db.transactions.add({type:schedule.type,amount,category:schedule.category,date,note:schedule.name,walletId:Number(schedule.walletId),scheduleId:schedule.id,scheduleKey,createdAt:Date.now(),updatedAt:Date.now(),synced:false});if(wallet)wallet.balance=Number(wallet.balance||0)+(schedule.type==='income'?amount:-amount);}
      if(wallet){wallet.updatedAt=Date.now();wallet.synced=false;await db.wallets.put(wallet)}
      await db.recurring.update(schedule.id,{pendingDates:[],updatedAt:Date.now()});
    }); await refresh();setToast('jadwal tertunda berhasil dicatat');
  };
  const saveRecurring = async (data) => {let start=data.nextDate;if(data.frequency==='weekly'){const d=new Date(`${start}T12:00:00`);d.setDate(d.getDate()+((Number(data.dayOfWeek)-d.getDay()+7)%7));start=d.toISOString().slice(0,10)}else if(data.frequency==='monthly'){const d=new Date(`${start}T12:00:00`);const target=Number(data.dayOfMonth||1);let y=d.getFullYear(),m=d.getMonth();let candidate=new Date(y,m,Math.min(target,new Date(y,m+1,0).getDate()),12);if(candidate<d)candidate=new Date(y,m+1,Math.min(target,new Date(y,m+2,0).getDate()),12);start=candidate.toISOString().slice(0,10)}const payload={...data,nextDate:start,type:page==='fixed-income'?'income':'expense',amount:Number(data.amount),walletId:Number(data.walletId),dayOfMonth:Number(data.dayOfMonth||1),dayOfWeek:Number(data.dayOfWeek||1),active:1,updatedAt:Date.now(),pendingDates:[]};await db.recurring.add(payload);await refresh();setToast('jadwal rutin berhasil disimpan')};
  const toggleRecurring = async (item) => {await db.recurring.update(item.id,{active:item.active?0:1,updatedAt:Date.now()});await refresh()};
  const deleteRecurring = async (item) => {if(!confirm(`hapus jadwal ${item.name}?`))return;await db.recurring.delete(item.id);await refresh();setToast('jadwal dihapus')};

  const monthTx = useMemo(()=>transactions.filter(t=>t.date?.startsWith(month)),[transactions,month]);
  const income = monthTx.filter(t=>t.type==='income').reduce((s,t)=>s+Number(t.amount),0);
  const expense = monthTx.filter(t=>t.type==='expense').reduce((s,t)=>s+Number(t.amount),0);
  const totalBalance = wallets.reduce((s,w)=>s+Number(w.balance||0),0);
  const currentBudget = budgets.filter(b=>b.month===month);
  const expenseByCategory = useMemo(()=>categories.map(category=>({name:category,value:monthTx.filter(t=>t.type==='expense'&&t.category===category).reduce((s,t)=>s+Number(t.amount),0)})).filter(x=>x.value>0).sort((a,b)=>b.value-a.value),[monthTx]);
  const monthList = useMemo(()=>{const start=new Date(`${accountStart.slice(0,7)}-01T00:00:00`);const end=new Date(`${monthKey()}-01T00:00:00`);const out=[];for(const d=new Date(end);d>=start;d.setMonth(d.getMonth()-1))out.push(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`);return out},[accountStart]);
  const filteredTransactions = transactions.filter(t=>(filterType==='all'||t.type===filterType)&&(`${t.note||''} ${t.category} ${t.date}`).toLowerCase().includes(search.toLowerCase()));

  const addTransaction = async (data) => {
    const now=Date.now(); const amount=Number(data.amount);
    if(!amount || amount<=0) return setToast('masukkan nominal yang valid dulu ya');
    if(editing){
      const old=editing;
      await db.transaction('rw',db.transactions,db.wallets,async()=>{
        const oldWallet=await db.wallets.get(old.walletId); if(oldWallet){const delta=old.type==='income'?-old.amount:old.amount; await db.wallets.update(old.walletId,{balance:Number(oldWallet.balance||0)+delta,updatedAt:now,synced:false});}
        const newWallet=await db.wallets.get(Number(data.walletId)); if(newWallet){const delta=data.type==='income'?amount:-amount; await db.wallets.update(Number(data.walletId),{balance:Number(newWallet.balance||0)+delta,updatedAt:now,synced:false});}
        await db.transactions.update(old.id,{...data,amount,walletId:Number(data.walletId),updatedAt:now,synced:false});
      });
    } else {
      await db.transaction('rw',db.transactions,db.wallets,async()=>{
        const wallet=await db.wallets.get(Number(data.walletId)); if(wallet) await db.wallets.update(wallet.id,{balance:Number(wallet.balance||0)+(data.type==='income'?amount:-amount),updatedAt:now,synced:false});
        await db.transactions.add({...data,amount,walletId:Number(data.walletId),createdAt:now,updatedAt:now,synced:false});
      });
    }
    setModal(null);setEditing(null);await refresh();setToast(editing?'transaksi berhasil diperbarui':'transaksi berhasil disimpan');
  };
  const deleteTransaction = async (t) => { if(!confirm('hapus transaksi ini?'))return; await db.transaction('rw',db.transactions,db.wallets,async()=>{const w=await db.wallets.get(t.walletId);if(w)await db.wallets.update(w.id,{balance:Number(w.balance||0)+(t.type==='income'?-t.amount:t.amount),updatedAt:Date.now(),synced:false});await db.transactions.update(t.id,{deletedAt:Date.now(),updatedAt:Date.now(),synced:false})});await refresh();setToast('transaksi dihapus'); };
  const saveWallet = async (d) => { const now=Date.now(); if(editing) await db.wallets.update(editing.id,{...d,balance:Number(d.balance),updatedAt:now,synced:false}); else await db.wallets.add({...d,balance:Number(d.balance||0),createdAt:now,updatedAt:now,synced:false});setModal(null);setEditing(null);await refresh();setToast('wallet tersimpan'); };
  const saveBudget = async (d) => { const existing=await db.budgets.where({category:d.category,month}).first(); if(existing)await db.budgets.update(existing.id,{limit:Number(d.limit),updatedAt:Date.now(),synced:false});else await db.budgets.add({...d,limit:Number(d.limit),month,updatedAt:Date.now(),synced:false});setModal(null);await refresh();setToast('budget tersimpan'); };
  const saveGoal = async (d) => { if(editing)await db.goals.update(editing.id,{...d,target:Number(d.target),saved:Number(d.saved),updatedAt:Date.now(),synced:false});else await db.goals.add({...d,target:Number(d.target),saved:Number(d.saved||0),createdAt:Date.now(),updatedAt:Date.now(),synced:false});setModal(null);setEditing(null);await refresh();setToast('target tabungan tersimpan'); };
  const contribute = async (g) => {const amount=Number(prompt(`berapa nominal yang ingin ditambahkan ke ${g.name}?`));if(!amount||amount<=0)return;await db.goals.update(g.id,{saved:Number(g.saved)+amount,updatedAt:Date.now(),synced:false});await refresh();setToast('progress tabungan diperbarui');};
  const exportCsv = () => {const rows=[['Tanggal','Tipe','Kategori','Catatan','Nominal','Wallet'],...transactions.map(t=>[t.date,t.type,t.category,t.note||'',t.amount,wallets.find(w=>w.id===t.walletId)?.name||''])];const csv=rows.map(r=>r.map(v=>`"${String(v).replaceAll('"','""')}"`).join(',')).join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='minta-transactions.csv';a.click();URL.revokeObjectURL(a.href);};
  const sendAI = () => {const q=aiInput.trim();if(!q)return;setAiInput('');setAiMessages(m=>[...m,{role:'user',text:q}]);const now=new Date();const daysLeft=new Date(now.getFullYear(),now.getMonth()+1,0).getDate()-now.getDate()+1;const context={month,monthlyIncome:income,monthlyExpense:expense,balance:totalBalance,daysLeft,categoryBreakdown:expenseByCategory,transactions:monthTx.slice(0,30).map(t=>({date:t.date,type:t.type,category:t.category,amount:t.amount,note:t.note}))};const reply=answerFinanceQuestion(q,context);setAiMessages(m=>[...m,{role:'assistant',text:reply}]);};
  const applyAllocation = async (items) => {const now=Date.now();for(const item of items){const categoryMap={'Makan & minum':'Food & Drink','Transportasi':'Transport','Kebutuhan kuliah':'Education','Hiburan':'Entertainment'};const category=categoryMap[item.label];if(!category)continue;const existing=await db.budgets.where({category,month}).first();if(existing)await db.budgets.update(existing.id,{limit:item.value,updatedAt:now,synced:false});else await db.budgets.add({category,limit:item.value,month,updatedAt:now,synced:false});}await refresh();setToast('budget dari rekomendasi berhasil diterapkan');};

  const openAdd = () => {setEditing(null);setModal('transaction');};
  const changeMonth = (delta) => {const d=new Date(`${month}-01T00:00:00`);d.setMonth(d.getMonth()+delta);const next=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;if(next>=accountStart.slice(0,7)&&next<=monthKey())setMonth(next);};

  return <div className="app-shell">
    <aside className="sidebar">
      <Brand />
      <div className="side-label">MENU UTAMA</div>
      <nav>{navItems.map(item=><button key={item.id} className={`nav-link ${isNavActive(page,item.id)?'active':''}`} onClick={()=>setPage(item.id)}><item.icon size={19}/><span>{item.label}</span>{item.id==='ai'&&<span className="new-dot"/>}</button>)}</nav>
      <div className="side-label recurring-side-label">JADWAL RUTIN</div>
      <nav className="recurring-side-nav"><button className={`nav-link ${page==='fixed-income'?'active':''}`} onClick={()=>setPage('fixed-income')}><ArrowDownLeft size={19}/><span>Pemasukan Pasti</span></button><button className={`nav-link ${page==='fixed-expense'?'active':''}`} onClick={()=>setPage('fixed-expense')}><Repeat size={19}/><span>Pengeluaran Pasti</span></button></nav>
      <div className="sidebar-bottom"><div className="help-card"><div className="help-icon"><Lightbulb size={18}/></div><b>Small steps, big progress.</b><p>kelola uangmu dengan lebih sadar, satu hari demi satu hari.</p></div><button className={`nav-link ${page==='settings'?'active':''}`} onClick={()=>setPage('settings')}><Settings size={19}/><span>Settings</span></button><div className="profile-mini"><div className="avatar">R</div><div><b>My account</b><small>Personal space</small></div><Ellipsis size={18}/></div></div>
    </aside>

    <main className="main-area">
      <header className="topbar"><div><div className="eyebrow">{new Date().toLocaleDateString('en-US',{weekday:'long',day:'2-digit',month:'long',year:'numeric'}).toUpperCase()}</div><h1>{pageTitle(page)}</h1></div><div className="top-actions"><div className={`connection ${online?'online':'offline'}`}><span/>{online?'Online':'Offline mode'}</div><button className="icon-button" title="Toggle theme" onClick={()=>setDark(!dark)}>{dark?<Sun size={18}/>:<Moon size={18}/>}</button><button className="icon-button" title="Settings" onClick={()=>setPage('settings')}><Settings size={18}/></button><button className="add-button" onClick={openAdd} aria-label="Tambah transaksi" title="Tambah transaksi"><Plus size={18}/> <span>Add transaction</span></button></div></header>
      <div className="mobile-nav">{navItems.map(item=><button type="button" key={item.id} className={isNavActive(page,item.id)?'active':''} onClick={()=>setPage(item.id)}><item.icon size={19}/><small>{item.label==='MINTA AI'?'AI':item.label}</small></button>)}</div>
      <div className="content-wrap"><AnimatePresence mode="wait"><motion.div key={page} initial={{opacity:0,y:10}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-6}} transition={{duration:.22,ease:'easeOut'}}>
        {page==='home'&&<HomePage {...{month,changeMonth,income,expense,totalBalance,monthTx,wallets,currentBudget,goals,setPage,openAdd,setEditing,setModal,deleteTransaction}}/>}
        {page==='activity'&&<ActivityPage {...{filteredTransactions,search,setSearch,filterType,setFilterType,wallets,setEditing,setModal,deleteTransaction,openAdd,setPage}}/>}
        {page==='insights'&&<InsightsPage {...{month,changeMonth,income,expense,expenseByCategory,transactions,accountStart,setPage}}/>}
        {page==='goals'&&<GoalsPage {...{goals,setModal,setEditing,contribute}}/>}
        {page==='ai'&&<AIPage {...{aiMessages,aiInput,setAiInput,sendAI,online,totalBalance,monthTx,month,applyAllocation}}/>}
        {page==='wallets'&&<WalletsPage {...{wallets,setModal,setEditing,transactions}}/>}
        {page==='budget'&&<BudgetPage {...{budgets,month,changeMonth,monthTx,setModal}}/>}
        {page==='history'&&<HistoryPage {...{transactions,month,changeMonth,setMonth,monthList,setPage}}/>}
        {page==='split'&&<SplitBillPage/>}
        {page==='fixed-income'&&<RecurringPage type="income" schedules={recurring.filter(x=>x.type==='income')} wallets={wallets} onSave={saveRecurring} onToggle={toggleRecurring} onDelete={deleteRecurring} onConfirm={confirmRecurring} />}
        {page==='fixed-expense'&&<RecurringPage type="expense" schedules={recurring.filter(x=>x.type==='expense')} wallets={wallets} onSave={saveRecurring} onToggle={toggleRecurring} onDelete={deleteRecurring} onConfirm={confirmRecurring} />}
        {page==='settings'&&<SettingsPage {...{dark,setDark,exportCsv,online,syncLabel,authUser,authMode,onUpgrade,onSignOut}}/>}
      </motion.div></AnimatePresence></div>
      <footer className="footer-note">MINTA <span>·</span> make your money make sense. <span className="footer-status">{online?'data tersimpan di perangkat':'kamu sedang offline'}</span></footer>
    </main>
    {showAuthUpgrade&&<div className="auth-upgrade-overlay"><button className="auth-upgrade-close" onClick={()=>setShowAuthUpgrade(false)} aria-label="Tutup">×</button><AuthWelcome onGoogle={onGoogle} onGuest={()=>setShowAuthUpgrade(false)} busy={authBusy} error={authError} showGuest={false}/></div>}
    <AnimatePresence>{modal&&<Modal type={modal} editing={editing} wallets={wallets} onClose={()=>{setModal(null);setEditing(null)}} onSave={{transaction:addTransaction,wallet:saveWallet,budget:saveBudget,goal:saveGoal}[modal]}/>}</AnimatePresence>
    <AnimatePresence>{toast&&<motion.div className="toast" initial={{opacity:0,y:15}} animate={{opacity:1,y:0}} exit={{opacity:0,y:10}}><Check size={16}/>{toast}</motion.div>}</AnimatePresence>
  </div>;
}

function Brand(){return <div className="brand"><div className="brand-mark"><img src="/minta-logo.png" alt="" /></div><div><b>MINTA</b><small>money, made mindful.</small></div></div>}
function pageTitle(p){return ({home:'Your money, at a glance',activity:'Your activity',insights:'Money insights',goals:'Saving goals',ai:'Your money buddy',wallets:'Wallets & accounts',budget:'Budget planner',history:'Monthly history',split:'Patungan calculator','fixed-income':'Pemasukan Pasti','fixed-expense':'Pengeluaran Pasti',settings:'Settings'})[p]}
function MonthControl({month,changeMonth}){return <div className="month-control"><button onClick={()=>changeMonth(-1)}><ChevronLeft size={16}/></button><span>{monthLabel(month)}</span><button onClick={()=>changeMonth(1)} disabled={month>=monthKey()}><ChevronRight size={16}/></button></div>}
function SectionHeading({title,sub,action,children}){return <div className="section-heading"><div><h2>{title}</h2>{sub&&<p>{sub}</p>}</div>{action||children}</div>}
function StatCard({label,value,icon:Icon,tone='mint',change}){return <div className={`stat-card ${tone}`}><div className="stat-top"><span>{label}</span><div className="stat-icon"><Icon size={18}/></div></div><strong>{money(value)}</strong>{change&&<small>{change}</small>}</div>}
function HomePage({month,changeMonth,income,expense,totalBalance,monthTx,wallets,currentBudget,goals,setPage,openAdd,setEditing,setModal,deleteTransaction}){
 const recent=monthTx.slice(0,5); const spent=currentBudget.reduce((s,b)=>s+monthTx.filter(t=>t.type==='expense'&&t.category===b.category).reduce((a,t)=>a+t.amount,0),0); const budgetLimit=currentBudget.reduce((s,b)=>s+b.limit,0);
 return <><div className="welcome-row"><div><p className="muted">here’s your financial snapshot</p><h2>make today count<span>.</span></h2></div><MonthControl month={month} changeMonth={changeMonth}/></div>
 <div className="hero-grid"><div className="balance-card"><div className="balance-orb orb-one"/><div className="balance-orb orb-two"/><div className="balance-head"><span>Total balance</span><span className="balance-chip"><ShieldCheck size={13}/> Your money overview</span></div><div className="balance-amount">{money(totalBalance)}</div><div className="balance-bottom"><div><small>INCOME THIS MONTH</small><b><ArrowDownLeft size={15}/>{money(income)}</b></div><div><small>EXPENSE THIS MONTH</small><b><ArrowUpRight size={15}/>{money(expense)}</b></div></div></div><FeatureGrid {...{setPage,openAdd}}/></div>
 <div className="stats-grid"><StatCard label="Income" value={income} icon={TrendingUp} tone="income" change="total pemasukan bulan ini"/><StatCard label="Expenses" value={expense} icon={TrendingDown} tone="expense" change="total pengeluaran bulan ini"/><StatCard label="Net cash flow" value={income-expense} icon={ArrowLeftRight} tone="violet" change="pemasukan dikurangi pengeluaran"/></div>
 <div className="two-col"><section className="panel"><SectionHeading title="Recent transactions" sub="aktivitas keuangan terakhirmu" action={<button className="text-action" onClick={()=>setPage('activity')}>See all <ChevronRight size={15}/></button>}/>{recent.length?<div className="transaction-list">{recent.map(t=><TransactionRow key={t.id} t={t} wallets={wallets} onEdit={()=>{setEditing(t);setModal('transaction')}} onDelete={()=>deleteTransaction(t)}/>)}</div>:<Empty text="belum ada transaksi di bulan ini"/>}</section><section className="panel"><SectionHeading title="Budget overview" sub="pantau batas pengeluaranmu" action={<button className="text-action" onClick={()=>setPage('budget')}>Manage <ChevronRight size={15}/></button>}/>{currentBudget.length?currentBudget.slice(0,4).map(b=>{const used=monthTx.filter(t=>t.type==='expense'&&t.category===b.category).reduce((s,t)=>s+t.amount,0);const pct=Math.min(100,used/b.limit*100);return <div className="budget-line" key={b.id}><div className="budget-meta"><b>{b.category}</b><span>{money(used)} <i>/ {money(b.limit)}</i></span></div><div className="progress"><span style={{width:`${pct}%`}} className={pct>90?'danger':''}/></div></div>}):<div className="empty-budget"><div className="empty-illustration"><PieChart size={26}/></div><b>Give your money a plan</b><p>buat budget supaya pengeluaran lebih terarah.</p><button className="soft-button" onClick={()=>setPage('budget')}>Create a budget <Plus size={15}/></button></div>}</section></div>
 <div className="panel goal-strip"><div className="goal-strip-icon"><Target size={22}/></div><div className="goal-strip-copy"><b>{goals.length?`${goals.length} active saving goal${goals.length>1?'s':''}`:'Start a little saving habit'}</b><p>{goals.length?'keep your progress moving, one step at a time.':'set a target and make your future plans happen.'}</p></div><button className="soft-button" onClick={()=>setPage('goals')}>View goals <ChevronRight size={15}/></button></div>
 </>;
}
function FeatureGrid({setPage,openAdd}) {
 const [showAll,setShowAll]=useState(false);
 const items=[
  {label:'Transaksi',icon:ArrowLeftRight,tone:'mint',action:openAdd},
  {label:'Wallet',icon:Wallet,tone:'blue',action:()=>setPage('wallets')},
  {label:'Insights',icon:PieChart,tone:'purple',action:()=>setPage('insights')},
  {label:'Budget',icon:Target,tone:'pink',action:()=>setPage('budget')},
  {label:'Pemasukan Rutin',icon:ArrowDownLeft,tone:'green',action:()=>setPage('fixed-income')},
  {label:'Pengeluaran Rutin',icon:Repeat,tone:'orange',action:()=>setPage('fixed-expense')},
  {label:'Patungan',icon:Users,tone:'cyan',action:()=>setPage('split')},
  {label:'Target',icon:Goal,tone:'yellow',action:()=>setPage('goals')},
  {label:'Riwayat Bulanan',icon:CalendarDays,tone:'blue',action:()=>setPage('history')},
  {label:'MINTA AI',icon:Bot,tone:'purple',action:()=>setPage('ai')}
 ];
 return <section className="feature-card"><div className="feature-heading"><div><b>Fitur MINTA</b><small>akses cepat ke kebutuhan keuanganmu</small></div><button onClick={()=>setShowAll(v=>!v)}>{showAll?'Tutup':'Lihat semua'} <ChevronRight size={14} className={showAll?'rotate':''}/></button></div><div className="feature-grid">{items.slice(0,showAll?items.length:8).map(item=><button type="button" className="feature-item" key={item.label} onClick={item.action}><span className={`feature-icon ${item.tone}`}><item.icon size={21}/></span><span>{item.label}</span></button>)}</div></section>;
}

function TransactionRow({t,wallets,onEdit,onDelete}){const income=t.type==='income';return <div className="transaction-row"><div className={`tx-icon ${income?'tx-income':'tx-expense'}`}>{income?<ArrowDownLeft size={18}/>:<ArrowUpRight size={18}/>}</div><div className="tx-main"><b>{t.note||t.category}</b><small>{t.category} · {wallets.find(w=>w.id===t.walletId)?.name||'Wallet'} · {new Date(`${t.date}T00:00:00`).toLocaleDateString('id-ID',{day:'numeric',month:'short'})}</small></div><div className={`tx-amount ${income?'positive':''}`}>{income?'+':'−'}{money(t.amount)}</div><div className="row-actions"><button onClick={onEdit} title="Edit"><Pencil size={14}/></button><button onClick={onDelete} title="Delete"><Trash2 size={14}/></button></div></div>}
function Empty({text}){return <div className="empty-state"><div className="empty-illustration"><ReceiptText size={24}/></div><p>{text}</p></div>}
function ActivityPage({filteredTransactions,search,setSearch,filterType,setFilterType,wallets,setEditing,setModal,deleteTransaction,openAdd,setPage}){return <><div className="page-intro"><p>all your money moves, in one place.</p><div className="intro-actions"><button className="soft-button" onClick={()=>setPage('fixed-income')}><ArrowDownLeft size={15}/> Pemasukan Pasti</button><button className="soft-button" onClick={()=>setPage('fixed-expense')}><Repeat size={15}/> Pengeluaran Pasti</button><button className="soft-button" onClick={()=>setPage('split')}><Users size={15}/> Patungan</button><button className="add-button" onClick={openAdd}><Plus size={17}/> Add transaction</button></div></div><div className="panel"><div className="activity-tools"><div className="search-box"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="search transactions..."/></div><div className="filter-pills">{['all','expense','income'].map(f=><button key={f} className={filterType===f?'selected':''} onClick={()=>setFilterType(f)}>{f==='all'?'All':f==='expense'?'Expenses':'Income'}</button>)}</div></div>{filteredTransactions.length?<div className="transaction-list">{filteredTransactions.map(t=><TransactionRow key={t.id} t={t} wallets={wallets} onEdit={()=>{setEditing(t);setModal('transaction')}} onDelete={()=>deleteTransaction(t)}/>)}</div>:<Empty text="transaksi belum ditemukan"/>}</div></>}
function InsightsPage({month,changeMonth,income,expense,expenseByCategory,transactions,accountStart,setPage}){const data=Array.from({length:6},(_,i)=>{const d=new Date(`${month}-01T00:00:00`);d.setMonth(d.getMonth()-(5-i));const k=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;const tx=k>=accountStart.slice(0,7)?transactions.filter(t=>t.date?.startsWith(k)):[];return {month:k>=accountStart.slice(0,7)?d.toLocaleDateString('id-ID',{month:'short'}):'',income:tx.filter(t=>t.type==='income').reduce((s,t)=>s+t.amount,0),expense:tx.filter(t=>t.type==='expense').reduce((s,t)=>s+t.amount,0)}});return <><div className="page-intro"><p>understand where your money goes.</p><div className="intro-actions"><button className="soft-button" onClick={()=>setPage('history')}><CalendarDays size={15}/> Monthly history</button><MonthControl month={month} changeMonth={changeMonth}/></div></div><div className="stats-grid"><StatCard label="Income" value={income} icon={TrendingUp} tone="income"/><StatCard label="Expenses" value={expense} icon={TrendingDown} tone="expense"/><StatCard label="Net cash flow" value={income-expense} icon={ArrowLeftRight} tone="violet"/></div><div className="two-col insights-grid"><section className="panel chart-panel"><SectionHeading title="Cash flow" sub="income vs expenses · last 6 months"/><div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><BarChart data={data} barGap={7}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--line)"/><XAxis dataKey="month" axisLine={false} tickLine={false} tick={{fill:'var(--muted)',fontSize:11}}/><YAxis hide/><Tooltip formatter={v=>money(v)} contentStyle={{borderRadius:12,border:'1px solid var(--line)',background:'var(--panel)',fontSize:12}}/><Bar dataKey="income" fill="#65c79f" radius={[5,5,0,0]}/><Bar dataKey="expense" fill="#e9a8bb" radius={[5,5,0,0]}/></BarChart></ResponsiveContainer></div><div className="chart-legend"><span><i className="legend-income"/> Income</span><span><i className="legend-expense"/> Expenses</span></div></section><section className="panel chart-panel"><SectionHeading title="Spending by category" sub="where you spent this month"/>{expenseByCategory.length?<><div className="donut-wrap"><ResponsiveContainer width="100%" height="100%"><RePieChart><Pie data={expenseByCategory.slice(0,8)} dataKey="value" nameKey="name" innerRadius={60} outerRadius={88} paddingAngle={3}>{expenseByCategory.slice(0,8).map((e,i)=><Cell key={e.name} fill={palette[i%palette.length]}/>)}</Pie><Tooltip formatter={v=>money(v)}/></RePieChart></ResponsiveContainer><div className="donut-center"><b>{money(expense)}</b><small>Total spent</small></div></div><div className="category-legend">{expenseByCategory.slice(0,5).map((e,i)=><div key={e.name}><span><i style={{background:palette[i%palette.length]}}/>{e.name}</span><b>{money(e.value)}</b></div>)}</div></>:<Empty text="belum ada data pengeluaran"/>}</section></div><div className="panel insight-tip"><div className="tip-icon"><Lightbulb size={20}/></div><div><b>Little money insight</b><p>{expense>income&&income>0?'pengeluaranmu lebih besar dari pemasukan bulan ini. coba cek kategori yang bisa dikurangi.':expense===0?'mulai catat transaksi agar MINTA bisa bantu membaca pola keuanganmu.':'pantau pengeluaran secara rutin agar target keuanganmu tetap on track.'}</p></div></div></>}
function GoalsPage({goals,setModal,setEditing,contribute}){return <><div className="page-intro"><p>little by little, you’re getting there.</p><button className="add-button" onClick={()=>{setEditing(null);setModal('goal')}}><Plus size={17}/> New goal</button></div>{goals.length?<div className="goals-grid">{goals.map(g=>{const pct=Math.min(100,Math.round(g.saved/g.target*100));return <div className="panel goal-card" key={g.id}><div className="goal-card-top"><div className="goal-symbol"><Target size={21}/></div><button className="icon-button small" onClick={()=>{setEditing(g);setModal('goal')}}><Pencil size={15}/></button></div><h3>{g.name}</h3><p>{g.deadline?`target ${new Date(`${g.deadline}T00:00:00`).toLocaleDateString('id-ID',{day:'numeric',month:'long',year:'numeric'})}`:'no deadline'}</p><div className="goal-numbers"><b>{money(g.saved)}</b><span>of {money(g.target)}</span></div><div className="progress goal-progress"><span style={{width:`${pct}%`}}/></div><div className="goal-bottom"><b>{pct}% completed</b><button className="soft-button" onClick={()=>contribute(g)}>Add savings <Plus size={14}/></button></div></div>})}</div>:<div className="panel empty-large"><div className="empty-illustration"><Target size={28}/></div><h3>Dream it. Save for it.</h3><p>buat target tabungan pertamamu dan mulai kumpulkan sedikit demi sedikit.</p><button className="add-button" onClick={()=>setModal('goal')}><Plus size={17}/> Create saving goal</button></div>}</>}
function AIPage({aiMessages,aiInput,setAiInput,sendAI,online,totalBalance,monthTx,month,applyAllocation}){
 const [amount,setAmount]=useState(''); const [days,setDays]=useState('7'); const [mode,setMode]=useState('balanced'); const [whatIfSaving,setWhatIfSaving]=useState(150000);

 const plan=useMemo(()=>createAllocation(Number(amount)||0,Number(days)||1,mode),[amount,days,mode]);
 const simulated=useMemo(()=>{const total=Number(amount)||0;const saving=Math.min(total,Math.max(0,Number(whatIfSaving)||0));return {saving,remaining:total-saving,daily:(total-saving)/Math.max(1,Number(days)||1)}},[amount,days,whatIfSaving]);
 const presets=['uangku cukup sampai akhir bulan nggak?','kategori apa yang paling boros?','berapa batas pengeluaran hari ini?','bantu aku bikin budget'];
 return <div className="ai-page-stack">
  <div className="ai-welcome"><div className="ai-orb"><Sparkles size={25}/></div><div><h2>money questions? <span>i got you.</span></h2><p>MINTA Intelligence membaca catatan keuanganmu dan menghitung rekomendasi secara lokal.</p></div><div className="ai-status"><span/>{online?'local intelligence · ready':'offline · tetap bisa digunakan'}</div></div>
  <section className="panel allocation-panel"><div className="section-heading"><div><h2>Smart Money Allocation</h2><p>baru menerima uang? atur pembagiannya bareng MINTA.</p></div><span className="ai-feature-icon"><Sparkles size={18}/></span></div>
   <div className="allocation-inputs"><label>Uang yang baru diterima<div className="allocation-money"><span>Rp</span><input type="number" min="0" value={amount} onChange={e=>{setAmount(e.target.value);setWhatIfSaving(Math.min(Number(e.target.value)||0,150000))}} placeholder="contoh: 1000000"/></div></label><label>Harus cukup sampai<select value={days} onChange={e=>setDays(e.target.value)}><option value="7">7 hari</option><option value="14">14 hari</option><option value="21">21 hari</option><option value="30">30 hari</option><option value="31">31 hari</option></select></label></div>
   <div className="allocation-modes">{[{id:'balanced',label:'Balanced'},{id:'needs',label:'Needs first'},{id:'saving',label:'Saving focus'}].map(m=><button type="button" key={m.id} className={mode===m.id?'selected':''} onClick={()=>setMode(m.id)}>{m.label}</button>)}</div>
   {Number(amount)>0&&<><div className="allocation-summary"><div><small>REKOMENDASI PEMBAGIAN</small><strong>{money(plan.total)}</strong><span>rata-rata {money(plan.daily)} per hari</span></div><div className="allocation-bars">{plan.items.map(item=><div className="allocation-item" key={item.label}><div><span>{item.label}</span><b>{money(item.value)}</b></div><div className="progress"><span style={{width:`${item.percent}%`,background:item.color}}/></div></div>)}</div></div><button className="add-button allocation-apply" onClick={()=>applyAllocation(plan.items)}>Terapkan budget kategori <Check size={15}/></button></>}
   {!Number(amount)&&<p className="allocation-empty">Masukkan nominal uang yang baru kamu terima untuk melihat saran pembagian.</p>}
  </section>
  <section className="panel whatif-panel"><div className="section-heading"><div><h2>What If Simulation</h2><p>ubah target tabungan dan lihat dampaknya tanpa mengubah data asli.</p></div><span className="ai-feature-icon"><Calculator size={18}/></span></div>
   <label className="whatif-control">Kalau aku mau menabung <strong>{money(simulated.saving)}</strong><input type="range" min="0" max={Math.max(100000,Number(amount)||1000000)} step="25000" value={Math.min(simulated.saving,Math.max(100000,Number(amount)||1000000))} onChange={e=>setWhatIfSaving(Number(e.target.value))}/></label>
   <div className="whatif-results"><div><small>UNTUK KEBUTUHAN LAIN</small><b>{money(simulated.remaining)}</b></div><div><small>BATAS RATA-RATA / HARI</small><b>{money(simulated.daily)}</b></div></div>
   <p className="whatif-note">Simulasi ini tidak mengubah saldo, transaksi, atau budget. Isi nominal uang di Smart Money Allocation untuk simulasi yang lebih relevan.</p>
  </section>
  <section className="panel ai-chat"><div className="section-heading"><div><h2>Tanya MINTA</h2><p>jawaban berdasarkan data yang tersimpan di perangkat.</p></div><span className="local-tag"><span/> tanpa API</span></div><div className="chat-messages">{aiMessages.map((m,i)=><div key={i} className={`chat-bubble ${m.role}`}>{m.role==='assistant'&&<div className="chat-avatar"><Bot size={15}/></div>}<p>{m.text}</p></div>)}</div><div className="chat-suggestions">{presets.map(s=><button key={s} onClick={()=>setAiInput(s)}>{s}</button>)}</div><form className="chat-input" onSubmit={e=>{e.preventDefault();sendAI()}}><input value={aiInput} onChange={e=>setAiInput(e.target.value)} placeholder="tulis pertanyaanmu di sini..."/><button type="submit" disabled={!aiInput.trim()}><Send size={17}/></button></form><small className="ai-disclaimer">Perhitungan berdasarkan catatan yang tersedia. Pastikan kebutuhan wajib dan tagihan sudah dicatat.</small></section>
 </div>
}
function WalletsPage({wallets,setModal,setEditing,transactions}){return <><div className="page-intro"><p>all your accounts, one clear view.</p><button className="add-button" onClick={()=>{setEditing(null);setModal('wallet')}}><Plus size={17}/> Add wallet</button></div><div className="wallet-grid">{wallets.map((w,i)=><div className={`wallet-card wallet-${i%3}`} key={w.id}><div className="wallet-card-head"><div className="wallet-symbol"><Wallet size={20}/></div><button className="wallet-edit" onClick={()=>{setEditing(w);setModal('wallet')}}><Pencil size={15}/></button></div><span>{w.type==='cash'?'CASH':w.type==='bank'?'BANK ACCOUNT':w.type==='ewallet'?'E-WALLET':'ACCOUNT'}</span><h3>{w.name}</h3><strong>{money(w.balance)}</strong><small>{transactions.filter(t=>t.walletId===w.id).length} transactions recorded</small></div>)}</div>{!wallets.length&&<Empty text="belum ada wallet"/>}</>}
function BudgetPage({budgets,month,changeMonth,monthTx,setModal}){return <><div className="page-intro"><p>set limits that work for your lifestyle.</p><div className="intro-actions"><MonthControl month={month} changeMonth={changeMonth}/><button className="add-button" onClick={()=>setModal('budget')}><Plus size={17}/> Add budget</button></div></div>{budgets.filter(b=>b.month===month).length?<div className="budget-grid">{budgets.filter(b=>b.month===month).map(b=>{const used=monthTx.filter(t=>t.type==='expense'&&t.category===b.category).reduce((s,t)=>s+t.amount,0);const pct=Math.min(100,used/b.limit*100);return <div className="panel budget-card" key={b.id}><div className="budget-card-head"><div className="category-dot"/><b>{b.category}</b><span className="budget-pct">{Math.round(pct)}%</span></div><div className="budget-card-numbers"><strong>{money(used)}</strong><span>of {money(b.limit)}</span></div><div className="progress"><span className={pct>90?'danger':''} style={{width:`${pct}%`}}/></div><small>{b.limit-used>=0?`${money(b.limit-used)} left to spend`:`over by ${money(used-b.limit)}`}</small></div>})}</div>:<div className="panel empty-large"><div className="empty-illustration"><PieChart size={28}/></div><h3>Give every rupiah a purpose.</h3><p>buat budget per kategori supaya kamu tahu batas pengeluaran yang aman.</p><button className="add-button" onClick={()=>setModal('budget')}><Plus size={17}/> Create budget</button></div>}</>}
function HistoryPage({transactions,month,changeMonth,setMonth,monthList,setPage}){const selected=transactions.filter(t=>t.date?.startsWith(month));const inc=selected.filter(t=>t.type==='income').reduce((s,t)=>s+t.amount,0);const exp=selected.filter(t=>t.type==='expense').reduce((s,t)=>s+t.amount,0);const groups=categories.map(c=>({name:c,value:selected.filter(t=>t.type==='expense'&&t.category===c).reduce((s,t)=>s+t.amount,0)})).filter(c=>c.value).sort((a,b)=>b.value-a.value);return <><div className="page-intro"><p>your money story, month by month.</p><MonthControl month={month} changeMonth={changeMonth}/></div><div className="history-summary"><div><span>INCOME</span><b className="positive">{money(inc)}</b></div><div><span>EXPENSES</span><b className="negative">{money(exp)}</b></div><div><span>NET CASH FLOW</span><b>{money(inc-exp)}</b></div></div><div className="two-col"><section className="panel"><SectionHeading title="Monthly archive" sub="pilih bulan untuk melihat detail"/><div className="archive-list">{monthList.map(k=>{const tx=transactions.filter(t=>t.date?.startsWith(k));const total=tx.filter(t=>t.type==='expense').reduce((s,t)=>s+t.amount,0);return <button key={k} className={`archive-item ${month===k?'chosen':''}`} onClick={()=>setMonth(k)}><div className="archive-icon"><CalendarDays size={17}/></div><div><b>{monthLabel(k)}</b><small>{tx.length} transactions</small></div><strong>{money(total)}</strong><ChevronRight size={16}/></button>})}</div></section><section className="panel"><SectionHeading title={monthLabel(month)} sub="expense breakdown"/>{groups.length?groups.slice(0,8).map(g=><div className="history-category" key={g.name}><span>{g.name}</span><b>{money(g.value)}</b></div>):<Empty text="belum ada transaksi pada bulan ini"/>}<button className="soft-button full-button" onClick={()=>setPage('activity')}>Open all transactions <ChevronRight size={15}/></button></section></div><section className="panel history-transactions"><SectionHeading title="Transactions in this month" sub={`${selected.length} records found`}/>{selected.length?selected.sort((a,b)=>b.date.localeCompare(a.date)).slice(0,12).map(t=><div className="history-tx" key={t.id}><div><b>{t.note||t.category}</b><small>{t.category} · {new Date(`${t.date}T00:00:00`).toLocaleDateString('id-ID',{day:'numeric',month:'short',year:'numeric'})}</small></div><strong className={t.type==='income'?'positive':'negative'}>{t.type==='income'?'+':'−'}{money(t.amount)}</strong></div>):<Empty text="belum ada transaksi"/>}</section></>}
function SplitBillPage(){
  const [total,setTotal]=useState(''); const [people,setPeople]=useState('2'); const [name,setName]=useState('');
  const [qris,setQris]=useState(null); const [qrisUrl,setQrisUrl]=useState(''); const [qrisName,setQrisName]=useState(''); const [qrisReady,setQrisReady]=useState(false);
  const amount=Number(total)||0; const count=Math.max(1,Math.floor(Number(people)||1)); const each=amount/count; const remainder=amount%count;
  useEffect(()=>{let url;db.qris.get('default').then(async item=>{if(item?.blob){url=URL.createObjectURL(item.blob);setQrisUrl(url);setQrisName(item.name||'QRIS tersimpan');setQrisReady(true)}});return()=>{if(url)URL.revokeObjectURL(url)}},[]);
  const saveQris=async(file)=>{if(!file)return;if(!file.type.startsWith('image/'))return alert('pilih file gambar QRIS ya');const blob=file.slice(0,file.size,file.type);await db.qris.put({id:'default',blob,name:file.name,updatedAt:Date.now()});if(qrisUrl)URL.revokeObjectURL(qrisUrl);setQris(file);setQrisUrl(URL.createObjectURL(blob));setQrisName(file.name);setQrisReady(true)};
  const shareText=`Patungan${name?` · ${name}`:''}\nTotal tagihan: ${money(amount)}\nJumlah orang: ${count}\nPer orang: ${money(Math.floor(each))}${remainder?`\nSisa pembulatan: ${money(remainder)}`:''}\n\nTerima kasih!`;
  const shareWhatsApp=async()=>{if(!amount)return;let file=qris;if(!file&&qrisReady){const item=await db.qris.get('default');if(item?.blob)file=new File([item.blob],item.name||'qris.png',{type:item.blob.type||'image/png'})}if(file&&navigator.share&&navigator.canShare){try{if(navigator.canShare({files:[file]})){await navigator.share({title:'Patungan MINTA',text:shareText,files:[file]});return}}catch(e){if(e.name==='AbortError')return}}window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`,'_blank','noopener,noreferrer');if(file)alert('WhatsApp terbuka dengan rincian patungan. lampirkan gambar QRIS secara manual jika belum ikut terkirim.');};
  return <div className="split-layout"><section className="panel split-form"><div className="split-heading-icon"><Users size={22}/></div><SectionHeading title="Hitung patungan" sub="masukkan total tagihan dan jumlah orang."/><label className="split-label">Nama patungan <span>(opsional)</span><input value={name} onChange={e=>setName(e.target.value)} placeholder="contoh: makan bareng"/></label><label className="split-label">Total tagihan<div className="split-money-input"><span>Rp</span><input inputMode="numeric" type="number" min="0" value={total} onChange={e=>setTotal(e.target.value)} placeholder="0"/></div></label><label className="split-label">Jumlah orang<div className="people-stepper"><button type="button" onClick={()=>setPeople(String(Math.max(1,count-1)))} aria-label="Kurangi orang">−</button><input type="number" min="1" step="1" value={people} onChange={e=>setPeople(e.target.value)} /><button type="button" onClick={()=>setPeople(String(count+1))} aria-label="Tambah orang">+</button></div></label><div className="qris-uploader"><div className="qris-title"><ImagePlus size={17}/><b>QRIS pembayaran</b></div>{qrisUrl?<div className="qris-preview"><img src={qrisUrl} alt="QRIS pembayaran"/><div><b>{qrisName}</b><small>tersimpan di perangkat dan bisa dipakai lagi</small></div></div>:<p>upload gambar QRIS agar mudah dibagikan saat patungan.</p>}<label className="soft-button qris-upload"><Upload size={15}/>{qrisReady?'Ganti QRIS':'Upload QRIS'}<input type="file" accept="image/*" onChange={e=>saveQris(e.target.files?.[0])}/></label></div></section><section className="split-result"><span className="split-kicker"><Calculator size={14}/> HASIL PATUNGAN</span><p>masing-masing bayar</p><strong>{money(Math.floor(each))}</strong><div className="split-result-meta"><span>{count} orang</span><span>Total {money(amount)}</span></div>{remainder>0&&<small>Sisa {money(remainder)} karena pembagian tidak genap.</small>}<button className="split-copy" onClick={shareWhatsApp} disabled={!amount}><Send size={16}/> Bagikan ke WhatsApp</button></section><div className="split-note"><Lightbulb size={17}/><p>rincian tagihan akan dibagikan ke WhatsApp. QRIS ikut dibagikan jika browser mendukung berbagi file; jika tidak, lampirkan QRIS secara manual.</p></div></div>
}

function RecurringPage({type,schedules,wallets,onSave,onToggle,onDelete,onConfirm}){
  const income=type==='income'; const [name,setName]=useState(''); const [amount,setAmount]=useState(''); const [category,setCategory]=useState(income?'Allowance':'Bills'); const [frequency,setFrequency]=useState('monthly'); const [nextDate,setNextDate]=useState(today()); const [dayOfWeek,setDayOfWeek]=useState('1'); const [dayOfMonth,setDayOfMonth]=useState('1'); const [walletId,setWalletId]=useState(String(wallets[0]?.id||'')); const [confirmFirst,setConfirmFirst]=useState(false);
  const submit=e=>{e.preventDefault();if(!wallets.length){alert('buat wallet terlebih dahulu ya');return}onSave({name,amount,category,frequency,nextDate,dayOfWeek,dayOfMonth,walletId,confirmFirst});setName('');setAmount('');setNextDate(today())};
  return <div className="recurring-layout"><section className="panel recurring-form"><div className="split-heading-icon">{income?<ArrowDownLeft size={22}/>:<CalendarClock size={22}/>}</div><SectionHeading title={income?'Atur pemasukan rutin':'Atur pengeluaran rutin'} sub={income?'jadwalkan uang saku, gaji, atau pemasukan yang kamu terima berkala.':'jadwalkan tagihan, kos, cicilan, atau pengeluaran berkala.'}/><form onSubmit={submit} className="modal-form"><label>Nama jadwal<input required value={name} onChange={e=>setName(e.target.value)} placeholder={income?'contoh: uang saku bulanan':'contoh: bayar kos'}/></label><label>Nominal<div className="amount-input"><span>Rp</span><input required min="1" type="number" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0"/></div></label><label>Kategori<select value={category} onChange={e=>setCategory(e.target.value)}>{(income?incomeCategories:categories).map(c=><option key={c}>{c}</option>)}</select></label><label>Frekuensi<select value={frequency} onChange={e=>setFrequency(e.target.value)}><option value="daily">Setiap hari</option><option value="weekly">Setiap minggu</option><option value="monthly">Setiap bulan</option></select></label>{frequency==='weekly'&&<label>Hari pemasukan/pengeluaran<select value={dayOfWeek} onChange={e=>setDayOfWeek(e.target.value)}>{['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'].map((d,i)=><option key={d} value={i}>{d}</option>)}</select></label>}{frequency==='monthly'&&<label>Tanggal setiap bulan<input type="number" min="1" max="31" value={dayOfMonth} onChange={e=>setDayOfMonth(e.target.value)}/><small className="form-hint">jika tanggal tidak tersedia pada bulan tersebut, jadwal berjalan di hari terakhir bulan.</small></label>}<label>Mulai tanggal<input required type="date" value={nextDate} onChange={e=>setNextDate(e.target.value)}/></label><label>Masuk ke wallet<select required value={walletId} onChange={e=>setWalletId(e.target.value)}>{wallets.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label><label className="recurring-check"><input type="checkbox" checked={confirmFirst} onChange={e=>setConfirmFirst(e.target.checked)}/> minta konfirmasi sebelum mencatat transaksi</label><button className="add-button" type="submit"><Plus size={16}/> Simpan jadwal</button></form></section><section className="panel recurring-list"><SectionHeading title={income?'Daftar pemasukan pasti':'Daftar pengeluaran pasti'} sub="jadwal ini terpisah dari transaksi harian."/>{schedules.length?schedules.map(item=><div className="recurring-item" key={item.id}><div className="recurring-item-icon">{income?<ArrowDownLeft size={18}/>:<Repeat size={18}/>}</div><div className="recurring-item-main"><b>{item.name}</b><small>{item.frequency==='daily'?'Setiap hari':item.frequency==='weekly'?`Setiap minggu · ${['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'][item.dayOfWeek]}`:`Setiap bulan · tanggal ${item.dayOfMonth}`} · mulai {item.nextDate}</small><strong className={income?'positive':'negative'}>{money(item.amount)}</strong>{(item.pendingDates||[]).length>0&&<small className="pending-note">{item.pendingDates.length} jadwal menunggu konfirmasi</small>}</div><div className="recurring-actions">{(item.pendingDates||[]).length>0&&<button className="soft-button" onClick={()=>onConfirm(item)}>Catat</button>}<button className="soft-button" onClick={()=>onToggle(item)}>{item.active?'Jeda':'Aktifkan'}</button><button className="icon-button" onClick={()=>onDelete(item)} aria-label="Hapus jadwal"><Trash2 size={16}/></button></div></div>):<Empty text={income?'belum ada pemasukan rutin. tambah jadwal uang saku di atas.':'belum ada pengeluaran rutin. tambah jadwal tagihan di atas.'}/>}</section><div className="split-note"><Lightbulb size={17}/><p>jadwal otomatis akan dicatat saat aplikasi dibuka pada atau setelah tanggal jatuh tempo. jika aplikasi offline/tertutup, jadwal yang terlewat akan diproses saat dibuka kembali. MINTA tidak mendeteksi transfer bank secara langsung.</p></div></div>
}

function SettingsPage({dark,setDark,exportCsv,online,syncLabel,authUser,authMode,onUpgrade,onSignOut}){return <div className="settings-layout"><section className="panel settings-panel"><SectionHeading title="Account" sub="your MINTA identity and data access."/><div className="setting-row"><div className="setting-icon"><ShieldCheck size={18}/></div><div><b>{authMode==='guest-local'?'Guest · local device':authMode==='guest-cloud'?'Guest · cloud session':authUser?.email||'Signed-in account'}</b><small>{authMode==='guest-local'?'data tersimpan di perangkat ini':authMode==='guest-cloud'?'guest session Supabase aktif':'akun terhubung'}</small></div>{authMode==='guest-local'||authMode==='guest-cloud'?<button className="soft-button" onClick={onUpgrade}>Upgrade account</button>:<button className="soft-button" onClick={onSignOut}>Sign out</button>}</div></section><section className="panel settings-panel"><SectionHeading title="Appearance" sub="make MINTA feel like yours."/><div className="setting-row"><div className="setting-icon"><Moon size={18}/></div><div><b>Dark mode</b><small>switch between light and dark themes</small></div><button className={`toggle ${dark?'on':''}`} onClick={()=>setDark(!dark)}><i/></button></div></section><section className="panel settings-panel"><SectionHeading title="Your data" sub="your financial data stays in your control."/><div className="setting-row"><div className="setting-icon"><Download size={18}/></div><div><b>Export transactions</b><small>download your transaction history as CSV</small></div><button className="soft-button" onClick={exportCsv}>Export <Download size={14}/></button></div><div className="setting-row"><div className="setting-icon"><ShieldCheck size={18}/></div><div><b>Offline-first storage</b><small>transactions are saved on this device</small></div><span className="status-text">{online?'Active':'Offline'}</span></div><div className="setting-row"><div className="setting-icon"><ArrowLeftRight size={18}/></div><div><b>Cloud sync</b><small>{syncLabel||'configure Supabase to enable account sync'}</small></div><span className="status-text">{online?'Ready':'Paused'}</span></div></section><section className="panel settings-panel"><SectionHeading title="About MINTA"/><div className="about-brand"><div className="brand-mark"><img src="/minta-logo.png" alt="" /></div><div><b>MINTA v1.0</b><small>make your money make sense.</small></div></div><p className="about-copy">MINTA is a personal finance companion designed to help you understand your money, build healthier habits, and make more intentional decisions.</p></section></div>}
function Modal({type,editing,wallets,onClose,onSave}){const isTx=type==='transaction';const [form,setForm]=useState(()=>type==='transaction'?{type:editing?.type||'expense',amount:editing?.amount||'',category:editing?.category||'Food & Drink',date:editing?.date||today(),note:editing?.note||'',walletId:editing?.walletId||wallets[0]?.id||1}:type==='wallet'?{name:editing?.name||'',type:editing?.type||'bank',balance:editing?.balance||0}:type==='budget'?{category:'Food & Drink',limit:''}:{name:editing?.name||'',target:editing?.target||'',saved:editing?.saved||0,deadline:editing?.deadline||''});const update=(k,v)=>setForm(f=>({...f,[k]:v}));const submit=e=>{e.preventDefault();onSave(form)};const title={transaction:editing?'Edit transaction':'Add transaction',wallet:editing?'Edit wallet':'Add new wallet',budget:'Create a budget',goal:editing?'Edit saving goal':'New saving goal'}[type];return <motion.div className="modal-backdrop" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} onMouseDown={e=>e.target===e.currentTarget&&onClose()}><motion.div className="modal-card" initial={{opacity:0,y:20,scale:.98}} animate={{opacity:1,y:0,scale:1}} exit={{opacity:0,y:12,scale:.98}} transition={{duration:.2}}><div className="modal-head"><div><span className="eyebrow">MINTA · YOUR MONEY, YOUR WAY</span><h2>{title}</h2></div><button className="icon-button" onClick={onClose}><X size={19}/></button></div><form onSubmit={submit} className="modal-form">
{isTx&&<><div className="type-switch"><button type="button" className={form.type==='expense'?'active expense-active':''} onClick={()=>{update('type','expense');update('category','Food & Drink')}}>Expense</button><button type="button" className={form.type==='income'?'active income-active':''} onClick={()=>{update('type','income');update('category','Salary')}}>Income</button></div><label>Amount<div className="amount-input"><span>Rp</span><input autoFocus type="number" min="1" required value={form.amount} onChange={e=>update('amount',e.target.value)} placeholder="0"/></div></label><label>Category<select value={form.category} onChange={e=>update('category',e.target.value)}>{(form.type==='expense'?categories:incomeCategories).map(c=><option key={c}>{c}</option>)}</select></label><div className="form-two"><label>Date<input type="date" required value={form.date} onChange={e=>update('date',e.target.value)}/></label><label>Wallet<select value={form.walletId} onChange={e=>update('walletId',e.target.value)}>{wallets.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label></div><label>Note <span className="optional">(optional)</span><input value={form.note} onChange={e=>update('note',e.target.value)} placeholder="what was it for?"/></label></>}
{type==='wallet'&&<><label>Wallet name<input required value={form.name} onChange={e=>update('name',e.target.value)} placeholder="e.g. BCA, Cash, GoPay"/></label><label>Wallet type<select value={form.type} onChange={e=>update('type',e.target.value)}><option value="cash">Cash</option><option value="bank">Bank account</option><option value="ewallet">E-wallet</option><option value="other">Other</option></select></label><label>Current balance<div className="amount-input"><span>Rp</span><input type="number" required value={form.balance} onChange={e=>update('balance',e.target.value)}/></div></label></>}
{type==='budget'&&<><label>Category<select value={form.category} onChange={e=>update('category',e.target.value)}>{categories.map(c=><option key={c}>{c}</option>)}</select></label><label>Monthly limit<div className="amount-input"><span>Rp</span><input type="number" min="1" required value={form.limit} onChange={e=>update('limit',e.target.value)} placeholder="0"/></div></label><p className="form-hint">budget akan diterapkan untuk bulan yang sedang kamu pilih.</p></>}
{type==='goal'&&<><label>Goal name<input required value={form.name} onChange={e=>update('name',e.target.value)} placeholder="e.g. New laptop"/></label><div className="form-two"><label>Target amount<div className="amount-input"><span>Rp</span><input type="number" min="1" required value={form.target} onChange={e=>update('target',e.target.value)}/></div></label><label>Already saved<div className="amount-input"><span>Rp</span><input type="number" min="0" value={form.saved} onChange={e=>update('saved',e.target.value)}/></div></label></div><label>Target date <span className="optional">(optional)</span><input type="date" value={form.deadline} onChange={e=>update('deadline',e.target.value)}/></label></>}
<div className="modal-actions"><button type="button" className="cancel-button" onClick={onClose}>Cancel</button><button type="submit" className="add-button"><Check size={16}/>{editing?'Save changes':'Save'}</button></div></form></motion.div></motion.div>}

export default App;
