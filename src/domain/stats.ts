import { addDays, toDateStr } from '../lib/dates';
import { COMPANY_ID, type Transaction } from '../types';

export type PeriodMode = 'DAY' | 'MONTH' | 'ALL';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function inPeriod(date: string, mode: PeriodMode, ref: string): boolean {
  if (mode === 'ALL') return true;
  if (mode === 'DAY') return date === ref;
  return date.slice(0, 7) === ref.slice(0, 7);
}

export function periodLabel(mode: PeriodMode, ref: string, today: string = toDateStr()): string {
  if (mode === 'ALL') return 'All time';
  const [y, m, d] = ref.split('-').map(Number);
  if (mode === 'MONTH') return ref.slice(0, 7) === today.slice(0, 7) ? 'This month' : `${MONTHS[m - 1]} ${y}`;
  if (ref === today) return 'Today';
  if (ref === addDays(today, -1)) return 'Yesterday';
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export function shiftRef(mode: PeriodMode, ref: string, dir: -1 | 1): string {
  if (mode === 'DAY') return addDays(ref, dir);
  if (mode === 'MONTH') {
    const [y, m] = ref.split('-').map(Number);
    return toDateStr(new Date(y, m - 1 + dir, 1));
  }
  return ref;
}

export function monthBounds(ref: string): { start: string; end: string } {
  const [y, m] = ref.split('-').map(Number);
  return { start: toDateStr(new Date(y, m - 1, 1)), end: toDateStr(new Date(y, m, 0)) };
}

/**
 * Cost split by WHO BEARS IT:
 *   company cost  = company-sponsored portions (any account)
 *   personal cost = member shares (net splittable portions)
 * Cash-flow split by WHERE IT WAS PAID FROM is kept separately (paidFrom*).
 */
export interface SpendStats {
  totalPaise: number;
  companyCostPaise: number;
  personalCostPaise: number;
  paidFromCompanyPaise: number;
  paidFromPersonalPaise: number;
  count: number;
  companyByCategory: Record<string, number>;
  personalByCategory: Record<string, number>;
  totalByCategory: Record<string, number>;
  countByCategory: Record<string, number>;
  settledPaise: number;
}

const bump = (m: Record<string, number>, k: string, v: number) => {
  if (v) m[k] = (m[k] ?? 0) + v;
};

export function spendStats(txns: Transaction[], mode: PeriodMode, ref: string): SpendStats {
  const s: SpendStats = {
    totalPaise: 0,
    companyCostPaise: 0,
    personalCostPaise: 0,
    paidFromCompanyPaise: 0,
    paidFromPersonalPaise: 0,
    count: 0,
    companyByCategory: {},
    personalByCategory: {},
    totalByCategory: {},
    countByCategory: {},
    settledPaise: 0,
  };
  for (const t of txns) {
    if (t.status !== 'ACTIVE' || !inPeriod(t.date, mode, ref)) continue;
    if (t.entryType === 'SETTLEMENT') {
      s.settledPaise += t.totalPaise;
      continue;
    }
    const sponsored = Math.min(t.sponsoredPaise, t.totalPaise);
    const net = t.totalPaise - sponsored;
    const cat = t.category || 'Other';
    s.count += 1;
    s.totalPaise += t.totalPaise;
    s.companyCostPaise += sponsored;
    s.personalCostPaise += net;
    if (t.accountType === 'COMPANY') s.paidFromCompanyPaise += t.totalPaise;
    else s.paidFromPersonalPaise += t.totalPaise;
    bump(s.companyByCategory, cat, sponsored);
    bump(s.personalByCategory, cat, net);
    bump(s.totalByCategory, cat, t.totalPaise);
    s.countByCategory[cat] = (s.countByCategory[cat] ?? 0) + 1;
  }
  return s;
}

/**
 * Pairwise (un-simplified) debts — "how much does X owe each person and the Company".
 * Returns net[a][b] > 0 meaning a owes b that amount. Includes COMPANY_ID as a party.
 */
export function pairwiseNet(txns: Transaction[]): Record<string, Record<string, number>> {
  const owe: Record<string, Record<string, number>> = {};
  const add = (debtor: string, creditor: string, amt: number) => {
    if (!amt || debtor === creditor) return;
    (owe[debtor] ??= {})[creditor] = (owe[debtor][creditor] ?? 0) + amt;
  };
  for (const t of txns) {
    if (t.status !== 'ACTIVE') continue;
    if (t.entryType === 'SETTLEMENT') {
      const to = t.shares[0]?.memberId;
      if (to) add(to, t.paidById, t.totalPaise); // paying reduces your debt = creditor now "owes" back
      continue;
    }
    const sponsored = Math.min(t.sponsoredPaise, t.totalPaise);
    if (t.accountType === 'COMPANY') {
      for (const s of t.shares) add(s.memberId, COMPANY_ID, s.amountPaise);
    } else {
      for (const s of t.shares) add(s.memberId, t.paidById, s.amountPaise);
      add(COMPANY_ID, t.paidById, sponsored);
    }
  }
  const net: Record<string, Record<string, number>> = {};
  const parties = new Set<string>([...Object.keys(owe), ...Object.values(owe).flatMap((o) => Object.keys(o))]);
  for (const a of parties) {
    for (const b of parties) {
      if (a >= b) continue;
      const v = (owe[a]?.[b] ?? 0) - (owe[b]?.[a] ?? 0);
      if (v > 0) (net[a] ??= {})[b] = v;
      else if (v < 0) (net[b] ??= {})[a] = -v;
    }
  }
  return net;
}

/** For one member: list of { otherId, amount } where + = they owe me, − = I owe them. */
export function relationsOf(memberId: string, net: Record<string, Record<string, number>>) {
  const out: { otherId: string; amountPaise: number }[] = [];
  for (const [other, amt] of Object.entries(net[memberId] ?? {})) out.push({ otherId: other, amountPaise: -amt });
  for (const [debtor, row] of Object.entries(net)) {
    if (debtor !== memberId && row[memberId]) out.push({ otherId: debtor, amountPaise: row[memberId] });
  }
  return out.sort((a, b) => a.amountPaise - b.amountPaise);
}

/** One person's own numbers for a period (the member / viewer dashboard). */
export interface MyStats {
  /** My shares of bills (what I consumed). */
  mySharePaise: number;
  /** What I paid out of my own pocket. */
  iPaidPaise: number;
  shareByCategory: Record<string, number>;
  paidByCategory: Record<string, number>;
  count: number;
}

export function myStats(txns: Transaction[], meId: string, mode: PeriodMode, ref: string): MyStats {
  const s: MyStats = { mySharePaise: 0, iPaidPaise: 0, shareByCategory: {}, paidByCategory: {}, count: 0 };
  for (const t of txns) {
    if (t.status !== 'ACTIVE' || t.entryType !== 'EXPENSE' || !inPeriod(t.date, mode, ref)) continue;
    const share = t.shares.find((x) => x.memberId === meId)?.amountPaise ?? 0;
    const paid = t.paidById === meId && t.accountType === 'PERSONAL' ? t.totalPaise : 0;
    if (!share && !paid) continue;
    const cat = t.category || 'Other';
    s.count += 1;
    s.mySharePaise += share;
    s.iPaidPaise += paid;
    bump(s.shareByCategory, cat, share);
    bump(s.paidByCategory, cat, paid);
  }
  return s;
}

/** What a member paid / consumed (for the member drill-down). */
export function memberActivity(memberId: string, txns: Transaction[]) {
  let paidPersonal = 0;
  let paidCompany = 0;
  let consumed = 0;
  let entries = 0;
  for (const t of txns) {
    if (t.status !== 'ACTIVE' || t.entryType !== 'EXPENSE') continue;
    const involved = t.paidById === memberId || t.shares.some((s) => s.memberId === memberId);
    if (!involved) continue;
    entries += 1;
    if (t.paidById === memberId) {
      if (t.accountType === 'COMPANY') paidCompany += t.totalPaise;
      else paidPersonal += t.totalPaise;
    }
    consumed += t.shares.find((s) => s.memberId === memberId)?.amountPaise ?? 0;
  }
  return { paidPersonal, paidCompany, consumed, entries };
}
