/**
 * Offline-first local store (AsyncStorage on Android, localStorage on web).
 * Everything you log lives here first with sync_status = PENDING, and is
 * uploaded to the server as soon as there is a connection.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_EOD_TIME, ORG_NAME } from '../config';
import type {
  Budget,
  CustomCategory,
  GoogleSession,
  Inventory,
  InventoryItem,
  LedgerData,
  Member,
  OrgInfo,
  Quant,
  ReceiptInfo,
  Settings,
  StockMove,
  Transaction,
} from '../types';

const KEY_DATA = 'sparc.ledger.data.v2';
const KEY_SETTINGS = 'sparc.ledger.settings.v2';
const KEY_SESSION = 'sparc.ledger.session.v2';
/** Which server the local data came from. */
const KEY_SERVER = 'sparc.ledger.server.v2';
/** Keys of the first test version (sample data, no accounts) — removed on start. */
const OLD_KEYS = ['sparc.ledger.data.v1', 'sparc.ledger.settings.v1', 'sparc.ledger.session.v1', 'sparc.web.token.v1'];

export function defaultOrg(): OrgInfo {
  return { name: ORG_NAME, companyAccounts: [], orgCode: '', sheetUrl: '' };
}

export function defaultData(): LedgerData {
  return { me: null, members: [], transactions: [], categories: [], budgets: [], inventory: null, org: defaultOrg() };
}

export function defaultSettings(): Settings {
  return { autoSync: true, eodTime: DEFAULT_EOD_TIME, lastSyncAt: '', lastSyncError: '', lastAutoSyncDate: '' };
}

const str = (v: unknown) => (v === undefined || v === null ? '' : String(v));

export function normaliseReceipt(r: Partial<ReceiptInfo> | null | undefined): ReceiptInfo | null {
  if (!r || (!r.localRef && !r.driveFileId && !r.driveUrl && !r.ocrText)) return null;
  return { localRef: str(r.localRef), driveFileId: str(r.driveFileId), driveUrl: str(r.driveUrl), ocrText: str(r.ocrText) };
}

export function normaliseBudget(b: Partial<Budget> | null | undefined): Budget | null {
  if (!b || !b.id || !b.name) return null;
  return {
    id: b.id,
    name: b.name,
    category: b.category ?? '',
    funding: b.funding === 'COMPANY' || b.funding === 'PERSONAL' ? b.funding : 'ALL',
    period: b.period === 'CUSTOM' ? 'CUSTOM' : 'MONTHLY',
    amountPaise: Math.round(b.amountPaise ?? 0),
    startDate: b.startDate ?? '',
    endDate: b.endDate ?? '',
    active: b.active !== false,
    updatedAt: b.updatedAt ?? new Date(0).toISOString(),
  };
}

export function normaliseMember(m: Partial<Member> | null | undefined): Member | null {
  if (!m || !m.id) return null;
  return {
    id: str(m.id),
    name: str(m.name) || 'Member',
    email: str(m.email),
    emoji: str(m.emoji),
    photoUrl: str(m.photoUrl),
    accounts: Array.isArray(m.accounts) ? m.accounts.map(str).filter(Boolean) : [],
    level: m.level === 1 || m.level === 3 ? m.level : 2,
    adminUntil: str(m.adminUntil),
    status: m.status === 'ACTIVE' || m.status === 'REJECTED' || m.status === 'REMOVED' ? m.status : 'PENDING',
    isOwner: m.isOwner === true,
    requestedAt: str(m.requestedAt),
    updatedAt: str(m.updatedAt) || new Date(0).toISOString(),
  };
}

export function normaliseTxn(t: Partial<Transaction> | null | undefined): Transaction | null {
  if (!t || !t.id || !t.paidById) return null;
  return {
    id: t.id,
    entryType: t.entryType === 'SETTLEMENT' ? 'SETTLEMENT' : 'EXPENSE',
    date: t.date ?? '',
    time: t.time ?? '',
    paidById: t.paidById,
    accountType: t.accountType === 'COMPANY' ? 'COMPANY' : 'PERSONAL',
    bankDetails: t.bankDetails ?? '',
    category: t.category ?? '',
    description: t.description ?? '',
    totalPaise: Math.round(t.totalPaise ?? 0),
    sponsoredPaise: Math.round(t.sponsoredPaise ?? 0),
    splitType: t.splitType === 'EXACT' || t.splitType === 'PERCENT' ? t.splitType : 'EQUAL',
    shares: Array.isArray(t.shares) ? t.shares : [],
    loggedBy: t.loggedBy ?? '',
    createdAt: t.createdAt ?? t.updatedAt ?? new Date().toISOString(),
    updatedAt: t.updatedAt ?? new Date().toISOString(),
    status: t.status === 'VOID' ? 'VOID' : 'ACTIVE',
    syncStatus: t.syncStatus === 'SYNCED' ? 'SYNCED' : 'PENDING',
    syncedAt: t.syncedAt ?? '',
    syncError: t.syncError ?? '',
    receipt: normaliseReceipt(t.receipt),
  };
}

export function normaliseCategory(c: Partial<CustomCategory> | null | undefined): CustomCategory | null {
  if (!c || !c.name) return null;
  return { name: c.name, active: c.active !== false, updatedAt: c.updatedAt ?? new Date(0).toISOString() };
}

export function normaliseOrg(o: Partial<OrgInfo> | null | undefined): OrgInfo {
  return {
    name: str(o?.name) || ORG_NAME,
    companyAccounts: Array.isArray(o?.companyAccounts) ? o.companyAccounts.map(str).filter(Boolean) : [],
    orgCode: str(o?.orgCode),
    sheetUrl: str(o?.sheetUrl),
  };
}

