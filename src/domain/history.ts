import type { Transaction } from '../types';

export type HistoryFilter = 'ALL' | 'EXPENSE' | 'SETTLEMENT';

export interface HistoryDay {
  date: string;
  /** Newest first, deleted ones included (they show as deleted). */
  txns: Transaction[];
  /** What was spent that day: settlements and deleted entries don't count. */
  spentPaise: number;
}

export interface TxnHistory {
  days: HistoryDay[];
  /** All that were found, deleted ones included. */
  found: number;
  spentPaise: number;
  spends: number;
  settledPaise: number;
  settlements: number;
}

/**
 * Every transaction, newest day first. `wordsOf` gives the text a search looks
 * through; a transaction is found when it has every word typed.
 */
export function txnHistory(
  txns: Transaction[],
  filter: HistoryFilter = 'ALL',
  search = '',
  wordsOf: (t: Transaction) => string = (t) => `${t.description} ${t.category}`,
): TxnHistory {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const found = txns
    .filter((t) => filter === 'ALL' || t.entryType === filter)
    .filter((t) => {
      if (!words.length) return true;
      const text = wordsOf(t).toLowerCase();
      return words.every((w) => text.includes(w));
    })
    .sort((a, b) => (b.date + b.time + b.createdAt).localeCompare(a.date + a.time + a.createdAt));

  const out: TxnHistory = { days: [], found: found.length, spentPaise: 0, spends: 0, settledPaise: 0, settlements: 0 };
  for (const t of found) {
    let day = out.days[out.days.length - 1];
    if (day?.date !== t.date) {
      day = { date: t.date, txns: [], spentPaise: 0 };
      out.days.push(day);
    }
    day.txns.push(t);
    if (t.status !== 'ACTIVE') continue;
    if (t.entryType === 'EXPENSE') {
      day.spentPaise += t.totalPaise;
      out.spentPaise += t.totalPaise;
      out.spends += 1;
    } else {
      out.settledPaise += t.totalPaise;
      out.settlements += 1;
    }
  }
  return out;
}

/** The newest `count` transactions, still in days. */
export function firstOf(days: HistoryDay[], count: number): HistoryDay[] {
  const out: HistoryDay[] = [];
  let left = count;
  for (const d of days) {
    if (left <= 0) break;
    out.push(left >= d.txns.length ? d : { ...d, txns: d.txns.slice(0, left) });
    left -= d.txns.length;
  }
  return out;
}
