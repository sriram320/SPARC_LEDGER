import { COMPANY_ID, type Member, type Transaction } from '../types';
import { simplifyDebts, type Transfer } from './settle';

/**
 * LEDGER RULES
 * ------------
 * EXPENSE paid from a PERSONAL account (total T, sponsored S, shares s_i, N = T − S):
 *   • member graph:  payer +N, each participant −s_i
 *   • company:       company owes the payer S (reimbursable)
 *
 * EXPENSE paid from a COMPANY account:
 *   • the sponsored part S is a pure company cost
 *   • the member part N was consumed by members but paid with company money,
 *     so each participant owes the company s_i (recoverable)
 *
 * SETTLEMENT (from → to, amount A):
 *   • member → member:   from +A, to −A          ("Mark as Settled")
 *   • Company → member:  company owes member −A  ("Mark reimbursed")
 *   • member → Company:  member owes company −A  ("Mark recovered")
 *
 * VOID entries are ignored everywhere.
 */

export interface HolderSpend {
  memberId: string;
  label: string;
  amountPaise: number;
  count: number;
}

export interface CompanyPosition {
  memberId: string;
  /** + = company owes this member; − = member owes the company. */
  amountPaise: number;
}

export interface CompanySummary {
  /** 1. Total spent directly from Company accounts. */
  companyAccountSpendPaise: number;
  companyAccountCount: number;
  byHolder: HolderSpend[];
  /** 2. Company-sponsored portions paid via Personal accounts (owed by company). */
  sponsoredViaPersonalPaise: number;
  sponsoredViaPersonalCount: number;
  sponsoredViaCompanyPaise: number;
  totalSponsoredPaise: number;
  reimbursedPaise: number;
  outstandingReimbursementPaise: number;
  /** Member shares on company-paid bills (owed to company). */
  recoverablePaise: number;
  recoveredPaise: number;
  outstandingRecoveryPaise: number;
  positions: CompanyPosition[];
}

export interface Balances {
  /** + = member should receive, − = member should pay (member-to-member only). */
  memberNet: Record<string, number>;
  transfers: Transfer[];
  company: CompanySummary;
}

const add = (map: Record<string, number>, id: string, amt: number) => {
  map[id] = (map[id] ?? 0) + amt;
};

export function computeBalances(transactions: Transaction[], members: Member[]): Balances {
  const memberNet: Record<string, number> = {};
  const companyNet: Record<string, number> = {};
  const holder: Record<string, HolderSpend> = {};
  for (const m of members) memberNet[m.id] = 0;

  const c: CompanySummary = {
    companyAccountSpendPaise: 0,
    companyAccountCount: 0,
    byHolder: [],
    sponsoredViaPersonalPaise: 0,
    sponsoredViaPersonalCount: 0,
    sponsoredViaCompanyPaise: 0,
    totalSponsoredPaise: 0,
    reimbursedPaise: 0,
    outstandingReimbursementPaise: 0,
    recoverablePaise: 0,
    recoveredPaise: 0,
    outstandingRecoveryPaise: 0,
    positions: [],
  };

  for (const t of transactions) {
    if (t.status !== 'ACTIVE') continue;

    if (t.entryType === 'SETTLEMENT') {
      const to = t.shares[0]?.memberId;
      const amt = t.totalPaise;
      if (!to || amt <= 0) continue;
      if (t.paidById === COMPANY_ID) {
        add(companyNet, to, -amt);
        c.reimbursedPaise += amt;
      } else if (to === COMPANY_ID) {
        add(companyNet, t.paidById, amt);
        c.recoveredPaise += amt;
      } else {
        add(memberNet, t.paidById, amt);
        add(memberNet, to, -amt);
      }
      continue;
    }

    // EXPENSE
    const sponsored = Math.min(Math.max(0, t.sponsoredPaise), t.totalPaise);
    const net = t.totalPaise - sponsored;
    c.totalSponsoredPaise += sponsored;

    if (t.accountType === 'COMPANY') {
      c.companyAccountSpendPaise += t.totalPaise;
      c.companyAccountCount += 1;
      c.sponsoredViaCompanyPaise += sponsored;
      const h = (holder[t.paidById] ??= { memberId: t.paidById, label: t.bankDetails, amountPaise: 0, count: 0 });
      h.amountPaise += t.totalPaise;
      h.count += 1;
      if (!h.label && t.bankDetails) h.label = t.bankDetails;
      for (const s of t.shares) {
        add(companyNet, s.memberId, -s.amountPaise);
        c.recoverablePaise += s.amountPaise;
      }
    } else {
      add(memberNet, t.paidById, net);
      for (const s of t.shares) add(memberNet, s.memberId, -s.amountPaise);
      if (sponsored > 0) {
        add(companyNet, t.paidById, sponsored);
        c.sponsoredViaPersonalPaise += sponsored;
        c.sponsoredViaPersonalCount += 1;
      }
    }
  }

  c.byHolder = Object.values(holder).sort((a, b) => b.amountPaise - a.amountPaise);
  c.outstandingReimbursementPaise = c.sponsoredViaPersonalPaise - c.reimbursedPaise;
  c.outstandingRecoveryPaise = c.recoverablePaise - c.recoveredPaise;
  c.positions = Object.entries(companyNet)
    .filter(([, v]) => v !== 0)
    .map(([memberId, amountPaise]) => ({ memberId, amountPaise }))
    .sort((a, b) => b.amountPaise - a.amountPaise);

  return { memberNet, transfers: simplifyDebts(memberNet), company: c };
}

/** Effect of one expense, in plain words, for the confirmation preview. */
export function describeEffect(
  t: Pick<Transaction, 'paidById' | 'accountType' | 'totalPaise' | 'sponsoredPaise' | 'shares'>,
  nameOf: (id: string) => string,
  fmt: (p: number) => string,
): string[] {
  const lines: string[] = [];
  const payer = nameOf(t.paidById);
  const sponsored = Math.min(t.sponsoredPaise, t.totalPaise);
  if (t.accountType === 'COMPANY') {
    if (sponsored > 0) lines.push(`${fmt(sponsored)} is a company expense.`);
    for (const s of t.shares) lines.push(`${nameOf(s.memberId)} owes the Company ${fmt(s.amountPaise)}.`);
  } else {
    if (sponsored > 0) lines.push(`Company owes ${payer} ${fmt(sponsored)} (reimbursable).`);
    for (const s of t.shares) {
      if (s.memberId !== t.paidById) lines.push(`${nameOf(s.memberId)} owes ${payer} ${fmt(s.amountPaise)}.`);
    }
    const own = t.shares.find((s) => s.memberId === t.paidById);
    if (own) lines.push(`${payer}'s own share: ${fmt(own.amountPaise)}.`);
  }
  return lines;
}
