/**
 * INVENTORY (Level 1 only). Works like Odoo's: stock is never typed over, every
 * change is a move, and the server adds the moves up into what is on hand.
 * This file is the app's side: totals, alerts, and checking a form before it is
 * sent (apps-script/Code.gs checks every operation again).
 */
import type { Inventory, InventoryItem, Quant, StockKind, StockMove, Tracking } from '../types';

export interface KindInfo {
  /** Button. */
  label: string;
  /** In the history. */
  done: string;
  /** Takes stock out of one of our locations / puts it into one. */
  takes: boolean;
  adds: boolean;
  /** Question for the other party ('' = not asked). */
  partner: string;
  hint: string;
}

export const STOCK_KINDS: Record<StockKind, KindInfo> = {
  RECEIPT: { label: 'Receive', done: 'Received', takes: false, adds: true, partner: 'Vendor', hint: 'New stock coming in, for example a purchase.' },
  ISSUE: { label: 'Issue', done: 'Issued', takes: true, adds: false, partner: 'Given to (person or project)', hint: 'Stock going out to a person or project.' },
  RETURN: { label: 'Return', done: 'Returned', takes: false, adds: true, partner: 'Returned by', hint: 'Something that was issued comes back.' },
  TRANSFER: { label: 'Transfer', done: 'Transferred', takes: true, adds: true, partner: '', hint: 'From one of your locations to another.' },
  ADJUST: { label: 'Count', done: 'Counted', takes: false, adds: true, partner: '', hint: 'Type what is really there. The app corrects the difference.' },
  SCRAP: { label: 'Scrap', done: 'Scrapped', takes: true, adds: false, partner: '', hint: 'Damaged, expired or lost items.' },
};
export const KIND_ORDER: StockKind[] = ['RECEIPT', 'ISSUE', 'RETURN', 'TRANSFER', 'ADJUST', 'SCRAP'];

export const UNITS = ['pcs', 'set', 'box', 'pack', 'pair', 'roll', 'sheet', 'kg', 'g', 'L', 'ml', 'm', 'cm', 'mm', 'sq m'];
export const TRACKING_NAMES: Record<Tracking, string> = {
  NONE: 'No tracking',
  LOT: 'By lot / batch',
  SERIAL: 'By serial number',
};

// ------------------------------------------------------------------ quantities

export const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** "2", "1.5", "1,200" → number (up to 3 decimals). Empty or invalid → null. */
export function toQty(input: string): number | null {
  const s = input.replace(/[,\s]/g, '');
  if (!/^\d+(\.\d{0,3})?$|^\.\d{1,3}$/.test(s)) return null;
  return Number(s);
}

export const formatQty = (n: number, unit = '') => `${round3(n)}${unit ? ` ${unit}` : ''}`;

type Stock = Pick<Inventory, 'quants'>;

export function quantsOf(inv: Stock, itemId: string, location?: string): Quant[] {
  return inv.quants
    .filter((q) => q.itemId === itemId && q.qty !== 0 && (location === undefined || q.location === location))
    .sort((a, b) => a.location.localeCompare(b.location) || a.lot.localeCompare(b.lot));
}

export function onHand(inv: Stock, itemId: string, location?: string, lot?: string): number {
  return round3(quantsOf(inv, itemId, location).reduce((s, q) => (lot === undefined || q.lot === lot ? s + q.qty : s), 0));
}

// ------------------------------------------------------------------ alerts & value

export type StockLevel = 'OUT' | 'LOW' | 'OK';

export function stockLevel(item: Pick<InventoryItem, 'minQty'>, qty: number): StockLevel {
  if (qty <= 0) return 'OUT';
  return item.minQty > 0 && qty <= item.minQty ? 'LOW' : 'OK';
}

/** Reorder rule: at or below "Reorder at" → buy enough to reach "Fill up to". 0 = nothing to buy. */
export function toOrder(item: Pick<InventoryItem, 'minQty' | 'maxQty'>, qty: number): number {
  if (item.minQty <= 0 || qty > item.minQty) return 0;
  return Math.max(0, round3(Math.max(item.maxQty, item.minQty) - qty));
}

export interface StockLine {
  item: InventoryItem;
  qty: number;
  valuePaise: number;
  level: StockLevel;
}

export function stockList(inv: Inventory): StockLine[] {
  const totals = new Map<string, number>();
  for (const q of inv.quants) totals.set(q.itemId, round3((totals.get(q.itemId) ?? 0) + q.qty));
  return inv.items
    .map((item) => {
      const qty = totals.get(item.id) ?? 0;
      return { item, qty, valuePaise: Math.round(qty * item.costPaise), level: stockLevel(item, qty) };
    })
    .sort((a, b) => a.item.name.localeCompare(b.item.name));
}

