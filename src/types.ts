/**
 * Core domain types for SPARC Ledger.
 *
 * Money is always stored as integer paise (₹1 = 100 paise) to avoid floating
 * point drift. Dates/times are stored as local strings exactly as they will
 * appear in the Google Sheet (Date = YYYY-MM-DD, Time = HH:MM).
 */

export type AccountType = 'PERSONAL' | 'COMPANY';
export type SplitType = 'EQUAL' | 'EXACT' | 'PERCENT';
export type EntryType = 'EXPENSE' | 'SETTLEMENT';
export type SyncStatus = 'PENDING' | 'SYNCED';
export type RecordStatus = 'ACTIVE' | 'VOID';

/**
 * Pseudo-member id for "the Company". It appears as the payer of a
 * reimbursement (Company -> member) or as the receiver of a recovery
 * (member -> Company). It never appears in the member list.
 */
export const COMPANY_ID = 'COMPANY';

/**
 * Access levels, set by the admin:
 *   1 = Admin   — everything: members & access, company budgets, company spending
 *   2 = Member  — logs their own spends, settles their own debts and credits
 *   3 = Viewer  — sees the dashboard only
 */
export type AccessLevel = 1 | 2 | 3;
export type MemberStatus = 'PENDING' | 'ACTIVE' | 'REJECTED' | 'REMOVED';

export interface Member {
  id: string;
  name: string;
  /** Google account; '' for people the admin added without the app. */
  email: string;
  /** Profile emoji ('' = use the photo or initials). */
  emoji: string;
  /** Google profile photo, if they chose it. */
  photoUrl: string;
  /** Their own payment accounts, named any way they like ("HDFC", "GPay UPI"…). */
  accounts: string[];
  level: AccessLevel;
  /** Temporary admin access ends after this date (YYYY-MM-DD); '' = permanent. */
  adminUntil: string;
  status: MemberStatus;
  /** The organisation owner (owns the Google Sheet). Always an admin. */
  isOwner: boolean;
  requestedAt: string;
  updatedAt: string;
}

export interface Share {
  /** Member id, or COMPANY_ID for a settlement paid to the company. */
  memberId: string;
  amountPaise: number;
  /** Only for PERCENT splits: the percentage the user typed. */
  percent?: number;
}

export interface Transaction {
  /** UUID v4 — also the Transaction_ID column in the sheet (dedupe key). */
  id: string;
  entryType: EntryType;
  date: string; // YYYY-MM-DD (local)
  time: string; // HH:MM (local, 24h)
  /** Member id, or COMPANY_ID when the company reimburses a member. */
  paidById: string;
  accountType: AccountType;
  /** How it was paid: Cash, UPI, Credit card, Debit card or a named account. */
  bankDetails: string;
  category: string;
  description: string;
  totalPaise: number;
  /** Company Sponsored Amount. Net splittable = total - sponsored. */
  sponsoredPaise: number;
  splitType: SplitType;
  /** Member shares of the net splittable amount (sums to total - sponsored). */
  shares: Share[];
  /** E-mail of whoever logged it. */
  loggedBy: string;
  createdAt: string; // ISO
  updatedAt: string; // ISO — last-writer-wins key during sync
  status: RecordStatus;
  syncStatus: SyncStatus;
  syncedAt: string; // local "YYYY-MM-DD HH:MM:SS" or ''
  /** Why the server refused this entry at the last sync ('' = fine). */
  syncError: string;
  /** Photo of the bill + text extracted from it (optional). */
  receipt: ReceiptInfo | null;
}

export interface ReceiptInfo {
  /** Device-local copy: file:// URI on Android, storage key on web. '' once only in Drive. */
  localRef: string;
  /** Google Drive file id after the sync uploaded it. */
  driveFileId: string;
  driveUrl: string;
  /** Text extracted from the bill image (OCR). */
  ocrText: string;
}

export interface CustomCategory {
  name: string;
  active: boolean;
  updatedAt: string;
}

export type BudgetPeriod = 'MONTHLY' | 'CUSTOM';
/** Which cost a budget tracks: everything, the company-borne part, or the member-borne part. */
export type BudgetFunding = 'ALL' | 'COMPANY' | 'PERSONAL';

