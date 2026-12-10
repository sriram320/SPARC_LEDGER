import type { Budget, Transaction } from '../types';
import { monthBounds } from './stats';

export interface BudgetUsage {
  budget: Budget;
  start: string;
  end: string;
  spentPaise: number;
  remainingPaise: number;
  /** 0..n (can exceed 1 when over budget) */
  ratio: number;
  over: boolean;
}

export function budgetWindow(b: Budget, refDate: string): { start: string; end: string } {
  if (b.period === 'CUSTOM' && b.startDate && b.endDate) return { start: b.startDate, end: b.endDate };
  return monthBounds(refDate);
}

/**
 * Spend counted against a budget:
 *   ALL      → full bill amount
 *   COMPANY  → company-borne (sponsored) part
 *   PERSONAL → member-borne (net splittable) part
 */
export function budgetUsage(b: Budget, txns: Transaction[], refDate: string): BudgetUsage {
  const { start, end } = budgetWindow(b, refDate);
  const cat = b.category.trim().toLowerCase();
  let spent = 0;
  for (const t of txns) {
    if (t.status !== 'ACTIVE' || t.entryType !== 'EXPENSE') continue;
    if (t.date < start || t.date > end) continue;
    if (cat && t.category.trim().toLowerCase() !== cat) continue;
    const sponsored = Math.min(t.sponsoredPaise, t.totalPaise);
    spent += b.funding === 'COMPANY' ? sponsored : b.funding === 'PERSONAL' ? t.totalPaise - sponsored : t.totalPaise;
  }
  const remaining = b.amountPaise - spent;
  return {
    budget: b,
    start,
    end,
    spentPaise: spent,
    remainingPaise: remaining,
    ratio: b.amountPaise > 0 ? spent / b.amountPaise : 0,
    over: remaining < 0,
  };
}

/**
 * How much of a new bill the company will cover under its own budgets.
 *
 * Company budgets (funding COMPANY) are limits the company sets per category (or for all
 * categories). The company covers spending until the limit is used up; anything above that
 * is split among the people who had the items. When several company budgets apply, the
 * tightest remaining amount wins. `excludeId` leaves out the entry being edited, so its own
 * old sponsorship doesn't count against itself.
 */
export function companyCover(
  budgets: Budget[],
  txns: Transaction[],
  category: string,
  date: string,
  excludeId?: string,
): { paise: number; limits: Budget[] } {
  const cat = category.trim().toLowerCase();
  const others = excludeId ? txns.filter((t) => t.id !== excludeId) : txns;
  const limits = budgets.filter((b) => {
    if (!b.active || b.amountPaise <= 0 || b.funding !== 'COMPANY') return false;
    if (b.category && b.category.trim().toLowerCase() !== cat) return false;
    const { start, end } = budgetWindow(b, date);
    return date >= start && date <= end;
  });
  if (limits.length === 0) return { paise: 0, limits: [] };
  const paise = Math.min(...limits.map((b) => Math.max(0, budgetUsage(b, others, date).remainingPaise)));
  return { paise, limits };
}

/** The budget shown in the dashboard's "Budget left" ring: the first active all-category budget, else the first active one. */
export function primaryBudget(budgets: Budget[]): Budget | null {
  const active = budgets.filter((b) => b.active && b.amountPaise > 0);
  return active.find((b) => !b.category && b.funding === 'ALL') ?? active.find((b) => !b.category) ?? active[0] ?? null;
}

export function describeBudget(b: Budget): string {
  const what = b.category ? b.category : 'All categories';
  const who = b.funding === 'COMPANY' ? 'company-borne' : b.funding === 'PERSONAL' ? 'member-borne' : 'all spend';
  const when = b.period === 'MONTHLY' ? 'every month' : `${b.startDate} → ${b.endDate}`;
  return `${what} · ${who} · ${when}`;
}
