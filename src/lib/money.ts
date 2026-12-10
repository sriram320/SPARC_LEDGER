/** Money helpers. All arithmetic happens in integer paise. */

/**
 * Parse user input ("2,000", "₹ 1200.5", "400") into paise.
 * Returns null for empty or invalid input (more than 2 decimals, letters, negatives).
 */
export function toPaise(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    return Math.round(input * 100);
  }
  const cleaned = input.replace(/[₹,\s]/g, '');
  if (cleaned === '' || cleaned === '.') return null;
  if (!/^\d*(\.\d{0,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  const rupees = whole === '' ? 0 : parseInt(whole, 10);
  const paise = parseInt((frac + '00').slice(0, 2), 10);
  return rupees * 100 + paise;
}

/** Paise -> rupees as a JS number with 2 decimals (for writing to Sheets). */
export function paiseToRupees(paise: number): number {
  return Math.round(paise) / 100;
}

/** Paise -> plain editable string: 40000 -> "400", 40050 -> "400.50". */
export function paiseToInput(paise: number): string {
  if (!paise) return '';
  const r = Math.abs(paise);
  const whole = Math.floor(r / 100);
  const frac = r % 100;
  return (paise < 0 ? '-' : '') + (frac ? `${whole}.${String(frac).padStart(2, '0')}` : `${whole}`);
}

/** Indian digit grouping: 1234567 -> "12,34,567". */
function groupIndian(n: number): string {
  const s = String(n);
  if (s.length <= 3) return s;
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${last3}`;
}

/**
 * Format paise as INR: 200000 -> "₹2,000", 40050 -> "₹400.50".
 * `alwaysDecimals` forces ".00".
 */
export function formatINR(paise: number, opts: { alwaysDecimals?: boolean; signed?: boolean } = {}): string {
  const neg = paise < 0;
  const abs = Math.abs(Math.round(paise));
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const decimals = frac || opts.alwaysDecimals ? `.${String(frac).padStart(2, '0')}` : '';
  const sign = neg ? '−' : opts.signed && abs > 0 ? '+' : '';
  return `${sign}₹${groupIndian(whole)}${decimals}`;
}

export function sumPaise(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}
