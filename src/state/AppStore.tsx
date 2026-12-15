/**
 * Central app state.
 *
 * OFFLINE-FIRST: every change is saved on the device immediately and marked
 * PENDING. It is uploaded automatically — a moment after the change, when the
 * connection comes back, when the app is opened, every few minutes, and (on
 * Android) in the background — so nothing is lost without network.
 *
 * ACCESS: who you are comes from Google sign-in; what you may do comes from
 * the level the admin gave you (see domain/access.ts). The server enforces
 * the same rules.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';
import { ApiError, call, isAuthError, isOffline, type LoginResponse, type ProfileInput } from '../api/client';
import { buildSummaryRows, nameResolver } from '../api/summary';
import type { AvatarInfo } from '../components/ui';
import { applySyncResult, newerInventory, runSync, uploadedLocalRefs, type SyncReport } from '../api/sync';
import { PULL_EVERY_MS, PUSH_DELAY_MS, SPARC_API_URL } from '../config';
import { budgetUsage } from '../domain/budget';
import type { StockOperation } from '../domain/inventory';
import { permsFor, type Perms } from '../domain/access';
import { computeBalances, type Balances } from '../domain/ledger';
import { googleAuth } from '../google/auth';
import { localStamp, toDateStr, toTimeStr } from '../lib/dates';
import { newId } from '../lib/id';
import { formatINR } from '../lib/money';
import { isOnline, watchNetwork } from '../lib/network';
import { deleteReceipt } from '../receipts/receiptStore';
import {
  clearAll,
  defaultData,
  defaultSettings,
  loadData,
  loadSession,
  loadSettings,
  normaliseBudget,
  normaliseInventory,
  normaliseMember,
  normaliseOrg,
  forgetOtherServerData,
  removeOldVersionData,
  saveData,
  saveSession,
  saveSettings,
} from '../storage/db';
import {
  BUILT_IN_CATEGORIES,
  COMPANY_ID,
  SETTLEMENT_CATEGORY,
  type Budget,
  type GoogleSession,
  type Inventory,
  type InventoryItem,
  type LedgerData,
  type Member,
  type OrgInfo,
  type Settings,
  type Transaction,
} from '../types';

export type ExpenseDraft = Pick<
  Transaction,
  | 'paidById'
  | 'accountType'
  | 'bankDetails'
  | 'category'
  | 'description'
  | 'date'
  | 'time'
  | 'totalPaise'
  | 'sponsoredPaise'
  | 'splitType'
  | 'shares'
  | 'receipt'
>;

export type ItemInput = Omit<InventoryItem, 'createdAt' | 'updatedAt'>;
export type MemberPatch = Partial<Pick<Member, 'level' | 'adminUntil' | 'status'>>;

interface Store {
  ready: boolean;
  data: LedgerData;
  settings: Settings;
  session: GoogleSession | null;
  me: Member | null;
  meId: string;
  perms: Perms;
  online: boolean;
  /** The server session expired — sign in again to keep syncing (the app still works offline). */
  needsSignIn: boolean;
  balances: Balances;
  activeMembers: Member[];
  categories: string[];
  pendingCount: number;
  refusedCount: number;
  syncing: boolean;
  nameOf: (id: string) => string;
  memberById: (id: string) => Member | undefined;
  /** Name + emoji/photo for an avatar (works for the Company too). */
  avatarOf: (id: string) => AvatarInfo;

  saveExpense: (draft: ExpenseDraft, existingId?: string) => Transaction;
  voidTransaction: (id: string) => void;
  /** remainingPaise > 0 marks a part payment that leaves that much still owed. */
  recordSettlement: (fromId: string, toId: string, amountPaise: number, note?: string, remainingPaise?: number) => void;
  addCategory: (name: string) => string;
  removeCategory: (name: string) => void;
  updateSettings: (patch: Partial<Settings>) => void;

  signIn: (dev?: { email: string; name: string }) => Promise<void>;
  signOut: () => Promise<void>;
  join: (p: ProfileInput & { code: string }) => Promise<void>;
  updateProfile: (p: ProfileInput) => Promise<void>;
  syncNow: (opts?: { manual?: boolean }) => Promise<SyncReport | null>;

  setMember: (id: string, patch: MemberPatch) => Promise<void>;
  saveBudget: (b: Omit<Budget, 'id' | 'updatedAt'>, id?: string) => Promise<void>;
  setCompanyAccounts: (accounts: string[]) => Promise<void>;
  newOrgCode: () => Promise<void>;

  /** Inventory (Level 1). `opening` puts the stock of a new item on the shelf. */
  saveItem: (item: ItemInput, opening?: { id: string; qty: number; location: string }) => Promise<void>;
  /** Resolves with the reference, e.g. IN/00004. */
  postStock: (op: StockOperation) => Promise<string>;
  undoStock: (opId: string) => Promise<void>;
  setLocation: (name: string, remove?: boolean) => Promise<void>;
}

