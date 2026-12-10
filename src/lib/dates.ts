/** Local date/time helpers. Dates are 'YYYY-MM-DD', times are 'HH:MM' (24h). */

const pad2 = (n: number) => String(n).padStart(2, '0');

export function toDateStr(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function toTimeStr(d: Date = new Date()): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** "YYYY-MM-DD HH:MM:SS" in local time — used for Sync_Timestamp. */
export function localStamp(d: Date = new Date()): string {
  return `${toDateStr(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

export function isValidDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function isValidTime(s: string): boolean {
  if (!/^\d{1,2}:\d{2}$/.test(s)) return false;
  const [h, m] = s.split(':').map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

/** Normalise "9:5" style input to "09:05" (assumes isValidTime). */
export function normaliseTime(s: string): string {
  const [h, m] = s.split(':').map(Number);
  return `${pad2(h)}:${pad2(m)}`;
}

export function minutesOfDay(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return toDateStr(new Date(y, m - 1, d + days));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Today", "Yesterday" or "9 Dec 2026". */
export function prettyDate(dateStr: string, today: string = toDateStr()): string {
  if (dateStr === today) return 'Today';
  if (dateStr === addDays(today, -1)) return 'Yesterday';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** Friendly relative label for an ISO / local-stamp time. */
export function prettyStamp(stamp: string): string {
  if (!stamp) return 'never';
  const [date, time = ''] = stamp.split(' ');
  return `${prettyDate(date)} ${time.slice(0, 5)}`.trim();
}

/**
 * Google Sheets serial date (days since 1899-12-30) -> 'YYYY-MM-DD'.
 * Only used when someone types a real date into the sheet by hand.
 */
export function sheetSerialToDate(serial: number): string {
  const ms = Math.round((serial - 25569) * 86400 * 1000);
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/** Fraction-of-day (0.5 = 12:00) -> 'HH:MM'. */
export function sheetFractionToTime(fraction: number): string {
  const totalMin = Math.round((fraction % 1) * 24 * 60);
  return `${pad2(Math.floor(totalMin / 60) % 24)}:${pad2(totalMin % 60)}`;
}
