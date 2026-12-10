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