const Ctx = createContext<Store | null>(null);

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore must be used inside <AppStoreProvider>');
  return s;
}

export function AppStoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<LedgerData>(defaultData);
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const [session, setSession] = useState<GoogleSession | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [online, setOnline] = useState(true);
  const [authExpired, setAuthExpired] = useState(false);

  const dataRef = useRef(data);
  const settingsRef = useRef(settings);
  const sessionRef = useRef(session);
  const syncingRef = useRef(false);

  // --------------------------------------------------------------- persistence

  const commitData = useCallback((fn: (d: LedgerData) => LedgerData, persist = true) => {
    const next = fn(dataRef.current);
    dataRef.current = next;
    setData(next);
    if (persist) saveData(next).catch(() => undefined);
    return next;
  }, []);

  const commitSettings = useCallback((fn: (s: Settings) => Settings, persist = true) => {
    const next = fn(settingsRef.current);
    settingsRef.current = next;
    setSettings(next);
    if (persist) saveSettings(next).catch(() => undefined);
    return next;
  }, []);

  const commitSession = useCallback((s: GoogleSession | null) => {
    sessionRef.current = s;
    setSession(s);
    saveSession(s).catch(() => undefined);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      await removeOldVersionData();
      await forgetOtherServerData(SPARC_API_URL);
      const [d, s, sess] = await Promise.all([loadData(), loadSettings(), loadSession()]);
      if (!alive) return;
      commitData(() => d, false);
      commitSettings(() => s, false);
      sessionRef.current = sess;
      setSession(sess);
      setAuthExpired(!!sess && sess.apiTokenExpires < Date.now());
      setOnline(await isOnline());
      setReady(true);
      googleAuth.preload();
    })();
    return () => {
      alive = false;
    };
  }, [commitData, commitSettings]);

  // --------------------------------------------------------------- derived

  const me = data.me;
  const meId = me?.id ?? '';
  const perms = useMemo(() => permsFor(me), [me]);
  const nameOf = useMemo(() => nameResolver(data.members), [data.members]);
  const memberById = useCallback((id: string) => data.members.find((m) => m.id === id), [data.members]);
  const avatarOf = useCallback(
    (id: string): AvatarInfo => {
      const m = data.members.find((x) => x.id === id);
      return { id, name: nameOf(id), emoji: m?.emoji, photoUrl: m?.photoUrl };
    },
    [data.members, nameOf],
  );
  const activeMembers = useMemo(
    () =>
      data.members
        .filter((m) => m.status === 'ACTIVE')
        .sort((a, b) => (a.id === meId ? -1 : b.id === meId ? 1 : a.name.localeCompare(b.name))),
    [data.members, meId],
  );
  const balances = useMemo(() => computeBalances(data.transactions, activeMembers), [data.transactions, activeMembers]);
  const categories = useMemo(() => {
    const builtIn = BUILT_IN_CATEGORIES as readonly string[];
    const lower = new Set(builtIn.map((c) => c.toLowerCase()));
    const custom = data.categories.filter((c) => c.active && !lower.has(c.name.toLowerCase())).map((c) => c.name);
    return [...builtIn, ...custom];
  }, [data.categories]);
  const pendingCount = useMemo(() => data.transactions.filter((t) => t.syncStatus === 'PENDING').length, [data.transactions]);
  const refusedCount = useMemo(() => data.transactions.filter((t) => t.syncError).length, [data.transactions]);

  const requireSession = useCallback((): GoogleSession => {
    const s = sessionRef.current;
    if (!s?.apiToken) throw new ApiError('Please sign in first.', 'AUTH');
    return s;
  }, []);

  // --------------------------------------------------------------- sync

  const syncNow = useCallback(
    async ({ manual = false }: { manual?: boolean } = {}): Promise<SyncReport | null> => {
      const sess = sessionRef.current;
      if (!sess) return null;
      if (syncingRef.current) {
        if (manual) throw new Error('Already syncing…');
        return null;
      }
      if (!sess.apiToken || sess.apiTokenExpires < Date.now()) {
        setAuthExpired(true);
        if (manual) throw new ApiError('Your sign-in expired — sign in again to sync.', 'AUTH');
        return null;
      }
      syncingRef.current = true;
      setSyncing(true);
      try {
        const d = dataRef.current;
        const p = permsFor(d.me);
        const hasPending = d.transactions.some((t) => t.syncStatus === 'PENDING');
        const summary =
          p.isAdmin && (manual || hasPending)
            ? buildSummaryRows({
                orgName: d.org.name,
                balances: computeBalances(d.transactions, d.members.filter((m) => m.status === 'ACTIVE')),
                members: d.members,
                budgets: d.budgets.filter((b) => b.active).map((b) => budgetUsage(b, d.transactions, toDateStr())),
                generatedAt: localStamp(),
                generatedBy: sess.email,
              })
            : undefined;
        const out = await runSync(d, sess, { summary, canUpload: p.canLog });
        const merged = commitData((latest) => applySyncResult(latest, out));
        for (const ref of uploadedLocalRefs(out, merged)) deleteReceipt(ref).catch(() => undefined);
        commitSettings((s) => ({ ...s, lastSyncAt: out.response.stamp || localStamp(), lastSyncError: '' }));
        setOnline(true);
        setAuthExpired(false);
        return out.report;
      } catch (e) {
        if (isAuthError(e)) setAuthExpired(true);
        if (isOffline(e) && (e as ApiError).code === 'OFFLINE') setOnline(false);
        const msg = isAuthError(e) ? 'Sign in again to keep syncing.' : (e as Error).message;
        commitSettings((s) => ({ ...s, lastSyncError: msg }));
        throw e;
      } finally {
        syncingRef.current = false;
        setSyncing(false);
      }
    },
    [commitData, commitSettings],
  );

  const quietSync = useCallback(() => {
    syncNow().catch(() => undefined);
  }, [syncNow]);

  // Upload shortly after every change.
  useEffect(() => {
    if (!ready || !session || pendingCount === 0) return;
    const t = setTimeout(quietSync, PUSH_DELAY_MS);
    return () => clearTimeout(t);
  }, [ready, session, pendingCount, data.transactions, data.categories, quietSync]);

  // Back online / app opened / every few minutes: upload and fetch the team's entries.
  useEffect(() => {
    if (!ready || !session) return;
    const first = setTimeout(quietSync, 0);
    const stopWatching = watchNetwork((up) => {
      setOnline(up);
      if (up) quietSync();
    });
    const timer = setInterval(quietSync, PULL_EVERY_MS);
    const sub = AppState.addEventListener('change', async (state) => {
      if (state !== 'active') return;
      // Android: pick up what the background task uploaded meanwhile.
      if (Platform.OS !== 'web' && !syncingRef.current) {
        const s = await loadSettings();
        if (s.lastSyncAt !== settingsRef.current.lastSyncAt) {
          const d = await loadData();
          commitData(() => d, false);
          commitSettings(() => s, false);
        }
      }
      quietSync();
    });
    return () => {
      clearTimeout(first);
      stopWatching();
      clearInterval(timer);
      sub.remove();
    };
  }, [ready, session, quietSync, commitData, commitSettings]);

  // --------------------------------------------------------------- ledger actions

  const saveExpense = useCallback(
    (draft: ExpenseDraft, existingId?: string): Transaction => {
      const now = new Date().toISOString();
      if (existingId) {
        let updated: Transaction | null = null;
        commitData((d) => ({
          ...d,
          transactions: d.transactions.map((t) => {
            if (t.id !== existingId) return t;
            if (t.receipt?.localRef && t.receipt.localRef !== draft.receipt?.localRef) {
              deleteReceipt(t.receipt.localRef).catch(() => undefined);
            }
            updated = { ...t, ...draft, updatedAt: now, syncStatus: 'PENDING', syncError: '' };
            return updated;
          }),
        }));
        if (!updated) throw new Error('Entry not found.');
        return updated;
      }
      const txn: Transaction = {
        id: newId(),
        entryType: 'EXPENSE',
        ...draft,
        loggedBy: sessionRef.current?.email ?? '',
        createdAt: now,
        updatedAt: now,
        status: 'ACTIVE',
        syncStatus: 'PENDING',
        syncedAt: '',
        syncError: '',
      };
      commitData((d) => ({ ...d, transactions: [...d.transactions, txn] }));
      return txn;
    },
    [commitData],
  );

  const voidTransaction = useCallback(
    (id: string) => {
      const now = new Date().toISOString();
      commitData((d) => {
        const t = d.transactions.find((x) => x.id === id);
        if (!t) return d;
        // Never uploaded -> just drop it. Uploaded -> keep an audit row marked VOID.
        if (!t.syncedAt && t.syncStatus === 'PENDING') {
          if (t.receipt?.localRef) deleteReceipt(t.receipt.localRef).catch(() => undefined);
          return { ...d, transactions: d.transactions.filter((x) => x.id !== id) };
        }
        return {
          ...d,
          transactions: d.transactions.map((x) =>
            x.id === id ? { ...x, status: 'VOID', updatedAt: now, syncStatus: 'PENDING', syncError: '' } : x,
          ),
        };
      });
    },
    [commitData],
  );

  const recordSettlement = useCallback(
    (fromId: string, toId: string, amountPaise: number, note?: string, remainingPaise = 0) => {
      const now = new Date();
      const iso = now.toISOString();
      const n = nameResolver(dataRef.current.members);
      const base =
        note?.trim() ||
        (fromId === COMPANY_ID
          ? `Company reimbursed ${n(toId)}`
          : toId === COMPANY_ID
            ? `${n(fromId)} repaid the Company`
            : `${n(fromId)} paid ${n(toId)} (settle up)`);
      const description = remainingPaise > 0 ? `${base} · part payment, ${formatINR(remainingPaise)} still owed` : base;
      const txn: Transaction = {
        id: newId(),
        entryType: 'SETTLEMENT',
        date: toDateStr(now),
        time: toTimeStr(now),
        paidById: fromId,
        accountType: fromId === COMPANY_ID ? 'COMPANY' : 'PERSONAL',
        bankDetails: '',
        category: SETTLEMENT_CATEGORY,
        description,
        totalPaise: amountPaise,
        sponsoredPaise: 0,
        splitType: 'EXACT',
        shares: [{ memberId: toId, amountPaise }],
        loggedBy: sessionRef.current?.email ?? '',
        createdAt: iso,
        updatedAt: iso,
        status: 'ACTIVE',
        syncStatus: 'PENDING',
        syncedAt: '',
        syncError: '',
        receipt: null,
      };
      commitData((d) => ({ ...d, transactions: [...d.transactions, txn] }));
    },
    [commitData],
  );

  const addCategory = useCallback(
    (raw: string): string => {
      const name = raw.trim().replace(/\s+/g, ' ');
      if (!name) return '';
      const builtIn = (BUILT_IN_CATEGORIES as readonly string[]).find((c) => c.toLowerCase() === name.toLowerCase());
      if (builtIn) return builtIn;
      const existing = dataRef.current.categories.find((c) => c.name.toLowerCase() === name.toLowerCase());
      const now = new Date().toISOString();
      commitData((d) => ({
        ...d,
        categories: existing
          ? d.categories.map((c) => (c === existing ? { ...c, active: true, updatedAt: now } : c))
          : [...d.categories, { name, active: true, updatedAt: now }],
      }));
      quietSync();
      return existing?.name ?? name;
    },
    [commitData, quietSync],
  );

  const removeCategory = useCallback(
    (name: string) => {
      const now = new Date().toISOString();
      commitData((d) => ({
        ...d,
        categories: d.categories.map((c) => (c.name === name ? { ...c, active: false, updatedAt: now } : c)),
      }));
      quietSync();
    },
    [commitData, quietSync],
  );

  const updateSettings = useCallback((patch: Partial<Settings>) => commitSettings((s) => ({ ...s, ...patch })), [commitSettings]);

  // --------------------------------------------------------------- account

  const wipeLocal = useCallback(async () => {
    for (const t of dataRef.current.transactions) {
      if (t.receipt?.localRef) await deleteReceipt(t.receipt.localRef).catch(() => undefined);
    }
    await clearAll();
    commitData(() => defaultData(), false);
    commitSettings(() => defaultSettings(), false);
  }, [commitData, commitSettings]);

  const signIn = useCallback(
    async (dev?: { email: string; name: string }) => {
      let proof: Record<string, unknown>;
      let fallback = { name: '', picture: '' };
      if (dev) {
        proof = { dev };
      } else {
        const id = await googleAuth.signIn();
        proof = id.proof;
        fallback = { name: id.name, picture: id.picture };
      }
      const res = await call<LoginResponse>('login', { proof });
      const previous = (sessionRef.current?.email || dataRef.current.me?.email || '').toLowerCase();
      if (previous && previous !== res.email.toLowerCase()) await wipeLocal(); // another person on this device
      commitSession({
        email: res.email,
        name: res.name || fallback.name,
        picture: res.picture || fallback.picture,
        isOwner: res.isOwner,
        apiToken: res.token,
        apiTokenExpires: res.expires,
      });
      setAuthExpired(false);
      commitData((d) => ({ ...d, me: normaliseMember(res.me), org: { ...d.org, name: res.orgName || d.org.name } }));
    },
    [commitData, commitSession, wipeLocal],
  );

  const signOut = useCallback(async () => {
    await googleAuth.signOut();
    await wipeLocal();
    commitSession(null);
  }, [commitSession, wipeLocal]);

  const join = useCallback(
    async (p: ProfileInput & { code: string }) => {
      const s = requireSession();
      const res = await call<{ me: Member }>('join', { token: s.apiToken, ...p });
      commitData((d) => ({ ...d, me: normaliseMember(res.me) }));
      await syncNow({ manual: true }).catch(() => undefined);
    },
    [commitData, requireSession, syncNow],
  );

  const updateProfile = useCallback(
    async (p: ProfileInput) => {
      const s = requireSession();
      const res = await call<{ me: Member }>('profile', { token: s.apiToken, ...p });
      const updated = normaliseMember(res.me);
      commitData((d) => ({
        ...d,
        me: updated,
        members: updated ? d.members.map((m) => (m.id === updated.id ? { ...m, ...updated } : m)) : d.members,
      }));
    },
    [commitData, requireSession],
  );

  // --------------------------------------------------------------- admin (needs a connection)

  const setMember = useCallback(
    async (id: string, patch: MemberPatch) => {
      const s = requireSession();
      const res = await call<{ members: Member[] }>('admin.member', { token: s.apiToken, memberId: id, patch });
      commitData((d) => ({ ...d, members: res.members.map(normaliseMember).filter((m): m is Member => !!m) }));
    },
    [commitData, requireSession],
  );

  const saveBudget = useCallback(
    async (b: Omit<Budget, 'id' | 'updatedAt'>, id?: string) => {
      const s = requireSession();
      const res = await call<{ budgets: Budget[] }>('admin.budget', { token: s.apiToken, budget: { ...b, id: id ?? newId() } });
      commitData((d) => ({ ...d, budgets: res.budgets.map(normaliseBudget).filter((x): x is Budget => !!x) }));
    },
    [commitData, requireSession],
  );

  const updateOrg = useCallback(
    async (payload: Record<string, unknown>) => {
      const s = requireSession();
      const res = await call<{ org: OrgInfo }>('admin.org', { token: s.apiToken, ...payload });
      commitData((d) => ({ ...d, org: normaliseOrg(res.org) }));
    },
    [commitData, requireSession],
  );
  const setCompanyAccounts = useCallback((accounts: string[]) => updateOrg({ companyAccounts: accounts }), [updateOrg]);
  const newOrgCode = useCallback(() => updateOrg({ newCode: true }), [updateOrg]);

  // --------------------------------------------------------------- inventory (admins; needs a connection)

  const inventoryCall = useCallback(
    async (action: string, payload: Record<string, unknown>): Promise<Inventory | null> => {
      const s = requireSession();
      let res: { inventory: Inventory };
      try {
        res = await call<{ inventory: Inventory }>(action, { token: s.apiToken, ...payload });
      } catch (e) {
        if (isOffline(e)) throw new ApiError('No internet connection. Stock changes need one: please try again.', 'OFFLINE');
        if (e instanceof ApiError && e.code === 'BAD_REQUEST' && e.message.startsWith('Unknown request')) {
          throw new ApiError('The Google Sheet script has to be updated before inventory works.', 'BAD_REQUEST');
        }
        throw e;
      }
      return commitData((d) => ({ ...d, inventory: newerInventory(d.inventory, normaliseInventory(res.inventory)) })).inventory;
    },
    [commitData, requireSession],
  );
  const saveItem = useCallback(
    async (item: ItemInput, opening?: { id: string; qty: number; location: string }) => {
      const now = new Date();
      await inventoryCall('admin.item', {
        item,
        ...(opening ? { opening: { ...opening, date: toDateStr(now), time: toTimeStr(now) } } : {}),
      });
    },
    [inventoryCall],
  );
  const postStock = useCallback(
    async (op: StockOperation) => {
      const inv = await inventoryCall('admin.stock', { op });
      return inv?.moves.find((m) => m.opId === op.id)?.ref ?? '';
    },
    [inventoryCall],
  );
  const undoStock = useCallback(
    async (opId: string) => {
      await inventoryCall('admin.stockUndo', { opId });
    },
    [inventoryCall],
  );
  const setLocation = useCallback(
    async (name: string, remove = false) => {
      await inventoryCall('admin.location', { name, remove });
    },
    [inventoryCall],
  );

  const value: Store = {
    ready,
    data,
    settings,
    session,
    me,
    meId,
    perms,
    online,
    needsSignIn: authExpired,
    balances,
    activeMembers,
    categories,
    pendingCount,
    refusedCount,
    syncing,
    nameOf,
    memberById,
    avatarOf,
    saveExpense,
    voidTransaction,
    recordSettlement,
    addCategory,
    removeCategory,
    updateSettings,
    signIn,
    signOut,
    join,
    updateProfile,
    syncNow,
    setMember,
    saveBudget,
    setCompanyAccounts,
    newOrgCode,
    saveItem,
    postStock,
    undoStock,
    setLocation,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
