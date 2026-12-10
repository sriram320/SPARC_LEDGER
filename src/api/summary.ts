/**
 * Settlement_Summary tab: built by an ADMIN's app (admins hold the full,
 * un-redacted picture) and sent to the server with the sync.
 */
import type { BudgetUsage } from '../domain/budget';
import type { Balances } from '../domain/ledger';
import { paiseToRupees } from '../lib/money';
import { COMPANY_ID, type Member } from '../types';

export type Cell = string | number;

export function nameResolver(members: Member[]): (id: string) => string {
  const map = new Map(members.map((m) => [m.id, m.name]));
  return (id) => (id === COMPANY_ID ? 'Company' : (map.get(id) ?? 'Former member'));
}

export function buildSummaryRows(args: {
  orgName: string;
  balances: Balances;
  members: Member[];
  budgets: BudgetUsage[];
  generatedAt: string;
  generatedBy: string;
}): Cell[][] {
  const { orgName, balances, members, budgets, generatedAt, generatedBy } = args;
  const nameOf = nameResolver(members);
  const r = (p: number) => paiseToRupees(p);
  const c = balances.company;
  const rows: Cell[][] = [];

  rows.push([`SETTLEMENT SUMMARY — ${orgName}`]);
  rows.push(['Generated at', generatedAt, 'by', generatedBy]);
  rows.push([]);

  rows.push(['WHO OWES WHOM (simplified — minimum number of payments)']);
  rows.push(['From (pays)', 'To (receives)', 'Amount (₹)']);
  if (balances.transfers.length === 0) rows.push(['All settled — nobody owes anybody.']);
  for (const t of balances.transfers) rows.push([nameOf(t.fromId), nameOf(t.toId), r(t.amountPaise)]);
  rows.push([]);

  const involved = members.filter((m) => m.status === 'ACTIVE' || (balances.memberNet[m.id] ?? 0) !== 0);
  rows.push(['WHO OWES WHOM — MATRIX (row pays column, ₹)']);
  rows.push(['Pays ↓  /  Receives →', ...involved.map((m) => m.name)]);
  for (const from of involved) {
    rows.push([
      from.name,
      ...involved.map((to) => {
        const t = balances.transfers.find((x) => x.fromId === from.id && x.toId === to.id);
        return t ? r(t.amountPaise) : '';
      }),
    ]);
  }
  rows.push([]);

  rows.push(['MEMBER NET BALANCES (member-to-member)']);
  rows.push(['Member', 'Net (₹)', 'Status']);
  for (const m of involved) {
    const v = balances.memberNet[m.id] ?? 0;
    rows.push([m.name, r(v), v > 0 ? 'Gets back' : v < 0 ? 'Owes' : 'Settled']);
  }
  rows.push([]);

  rows.push(['COMPANY EXPENSE vs REIMBURSEMENT']);
  rows.push(['Metric', 'Amount (₹)', 'Entries']);
  rows.push(['1. Spent directly from Company account(s)', r(c.companyAccountSpendPaise), c.companyAccountCount]);
  for (const h of c.byHolder) {
    rows.push([`     via ${nameOf(h.memberId)}${h.label ? ` — ${h.label}` : ''}`, r(h.amountPaise), h.count]);
  }
  rows.push([
    '2. Company-sponsored, paid via Personal accounts (reimbursable)',
    r(c.sponsoredViaPersonalPaise),
    c.sponsoredViaPersonalCount,
  ]);
  rows.push(['     Reimbursed by Company so far', r(c.reimbursedPaise)]);
  rows.push(['     Outstanding reimbursements', r(c.outstandingReimbursementPaise)]);
  rows.push(['Company-sponsored on Company-account bills', r(c.sponsoredViaCompanyPaise)]);
  rows.push(['Total company-sponsored (company cost)', r(c.totalSponsoredPaise)]);
  rows.push(['Member shares on Company-paid bills (recoverable)', r(c.recoverablePaise)]);
  rows.push(['     Recovered from members so far', r(c.recoveredPaise)]);
  rows.push(['     Outstanding recoveries', r(c.outstandingRecoveryPaise)]);
  rows.push([]);

  rows.push(['COMPANY ↔ MEMBER POSITIONS']);
  rows.push(['Member', 'Direction', 'Amount (₹)']);
  if (c.positions.length === 0) rows.push(['Nothing outstanding with the Company.']);
  for (const p of c.positions) {
    rows.push([
      nameOf(p.memberId),
      p.amountPaise > 0 ? 'Company owes member' : 'Member owes Company',
      r(Math.abs(p.amountPaise)),
    ]);
  }
  rows.push([]);

  rows.push(['BUDGETS (current period)']);
  rows.push(['Budget', 'Window', 'Budget (₹)', 'Spent (₹)', 'Remaining (₹)', 'Used %']);
  if (budgets.length === 0) rows.push(['No budgets set.']);
  for (const u of budgets) {
    rows.push([
      `${u.budget.name} (${u.budget.category || 'All'} · ${u.budget.funding})`,
      `${u.start} → ${u.end}`,
      r(u.budget.amountPaise),
      r(u.spentPaise),
      r(u.remainingPaise),
      `${Math.round(u.ratio * 100)}%`,
    ]);
  }
  return rows;
}
