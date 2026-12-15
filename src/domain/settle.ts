/**
 * Debt simplification ("minimum cash flow").
 *
 * Given each person's net position (+ = should receive, − = should pay),
 * repeatedly match the largest creditor with the largest debtor. This settles
 * a group of n people in at most n−1 transfers and never invents a debt
 * between two people who wouldn't otherwise settle in the same direction.
 */

export interface Transfer {
  fromId: string;
  toId: string;
  amountPaise: number;
}

export function simplifyDebts(net: Record<string, number>): Transfer[] {
  const creditors = Object.entries(net)
    .filter(([, v]) => v > 0)
    .map(([id, v]) => ({ id, amt: v }));
  const debtors = Object.entries(net)
    .filter(([, v]) => v < 0)
    .map(([id, v]) => ({ id, amt: -v }));

  const byAmountThenId = (a: { id: string; amt: number }, b: { id: string; amt: number }) =>
    b.amt - a.amt || a.id.localeCompare(b.id);

  const transfers: Transfer[] = [];
  // Bounded loop: each iteration zeroes at least one party.
  for (let guard = 0; guard < 10_000; guard++) {
    creditors.sort(byAmountThenId);
    debtors.sort(byAmountThenId);
    const c = creditors[0];
    const d = debtors[0];
    if (!c || !d || c.amt <= 0 || d.amt <= 0) break;
    const amt = Math.min(c.amt, d.amt);
    transfers.push({ fromId: d.id, toId: c.id, amountPaise: amt });
    c.amt -= amt;
    d.amt -= amt;
    if (c.amt === 0) creditors.shift();
    if (d.amt === 0) debtors.shift();
  }
  return transfers;
}

/** Settle what is owed in one go, or pay only part of it now. */
export type SettleMode = 'FULL' | 'CUSTOM';

export interface SettlePlan {
  /** What this settlement records. */
  amountPaise: number;
  /** What is still owed after it (0 for a full settlement). */
  remainingPaise: number;
  /** Why the amount can't be recorded; null when it can. */
  error: string | null;
}

/**
 * Works out a settlement of a debt of `owedPaise`: the whole debt, or a part
 * payment of `customPaise` that leaves the rest owed. A part payment can't be
 * more than what is owed, because that would turn the debt the other way.
 */
export function planSettlement(owedPaise: number, mode: SettleMode, customPaise: number | null): SettlePlan {
  const owed = Math.max(0, Math.round(owedPaise));
  if (mode === 'FULL') return { amountPaise: owed, remainingPaise: 0, error: owed > 0 ? null : 'Nothing is owed' };
  if (customPaise === null || !Number.isFinite(customPaise) || customPaise <= 0) {
    return { amountPaise: 0, remainingPaise: owed, error: 'Enter an amount' };
  }
  const amount = Math.round(customPaise);
  if (amount > owed) return { amountPaise: amount, remainingPaise: 0, error: 'More than what is owed' };
  return { amountPaise: amount, remainingPaise: owed - amount, error: null };
}
