/** Unit tests for the inventory logic in the app (run: npm test). */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildLines, matches, onHand, signedQty, splitSerials, stockLevel, stockList, stockOps, toOrder, toQty, type LineDraft } from '../src/domain/inventory';
import { toPaise } from '../src/lib/money';
import type { Inventory, InventoryItem, StockMove } from '../src/types';

const item = (id: string, p: Partial<InventoryItem> = {}): InventoryItem => ({
  id, name: id, sku: id.toUpperCase(), category: 'General', unit: 'pcs', costPaise: 1000, minQty: 0, maxQty: 0, vendor: '', notes: '',
  tracking: 'NONE', active: true, createdAt: '', updatedAt: '', ...p,
});
const inv: Inventory = {
  asOf: '',
  items: [item('bolt', { minQty: 10, maxQty: 50, vendor: 'Acme' }), item('resin', { tracking: 'LOT', unit: 'kg' }), item('cell', { tracking: 'SERIAL' })],
  quants: [
    { itemId: 'bolt', location: 'Store', lot: '', qty: 6 },
    { itemId: 'bolt', location: 'Lab', lot: '', qty: 2 },
    { itemId: 'resin', location: 'Store', lot: 'L1', qty: 1.5 },
    { itemId: 'cell', location: 'Store', lot: 'A1', qty: 1 },
    { itemId: 'cell', location: 'Store', lot: 'A2', qty: 1 },
  ],
  moves: [],
  locations: ['Store', 'Lab'],
};
const draft = (itemId: string, p: Partial<LineDraft> = {}): LineDraft => ({ key: itemId, itemId, qty: '', cost: '', lot: '', serials: [], newSerials: '', ...p });
const build = (kind: Parameters<typeof buildLines>[0], ds: LineDraft[], at = 'Store') => buildLines(kind, ds, inv, at, toPaise);

describe('inventory: quantities', () => {
  it('reads typed quantities', () => {
    assert.deepEqual(['5', '1.25', '1,200', '0', '', 'abc', '-3', '1.2345'].map(toQty), [5, 1.25, 1200, 0, null, null, null, null]);
  });
  it('adds up what is on hand, per place and lot', () => {
    assert.equal(onHand(inv, 'bolt'), 8);
    assert.equal(onHand(inv, 'bolt', 'Lab'), 2);
    assert.equal(onHand(inv, 'resin', 'Store', 'L2'), 0);
  });
  it('shows low and out of stock, and how much to buy', () => {
    const bolt = inv.items[0]!;
    assert.deepEqual([0, 10, 11].map((q) => stockLevel(bolt, q)), ['OUT', 'LOW', 'OK']);
    assert.deepEqual([0, 10, 11].map((q) => toOrder(bolt, q)), [50, 40, 0]);
    assert.equal(toOrder(item('x'), 0), 0);
  });
  it('values the stock and searches it', () => {
    assert.deepEqual(stockList(inv).map((l) => [l.item.id, l.qty, l.valuePaise]), [['bolt', 8, 8000], ['cell', 2, 2000], ['resin', 1.5, 1500]]);
    assert.equal(matches(inv.items[0]!, 'acme bol'), true);
    assert.equal(matches(inv.items[0]!, 'resin'), false);
  });
});

describe('inventory: the operation form', () => {
  it('plain items', () => {
    assert.deepEqual(build('RECEIPT', [draft('bolt', { qty: '5', cost: '12.50' })]), [{ itemId: 'bolt', qty: 5, unitCostPaise: 1250 }]);
    assert.deepEqual(build('ADJUST', [draft('bolt', { qty: '0' })]), [{ itemId: 'bolt', qty: 0 }]);
    assert.throws(() => build('ISSUE', [draft('bolt', { qty: '7' })]), /Only 6 pcs of bolt in Store/);
    assert.throws(() => build('ISSUE', [draft('bolt')]), /Enter the quantity/);
    assert.throws(() => build('RECEIPT', [draft('bolt', { qty: '5', cost: 'x' })]), /Check the cost/);
    assert.throws(() => build('RECEIPT', []), /at least one/);
  });
  it('lots', () => {
    assert.throws(() => build('RECEIPT', [draft('resin', { qty: '1' })]), /lot number/);
    assert.throws(() => build('ISSUE', [draft('resin', { qty: '1', lot: 'L1' }), draft('resin', { qty: '1', lot: 'L1' })]), /Only 1.5 kg/);
    assert.deepEqual(build('ISSUE', [draft('resin', { qty: '1', lot: 'L1' })]), [{ itemId: 'resin', qty: 1, lot: 'L1' }]);
  });
  it('serial numbers', () => {
    assert.deepEqual(splitSerials('A1\nA2, A1;  B 3 '), ['A1', 'A2', 'B 3']);
    assert.deepEqual(build('ISSUE', [draft('cell', { serials: ['A1', 'gone'] })]), [{ itemId: 'cell', lot: 'A1', qty: 1 }]);
    assert.throws(() => build('ISSUE', [draft('cell')]), /Choose the serial/);
    assert.deepEqual(build('ADJUST', [draft('cell', { serials: ['A1'], newSerials: 'A9' })]), [
      { itemId: 'cell', lot: 'A1', qty: 1 },
      { itemId: 'cell', lot: 'A2', qty: 0 },
      { itemId: 'cell', lot: 'A9', qty: 1 },
    ]);
  });
});

describe('inventory: history', () => {
  const move = (p: Partial<StockMove>): StockMove => ({
    id: 'm', opId: 'o1', ref: 'IN/00001', kind: 'RECEIPT', itemId: 'bolt', lot: '', qty: 2, from: '', to: 'Store', unitCostPaise: 0, date: '', time: '',
    partner: '', note: '', byName: '', createdAt: '', status: 'ACTIVE', ...p,
  });
  it('groups moves into operations and signs the quantities', () => {
    const ops = stockOps([move({ id: 'a' }), move({ id: 'b' }), move({ id: 'c', opId: 'o2', status: 'VOID' })]);
    assert.deepEqual(ops.map((o) => [o.id, o.moves.length, o.cancelled]), [['o1', 2, false], ['o2', 1, true]]);
    assert.deepEqual([move({}), move({ from: 'Store', to: '' }), move({ from: 'Store', to: 'Lab' })].map(signedQty), ['+2', '−2', '2']);
  });
});
