/**
 * Turns OCR text from a bill photo into suggested fields.
 * Heuristics tuned for Indian restaurant / shop / travel bills:
 *   total    → the amount on a "Grand Total / Net Amount / Total / Amount Payable" line,
 *              falling back to the largest amount on the bill
 *   date     → dd/mm/yyyy, dd-mm-yy, dd.mm.yyyy, yyyy-mm-dd or "9 Dec 2026" (day-first)
 *   merchant → first meaningful text line at the top of the bill
 */
import { toPaise } from '../lib/money';

export interface ParsedBill {
  totalPaise: number | null;
  date: string | null;
  merchant: string | null;
}

const AMOUNT_RE = /(?:₹|rs\.?|inr)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/gi;
const TOTAL_KEYS: [RegExp, number][] = [
  [/grand\s*total/i, 6],
  [/net\s*(amount|amt|payable|total)/i, 5],
  [/(amount|amt)\s*(payable|due|to\s*pay)/i, 5],
  [/total\s*(amount|amt|payable|due|rs|inr|₹)?/i, 4],
  [/bill\s*(amount|amt|total)/i, 4],
  [/to\s*pay|balance\s*due|paid/i, 2],
];
const NOT_TOTAL = /sub\s*-?\s*total|total\s*(qty|items?|quantity|tax|gst|discount)|savings|cgst|sgst|igst|round/i;
const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function amountsIn(line: string): number[] {
  const out: number[] = [];
  for (const m of line.matchAll(AMOUNT_RE)) {
    const raw = m[1];
    // Skip things that look like phone numbers, GSTINs, bill numbers or years.
    const digits = raw.replace(/[,.]/g, '');
    if (digits.length > 8) continue;
    const p = toPaise(raw.replace(/,/g, ''));
    if (p !== null && p > 0) out.push(p);
  }
  return out;
}

function findTotal(lines: string[]): number | null {
  let best: { score: number; value: number; index: number } | null = null;
  lines.forEach((line, index) => {
    if (NOT_TOTAL.test(line)) return;
    for (const [re, score] of TOTAL_KEYS) {
      if (!re.test(line)) continue;
      // amount on the same line, else on the next line (column layouts)
      let values = amountsIn(line.replace(re, ' '));
      if (values.length === 0 && lines[index + 1]) values = amountsIn(lines[index + 1]);
      const value = values.length ? values[values.length - 1] : null;
      if (value === null) continue;
      // prefer higher score, then the later line (totals are near the bottom)
      if (!best || score > best.score || (score === best.score && index > best.index)) {
        best = { score, value, index };
      }
      break;
    }
  });
  if (best) return (best as { value: number }).value;
  // Fallback: largest decimal-looking amount below ₹10,00,000
  const all = lines.flatMap(amountsIn).filter((p) => p < 100_000_000);
  return all.length ? Math.max(...all) : null;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

function validDate(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  const dt = new Date(y, m - 1, d);
  if (dt.getMonth() !== m - 1) return null;
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

function findDate(text: string): string | null {
  let m = text.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (m) return validDate(+m[1], +m[2], +m[3]);
  m = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
  if (m) return validDate(+m[3], +m[2], +m[1]); // Indian bills are day-first
  m = text.match(/\b(\d{1,2})[\s-]*(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*[\s,-]*(\d{2,4})\b/i);
  if (m) return validDate(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
  m = text.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\s+(\d{1,2}),?\s*(\d{4})\b/i);
  if (m) return validDate(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
  return null;
}

const NOT_MERCHANT =
  /tax\s*invoice|invoice|bill\s*(no|#)|receipt|gst|gstin|fssai|phone|ph[:.]|tel|mob|date|time|table|cashier|order|kot|welcome|thank/i;

function findMerchant(lines: string[]): string | null {
  for (const line of lines.slice(0, 8)) {
    const clean = line.replace(/[^A-Za-z0-9&'.\- ]/g, ' ').replace(/\s+/g, ' ').trim();
    const letters = clean.replace(/[^A-Za-z]/g, '').length;
    if (letters < 3 || NOT_MERCHANT.test(clean)) continue;
    if (/^\d/.test(clean) && letters < 6) continue;
    return clean
      .toLowerCase()
      .replace(/\b[a-z]/g, (c) => c.toUpperCase())
      .slice(0, 60);
  }
  return null;
}

export function parseBillText(text: string): ParsedBill {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return { totalPaise: findTotal(lines), date: findDate(text), merchant: findMerchant(lines) };
}