const list = <T, R>(v: T[] | undefined, fn: (x: T) => R | null): R[] =>
  (Array.isArray(v) ? v : []).map(fn).filter((x): x is R => !!x);

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

function normaliseItem(i: Partial<InventoryItem> | null | undefined): InventoryItem | null {
  if (!i || !i.id || !i.name) return null;
  return {
    id: str(i.id),
    name: str(i.name),
    sku: str(i.sku),
    category: str(i.category) || 'General',
    unit: str(i.unit) || 'pcs',
    costPaise: Math.round(num(i.costPaise)),
    minQty: num(i.minQty),
    maxQty: num(i.maxQty),
    vendor: str(i.vendor),
    notes: str(i.notes),
    tracking: i.tracking === 'LOT' || i.tracking === 'SERIAL' ? i.tracking : 'NONE',
    active: i.active !== false,
    createdAt: str(i.createdAt),
    updatedAt: str(i.updatedAt),
  };
}

const KINDS: StockMove['kind'][] = ['RECEIPT', 'ISSUE', 'RETURN', 'TRANSFER', 'ADJUST', 'SCRAP'];

function normaliseMove(m: Partial<StockMove> | null | undefined): StockMove | null {
  if (!m || !m.id || !m.itemId || !m.kind || !KINDS.includes(m.kind)) return null;
  return {
    id: str(m.id),
    opId: str(m.opId),
    ref: str(m.ref),
    kind: m.kind,
    itemId: str(m.itemId),
    lot: str(m.lot),
    qty: num(m.qty),
    from: str(m.from),
    to: str(m.to),
    unitCostPaise: Math.round(num(m.unitCostPaise)),
    date: str(m.date),
    time: str(m.time),
    partner: str(m.partner),
    note: str(m.note),
    byName: str(m.byName),
    createdAt: str(m.createdAt),
    status: m.status === 'VOID' ? 'VOID' : 'ACTIVE',
    ...(m.kind === 'ADJUST' ? { before: num(m.before), counted: num(m.counted) } : {}),
  };
}

const normaliseQuant = (q: Partial<Quant> | null | undefined): Quant | null =>
  q && q.itemId && q.location ? { itemId: str(q.itemId), location: str(q.location), lot: str(q.lot), qty: num(q.qty) } : null;

export function normaliseInventory(v: Partial<Inventory> | null | undefined): Inventory | null {
  if (!v || !Array.isArray(v.items)) return null;
  return {
    asOf: str(v.asOf),
    items: list(v.items, normaliseItem),
    quants: list(v.quants, normaliseQuant),
    moves: list(v.moves, normaliseMove),
    locations: list(v.locations, (l) => str(l) || null),
  };
}

export function normaliseData(parsed: Partial<LedgerData>): LedgerData {
  return {
    me: normaliseMember(parsed.me),
    members: list(parsed.members, normaliseMember),
    transactions: list(parsed.transactions, normaliseTxn),
    categories: list(parsed.categories, normaliseCategory),
    budgets: list(parsed.budgets, normaliseBudget),
    inventory: normaliseInventory(parsed.inventory),
    org: normaliseOrg(parsed.org),
  };
}

export async function loadData(): Promise<LedgerData> {
  const raw = await AsyncStorage.getItem(KEY_DATA);
  if (!raw) return defaultData();
  try {
    return normaliseData(JSON.parse(raw) as Partial<LedgerData>);
  } catch {
    return defaultData();
  }
}

export async function saveData(data: LedgerData): Promise<void> {
  await AsyncStorage.setItem(KEY_DATA, JSON.stringify(data));
}

export async function loadSettings(): Promise<Settings> {
  const raw = await AsyncStorage.getItem(KEY_SETTINGS);
  if (!raw) return defaultSettings();
  try {
    return { ...defaultSettings(), ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    return defaultSettings();
  }
}

export async function saveSettings(settings: Settings): Promise<void> {
  await AsyncStorage.setItem(KEY_SETTINGS, JSON.stringify(settings));
}

export async function loadSession(): Promise<GoogleSession | null> {
  const raw = await AsyncStorage.getItem(KEY_SESSION);
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as GoogleSession;
    return s?.email && s.apiToken !== undefined ? s : null;
  } catch {
    return null;
  }
}

export async function saveSession(session: GoogleSession | null): Promise<void> {
  if (session) await AsyncStorage.setItem(KEY_SESSION, JSON.stringify(session));
  else await AsyncStorage.removeItem(KEY_SESSION);
}

/** Removes everything this app stored, including the old sample data. */
export async function clearAll(): Promise<void> {
  await AsyncStorage.multiRemove([KEY_DATA, KEY_SETTINGS, KEY_SESSION, ...OLD_KEYS]);
}

export async function removeOldVersionData(): Promise<void> {
  await AsyncStorage.multiRemove(OLD_KEYS).catch(() => undefined);
}

/**
 * Local data belongs to one server. When the app is pointed at a different one
 * (e.g. from the local test server to the real Google Sheet), the old session
 * and entries mean nothing there: start fresh so the person signs in again.
 * Returns true when old data was removed.
 */
export async function forgetOtherServerData(serverUrl: string): Promise<boolean> {
  const previous = await AsyncStorage.getItem(KEY_SERVER).catch(() => null);
  if (previous === serverUrl) return false;
  const hadData = previous !== null || (await AsyncStorage.getItem(KEY_SESSION).catch(() => null)) !== null;
  if (hadData) await AsyncStorage.multiRemove([KEY_DATA, KEY_SETTINGS, KEY_SESSION]).catch(() => undefined);
  await AsyncStorage.setItem(KEY_SERVER, serverUrl).catch(() => undefined);
  return hadData;
}