export function matches(item: InventoryItem, search: string): boolean {
  const text = `${item.name} ${item.sku} ${item.category} ${item.vendor}`.toLowerCase();
  return search
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/** Plain-text stock list for sharing. */
export function stockReport(lines: StockLine[], title: string): string {
  const out = [title];
  let category = '';
  for (const l of [...lines].sort((a, b) => a.item.category.localeCompare(b.item.category) || a.item.name.localeCompare(b.item.name))) {
    if (l.item.category !== category) {
      category = l.item.category;
      out.push('', category.toUpperCase());
    }
    out.push(`${l.item.name} (${l.item.sku}): ${formatQty(l.qty, l.item.unit)}${l.level === 'OUT' ? ', OUT OF STOCK' : l.level === 'LOW' ? ', LOW' : ''}`);
  }
  return out.join('\n');
}

/** What to buy, per reorder rule. */
export function orderReport(lines: StockLine[]): string {
  return lines
    .filter((l) => toOrder(l.item, l.qty) > 0)
    .map((l) => `${l.item.name} (${l.item.sku}): ${formatQty(toOrder(l.item, l.qty), l.item.unit)}${l.item.vendor ? `, from ${l.item.vendor}` : ''}`)
    .join('\n');
}

// ------------------------------------------------------------------ history

export interface StockOp {
  id: string;
  ref: string;
  kind: StockKind;
  date: string;
  time: string;
  from: string;
  to: string;
  partner: string;
  note: string;
  byName: string;
  cancelled: boolean;
  moves: StockMove[];
}

/** Moves grouped into the operations they were recorded in, newest first. */
export function stockOps(moves: StockMove[]): StockOp[] {
  const byId = new Map<string, StockOp>();
  for (const m of moves) {
    const op = byId.get(m.opId);
    if (op) {
      op.moves.push(m);
      continue;
    }
    byId.set(m.opId, {
      id: m.opId, ref: m.ref, kind: m.kind, date: m.date, time: m.time,
      from: m.kind === 'ADJUST' ? '' : m.from,
      to: m.kind === 'ADJUST' ? m.to || m.from : m.to,
      partner: m.partner, note: m.note, byName: m.byName, cancelled: m.status === 'VOID', moves: [m],
    });
  }
  return [...byId.values()];
}

/** "+5", "−2", or "5" when it only changed place. */
export function signedQty(m: Pick<StockMove, 'qty' | 'from' | 'to'>): string {
  const sign = m.qty === 0 || (m.from && m.to) ? '' : m.to ? '+' : '−';
  return `${sign}${formatQty(m.qty)}`;
}

/** "Main store → Lab", "Main store", "→ Lab" */
export function route(op: Pick<StockOp, 'kind' | 'from' | 'to'>): string {
  if (op.from && op.to) return `${op.from} → ${op.to}`;
  return op.from || op.to;
}

// ------------------------------------------------------------------ the operation form

/** One line as typed in the form. */
export interface LineDraft {
  key: string;
  itemId: string;
  qty: string;
  /** Receive only: what one unit cost, in rupees ('' = the item's usual cost). */
  cost: string;
  lot: string;
  /** Serial numbers ticked from the ones in stock. */
  serials: string[];
  /** New serial numbers, one per line. */
  newSerials: string;
}

export interface OperationLine {
  itemId: string;
  qty: number;
  lot?: string;
  unitCostPaise?: number;
}

export interface StockOperation {
  id: string;
  kind: StockKind;
  date: string;
  time: string;
  from: string;
  to: string;
  partner: string;
  note: string;
  lines: OperationLine[];
}

export function splitSerials(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\n,;]+/)
        .map((s) => s.trim().replace(/\s+/g, ' '))
        .filter(Boolean),
    ),
  ];
}

/** Turns the form into lines for the server, or throws with what is wrong. */
export function buildLines(
  kind: StockKind,
  drafts: LineDraft[],
  inv: Inventory,
  location: string,
  parseCost: (s: string) => number | null,
): OperationLine[] {
  if (!drafts.length) throw new Error('Add at least one item.');
  const takes = STOCK_KINDS[kind].takes;
  const lines: OperationLine[] = [];
  const used = new Map<string, number>();

  for (const d of drafts) {
    const item = inv.items.find((i) => i.id === d.itemId);
    if (!item) throw new Error('An item in this list no longer exists.');
    let unitCostPaise: number | undefined;
    if (kind === 'RECEIPT' && d.cost.trim()) {
      const p = parseCost(d.cost);
      if (p === null) throw new Error(`Check the cost of ${item.name}.`);
      unitCostPaise = p;
    }
    const cost = unitCostPaise === undefined ? {} : { unitCostPaise };

    if (item.tracking === 'SERIAL') {
      const inStock = quantsOf(inv, item.id, location).map((q) => q.lot);
      const ticked = d.serials.filter((s) => inStock.includes(s));
      const fresh = takes ? [] : splitSerials(d.newSerials);
      if (kind === 'ADJUST') {
        for (const lot of inStock) lines.push({ itemId: item.id, lot, qty: ticked.includes(lot) ? 1 : 0 });
        for (const lot of fresh.filter((s) => !inStock.includes(s))) lines.push({ itemId: item.id, lot, qty: 1 });
        if (!inStock.length && !fresh.length) throw new Error(`Enter the serial numbers of ${item.name}.`);
        continue;
      }
      const serials = takes ? ticked : fresh;
      if (!serials.length) throw new Error(`${takes ? 'Choose' : 'Enter'} the serial numbers of ${item.name}.`);
      for (const lot of serials) lines.push({ itemId: item.id, lot, qty: 1, ...cost });
      continue;
    }

    const qty = toQty(d.qty);
    if (qty === null || (qty === 0 && kind !== 'ADJUST')) throw new Error(`Enter the quantity of ${item.name}.`);
    const lot = item.tracking === 'LOT' ? d.lot.trim().replace(/\s+/g, ' ') : '';
    if (item.tracking === 'LOT' && !lot) throw new Error(`Enter the lot number of ${item.name}.`);
    if (takes) {
      const key = JSON.stringify([item.id, lot]);
      const total = round3((used.get(key) ?? 0) + qty);
      used.set(key, total);
      const have = onHand(inv, item.id, location, lot);
      if (total > have) {
        throw new Error(`Only ${formatQty(have, item.unit)} of ${item.name}${lot ? ` (lot ${lot})` : ''} in ${location}.`);
      }
    }
    lines.push({ itemId: item.id, qty, ...(lot ? { lot } : {}), ...cost });
  }
  return lines;
}