export interface Budget {
  id: string;
  name: string;
  /** '' = all categories */
  category: string;
  funding: BudgetFunding;
  period: BudgetPeriod;
  amountPaise: number;
  /** CUSTOM only (e.g. a trip / project window), YYYY-MM-DD */
  startDate: string;
  endDate: string;
  active: boolean;
  updatedAt: string;
}

/** How an item is told apart: not at all, by lot / batch, or every piece by its serial number. */
export type Tracking = 'NONE' | 'LOT' | 'SERIAL';

export interface InventoryItem {
  id: string;
  name: string;
  /** Item code, unique. The server makes one (ITM-0001) when left empty. */
  sku: string;
  category: string;
  unit: string;
  /** Average cost of one unit: receiving stock updates it. */
  costPaise: number;
  /** Reorder when the stock is at or below this; 0 = no alert. */
  minQty: number;
  /** When reordering, fill up to this; 0 = just back to minQty. */
  maxQty: number;
  vendor: string;
  notes: string;
  tracking: Tracking;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type StockKind = 'RECEIPT' | 'ISSUE' | 'RETURN' | 'TRANSFER' | 'ADJUST' | 'SCRAP';

/** One item going from one place to another; '' = outside the company. */
export interface StockMove {
  id: string;
  /** Moves recorded together share this. */
  opId: string;
  /** IN/00001, OUT/00001… */
  ref: string;
  kind: StockKind;
  itemId: string;
  /** Lot or serial number; '' when the item is not tracked. */
  lot: string;
  qty: number;
  from: string;
  to: string;
  unitCostPaise: number;
  date: string;
  time: string;
  /** Vendor, person or project. */
  partner: string;
  note: string;
  byName: string;
  createdAt: string;
  status: RecordStatus;
  /** Counts only: what the books said, and what was really there. */
  before?: number;
  counted?: number;
}

/** What is on hand of one item (and lot) in one place. */
export interface Quant {
  itemId: string;
  location: string;
  lot: string;
  qty: number;
}

/** The company's stock. The server works out what is on hand; the app shows it. */
export interface Inventory {
  /** Server time of this copy (ISO). */
  asOf: string;
  items: InventoryItem[];
  quants: Quant[];
  /** Newest first (the sheet keeps the full history). */
  moves: StockMove[];
  locations: string[];
}

/** Organisation settings as the server shares them with this user. */
export interface OrgInfo {
  name: string;
  /** Company payment accounts (admin-managed), e.g. "ICICI Current a/c". */
  companyAccounts: string[];
  /** Admin only: the code people enter to request access. */
  orgCode: string;
  /** Admin only: link to the Google Sheet. */
  sheetUrl: string;
}

export interface LedgerData {
  /** My own member record (any status), as the server last reported it. */
  me: Member | null;
  members: Member[];
  transactions: Transaction[];
  categories: CustomCategory[];
  /** Admins only — members never receive company budgets. */
  budgets: Budget[];
  /** Admins only; null = not received. */
  inventory: Inventory | null;
  org: OrgInfo;
}

export interface Settings {
  /** Daily backup reminder (Android: plus a background sync). */
  autoSync: boolean;
  /** Daily reminder time, HH:MM 24h. */
  eodTime: string;
  lastSyncAt: string;
  lastSyncError: string;
  /** YYYY-MM-DD of the last automatic EOD run (prevents repeats). */
  lastAutoSyncDate: string;
}

export interface GoogleSession {
  email: string;
  name: string;
  picture: string;
  /** True when this Google account owns the organisation (Uday). */
  isOwner: boolean;
  /** SPARC server session token, issued after Google sign-in. */
  apiToken: string;
  /** Epoch ms. */
  apiTokenExpires: number;
}

export const BUILT_IN_CATEGORIES = ['Food', 'Amenities', 'Travel', 'Stay'] as const;
export const SETTLEMENT_CATEGORY = 'Settlement';

/** Ways to pay offered in the "Paid with" dropdown (plus each person's named accounts). */
export const PAYMENT_METHODS = ['Cash', 'UPI', 'Credit card', 'Debit card'] as const;
