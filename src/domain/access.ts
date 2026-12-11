/**
 * ACCESS LEVELS (the app hides what you can't do; the server enforces it).
 *
 *   Level 1 · Admin   Owner (Uday) plus anyone he makes admin — permanently or
 *                     until a date. Members & access, company budgets, company
 *                     spending, everyone's entries. Only the owner grants admin.
 *   Level 2 · Member  Logs spends they paid themselves (personal accounts),
 *                     settles debts and credits they are part of.
 *   Level 3 · Viewer  Dashboard only.
 *
 * Members and viewers never see company budgets or company totals — only their
 * own and member-to-member figures. apps-script/Code.gs applies the same rules.
 */
import { toDateStr } from '../lib/dates';
import { COMPANY_ID, type AccessLevel, type Member, type Transaction } from '../types';

export const LEVEL_NAMES: Record<AccessLevel, string> = { 1: 'Admin', 2: 'Member', 3: 'Viewer' };
export const LEVEL_HELP: Record<AccessLevel, string> = {
  1: 'Everything: members & access, company budgets and spending, inventory',
  2: 'Logs own spends, settles own debts and credits',
  3: 'Views the dashboard only',
};

/** 0 = no access (pending, rejected, removed). Expired temporary admins drop to Member. */
export function effectiveLevel(m: Member | null | undefined, today: string = toDateStr()): AccessLevel | 0 {
  if (!m || m.status !== 'ACTIVE') return 0;
  if (m.isOwner) return 1;
  if (m.level === 1 && m.adminUntil && m.adminUntil < today) return 2;
  return m.level;
}

export interface Perms {
  level: AccessLevel | 0;
  isAdmin: boolean;
  isOwner: boolean;
  /** Can add expenses and settlements. */
  canLog: boolean;
}

export function permsFor(m: Member | null | undefined, today?: string): Perms {
  const level = effectiveLevel(m, today);
  return { level, isAdmin: level === 1, isOwner: !!m?.isOwner && level === 1, canLog: level === 1 || level === 2 };
}

export function canRecordSettlement(fromId: string, toId: string, meId: string, level: AccessLevel | 0): boolean {
  if (level === 1) return true;
  if (level !== 2) return false;
  if (fromId === COMPANY_ID || toId === COMPANY_ID) return false;
  return fromId === meId || toId === meId;
}

export function canEditTxn(t: Transaction, meId: string, level: AccessLevel | 0): boolean {
  if (level === 1) return true;
  if (level !== 2) return false;
  if (t.entryType === 'SETTLEMENT') return canRecordSettlement(t.paidById, t.shares[0]?.memberId ?? '', meId, level);
  return t.accountType === 'PERSONAL' && t.paidById === meId;
}
