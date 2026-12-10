import type { Share, SplitType } from '../types';
import { formatINR, toPaise } from '../lib/money';

export interface SplitInput {
  /** Net Splittable Amount = Total Bill - Company Sponsored Amount (paise). */
  netPaise: number;
  splitType: SplitType;
  participantIds: string[];
  /** EXACT: rupee strings keyed by member id. */
  exact?: Record<string, string>;
  /** PERCENT: percentage strings keyed by member id. */
  percent?: Record<string, string>;
}

export interface SplitResult {
  shares: Share[];
  error: string | null;
  /** Human hint, e.g. "₹400 each" or "₹200 left to assign". */
  hint: string;
}

/** Net Splittable Amount = Total Bill Amount − Company Sponsored Amount. */
export function netSplittable(totalPaise: number, sponsoredPaise: number): number {
  return Math.max(0, totalPaise - Math.max(0, sponsoredPaise));
}

/** Split `net` equally; leftover paise go to the first participants. */
export function equalShares(netPaise: number, ids: string[]): Share[] {
  if (ids.length === 0) return [];
  const base = Math.floor(netPaise / ids.length);
  let remainder = netPaise - base * ids.length;
  return ids.map((memberId) => {
    const extra = remainder > 0 ? 1 : 0;
    remainder -= extra;
    return { memberId, amountPaise: base + extra };
  });
}

/** Largest-remainder allocation so integer paise always sum to `net` exactly. */
export function percentShares(netPaise: number, entries: { memberId: string; percent: number }[]): Share[] {
  const raw = entries.map((e) => ({ ...e, exact: (netPaise * e.percent) / 100 }));
  const floored = raw.map((r) => ({ ...r, amountPaise: Math.floor(r.exact), frac: r.exact - Math.floor(r.exact) }));
  let remainder = netPaise - floored.reduce((a, b) => a + b.amountPaise, 0);
  const order = [...floored].sort((a, b) => b.frac - a.frac);
  for (const item of order) {
    if (remainder <= 0) break;
    item.amountPaise += 1;
    remainder -= 1;
  }
  return floored.map((f) => ({ memberId: f.memberId, amountPaise: f.amountPaise, percent: f.percent }));
}

export function computeShares(input: SplitInput): SplitResult {
  const { netPaise, splitType, participantIds } = input;
  if (netPaise <= 0) return { shares: [], error: null, hint: 'Nothing to split — fully company sponsored.' };
  if (participantIds.length === 0) {
    return { shares: [], error: 'Select at least one person to split with.', hint: '' };
  }

  if (splitType === 'EQUAL') {
    const shares = equalShares(netPaise, participantIds);
    const each = Math.floor(netPaise / participantIds.length);
    const uneven = shares.some((s) => s.amountPaise !== each);
    return {
      shares,
      error: null,
      hint: `${formatINR(each)}${uneven ? '–' + formatINR(each + 1) : ''} each × ${participantIds.length}`,
    };
  }

  if (splitType === 'EXACT') {
    const shares: Share[] = [];
    let sum = 0;
    for (const id of participantIds) {
      const raw = input.exact?.[id] ?? '';
      const p = raw.trim() === '' ? 0 : toPaise(raw);
      if (p === null) return { shares: [], error: 'Enter valid amounts (max 2 decimals).', hint: '' };
      sum += p;
      if (p > 0) shares.push({ memberId: id, amountPaise: p });
    }
    const diff = netPaise - sum;
    if (diff > 0) return { shares: [], error: `${formatINR(diff)} still to assign.`, hint: '' };
    if (diff < 0) return { shares: [], error: `${formatINR(-diff)} over the splittable amount.`, hint: '' };
    return { shares, error: null, hint: 'Amounts match the splittable total.' };
  }

  // PERCENT
  const entries: { memberId: string; percent: number }[] = [];
  let pctSum = 0;
  for (const id of participantIds) {
    const raw = (input.percent?.[id] ?? '').trim();
    const pct = raw === '' ? 0 : Number(raw);
    if (!Number.isFinite(pct) || pct < 0) return { shares: [], error: 'Enter valid percentages.', hint: '' };
    pctSum += pct;
    if (pct > 0) entries.push({ memberId: id, percent: pct });
  }
  const rounded = Math.round(pctSum * 100) / 100;
  if (Math.abs(rounded - 100) > 0.01) {
    return { shares: [], error: `Percentages add up to ${rounded}% (need 100%).`, hint: '' };
  }
  return { shares: percentShares(netPaise, entries), error: null, hint: 'Percentages add up to 100%.' };
}
