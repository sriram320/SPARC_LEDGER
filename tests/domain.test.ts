/**
 * Unit tests for the money logic (run: npm test).
 * Pure TypeScript — no device or Google account needed.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { budgetUsage, companyCover, primaryBudget } from '../src/domain/budget';
import { firstOf, txnHistory } from '../src/domain/history';
import { computeBalances } from '../src/domain/ledger';
import { parseBillText } from '../src/domain/receiptParse';
import { planSettlement, simplifyDebts } from '../src/domain/settle';
import { computeShares, equalShares, netSplittable } from '../src/domain/split';
import { pairwiseNet, relationsOf, spendStats } from '../src/domain/stats';
import { canEditTxn, canRecordSettlement, effectiveLevel, permsFor } from '../src/domain/access';
import { formatINR, toPaise } from '../src/lib/money';
import { COMPANY_ID, type Budget, type Member, type Transaction } from '../src/types';

const m = (id: string, name: string, level: 1 | 2 | 3 = 2, extra: Partial<Member> = {}): Member => ({
  id,
  name,
  email: `${id}@sparc.test`,
  emoji: '',
  photoUrl: '',
  accounts: [],
  level,
  adminUntil: '',
  status: 'ACTIVE',
  isOwner: false,
  requestedAt: '',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...extra,
});
const MEMBERS = [m('uday', 'Uday', 1, { isOwner: true }), m('rahul', 'Rahul'), m('arjun', 'Arjun'), m('priya', 'Priya')];

let seq = 0;
function txn(p: Partial<Transaction>): Transaction {
  seq += 1;
  return {
    id: `t${seq}`,
    entryType: 'EXPENSE',
    date: '2026-12-09',
    time: '13:00',
    paidById: 'uday',
    accountType: 'PERSONAL',
    bankDetails: '',
    category: 'Food',
    description: '',
    totalPaise: 0,
    sponsoredPaise: 0,
    splitType: 'EQUAL',
    shares: [],
    loggedBy: 'test',
    createdAt: '2026-12-09T07:30:00.000Z',
    updatedAt: '2026-12-09T07:30:00.000Z',
    status: 'ACTIVE',
    syncStatus: 'PENDING',
    syncedAt: '',
    syncError: '',
    receipt: null,
    ...p,
  };
}
const settle = (from: string, to: string, amt: number) =>
  txn({ entryType: 'SETTLEMENT', paidById: from, totalPaise: amt, shares: [{ memberId: to, amountPaise: amt }], category: 'Settlement' });

describe('money helpers', () => {
  it('parses rupee input into paise', () => {
    assert.equal(toPaise('2,000'), 200000);
    assert.equal(toPaise('₹ 1200.5'), 120050);
    assert.equal(toPaise('400'), 40000);
    assert.equal(toPaise('1.234'), null);
    assert.equal(toPaise('abc'), null);
    assert.equal(toPaise(''), null);
  });
  it('formats with Indian digit grouping', () => {
    assert.equal(formatINR(12345678), '₹1,23,456.78');
    assert.equal(formatINR(200000), '₹2,000');
    assert.equal(formatINR(-45000), '−₹450');
  });
});

describe('split', () => {
  it('Net Splittable = Total − Company Sponsored', () => {
    assert.equal(netSplittable(200000, 80000), 120000);
    assert.equal(netSplittable(50000, 50000), 0);
  });
  it('equal split never loses a paisa', () => {
    const s = equalShares(10000, ['a', 'b', 'c']);
    assert.deepEqual(s.map((x) => x.amountPaise), [3334, 3333, 3333]);
  });
  it('percent split sums exactly and validates 100%', () => {
    const ok = computeShares({ netPaise: 100000, splitType: 'PERCENT', participantIds: ['a', 'b', 'c'], percent: { a: '33.33', b: '33.33', c: '33.34' } });
    assert.equal(ok.error, null);
    assert.equal(ok.shares.reduce((a, s) => a + s.amountPaise, 0), 100000);
    const bad = computeShares({ netPaise: 100000, splitType: 'PERCENT', participantIds: ['a', 'b'], percent: { a: '50', b: '40' } });
    assert.match(bad.error!, /90%/);
  });
  it('exact split reports what is left to assign', () => {
    const r = computeShares({ netPaise: 120000, splitType: 'EXACT', participantIds: ['a', 'b'], exact: { a: '500', b: '500' } });
    assert.match(r.error!, /₹200 still to assign/);
  });
});

describe('ledger — spec example (₹2,000 food bill, ₹800 sponsored, Uday paid personally)', () => {
  const shares = equalShares(120000, ['uday', 'rahul', 'arjun']);
  const bill = txn({ totalPaise: 200000, sponsoredPaise: 80000, shares });
  const b = computeBalances([bill], MEMBERS);

  it('splits the remaining ₹1,200 as ₹400 each', () => {
    assert.deepEqual(shares.map((s) => s.amountPaise), [40000, 40000, 40000]);
  });
  it('Rahul and Arjun each owe Uday ₹400', () => {
    assert.equal(b.memberNet.uday, 80000);
    assert.equal(b.memberNet.rahul, -40000);
    assert.equal(b.memberNet.arjun, -40000);
    assert.deepEqual(
      b.transfers.map((t) => `${t.fromId}->${t.toId}:${t.amountPaise}`).sort(),
      ['arjun->uday:40000', 'rahul->uday:40000'],
    );
  });
  it('the Company owes Uday the ₹800 sponsored part', () => {
    assert.equal(b.company.sponsoredViaPersonalPaise, 80000);
    assert.equal(b.company.outstandingReimbursementPaise, 80000);
    assert.deepEqual(b.company.positions, [{ memberId: 'uday', amountPaise: 80000 }]);
  });
  it('settlements and reimbursements clear the balances', () => {
    const after = computeBalances(
      [bill, settle('rahul', 'uday', 40000), settle('arjun', 'uday', 40000), settle(COMPANY_ID, 'uday', 80000)],
      MEMBERS,
    );
    assert.equal(after.transfers.length, 0);
    assert.equal(after.company.positions.length, 0);
    assert.equal(after.company.outstandingReimbursementPaise, 0);
  });
  it('pairwise view shows who owes whom directly', () => {
    const rel = relationsOf('uday', pairwiseNet([bill]));
    assert.deepEqual(
      rel.map((r) => `${r.otherId}:${r.amountPaise}`).sort(),
      ['COMPANY:80000', 'arjun:40000', 'rahul:40000'],
    );
  });
});

describe('ledger — company account', () => {
  it('a fully sponsored company-account purchase is pure company spend', () => {
    const b = computeBalances([txn({ accountType: 'COMPANY', totalPaise: 50000, sponsoredPaise: 50000, category: 'Amenities' })], MEMBERS);
    assert.equal(b.company.companyAccountSpendPaise, 50000);
    assert.equal(b.company.byHolder[0].memberId, 'uday');
    assert.equal(b.transfers.length, 0);
    assert.equal(b.company.positions.length, 0);
  });
  it('unsponsored shares of a company-paid bill are owed to the Company', () => {
    const b = computeBalances(
      [txn({ accountType: 'COMPANY', totalPaise: 120000, shares: equalShares(120000, ['uday', 'rahul', 'arjun']) })],
      MEMBERS,
    );
    assert.equal(b.company.recoverablePaise, 120000);
    assert.equal(b.company.positions.length, 3);
    assert.ok(b.company.positions.every((p) => p.amountPaise === -40000));
    assert.equal(b.memberNet.uday, 0); // nothing between members
  });
  it('deleted (VOID) entries are ignored', () => {
    const b = computeBalances([txn({ totalPaise: 90000, shares: equalShares(90000, ['rahul']), status: 'VOID' })], MEMBERS);
    assert.equal(b.transfers.length, 0);
  });
});

describe('debt simplification', () => {
  it('collapses a chain A→B→C into a single payment', () => {
    const t = simplifyDebts({ a: -10000, b: 0, c: 10000 });
    assert.deepEqual(t, [{ fromId: 'a', toId: 'c', amountPaise: 10000 }]);
  });
  it('needs at most n−1 payments', () => {
    const t = simplifyDebts({ a: -5000, b: -3000, c: 6000, d: 2000 });
    assert.ok(t.length <= 3);
    assert.equal(t.reduce((s, x) => s + x.amountPaise, 0), 8000);
  });
});

describe('custom (part) settlements', () => {
  it('a full settlement clears the whole debt', () => {
    assert.deepEqual(planSettlement(15000, 'FULL', null), { amountPaise: 15000, remainingPaise: 0, error: null });
  });
  it('paying ₹100 of ₹150 leaves ₹50 owed', () => {
    assert.deepEqual(planSettlement(15000, 'CUSTOM', 10000), { amountPaise: 10000, remainingPaise: 5000, error: null });
  });
  it('a custom amount equal to the debt settles it fully', () => {
    assert.equal(planSettlement(9733, 'CUSTOM', 9733).remainingPaise, 0);
  });
  it('refuses nothing, zero, or more than is owed', () => {
    assert.equal(planSettlement(15000, 'CUSTOM', null).error, 'Enter an amount');
    assert.equal(planSettlement(15000, 'CUSTOM', 0).error, 'Enter an amount');
    assert.equal(planSettlement(15000, 'CUSTOM', 15001).error, 'More than what is owed');
  });
  it('a part payment between members leaves the rest in the balances', () => {
    const lunch = txn({ totalPaise: 30000, shares: equalShares(30000, ['uday', 'rahul']) }); // Rahul owes Uday ₹150
    const b = computeBalances([lunch, settle('rahul', 'uday', 10000)], MEMBERS);
    assert.deepEqual(b.transfers, [{ fromId: 'rahul', toId: 'uday', amountPaise: 5000 }]);
  });
  it('a part reimbursement leaves the rest owed by the Company', () => {
    // Uday paid ₹5000 the company sponsors in full; the company pays back ₹2000 now.
    const bill = txn({ totalPaise: 500000, sponsoredPaise: 500000, shares: [] });
    const b = computeBalances([bill, settle(COMPANY_ID, 'uday', 200000)], MEMBERS);
    assert.equal(b.company.outstandingReimbursementPaise, 300000);
    assert.equal(b.company.positions.find((p) => p.memberId === 'uday')?.amountPaise, 300000);
  });
});

describe('dashboard stats & budgets', () => {
  const list = [
    txn({ totalPaise: 200000, sponsoredPaise: 80000, shares: equalShares(120000, ['uday', 'rahul', 'arjun']) }),
    txn({ accountType: 'COMPANY', totalPaise: 50000, sponsoredPaise: 50000, category: 'Amenities', date: '2026-12-02' }),
    txn({ totalPaise: 30000, paidById: 'rahul', shares: equalShares(30000, ['rahul', 'priya']), category: 'Travel', date: '2026-11-30' }),
  ];
  it('splits company vs personal expenditure for a month', () => {
    const s = spendStats(list, 'MONTH', '2026-12-15');
    assert.equal(s.totalPaise, 250000);
    assert.equal(s.companyCostPaise, 130000);
    assert.equal(s.personalCostPaise, 120000);
    assert.equal(s.paidFromCompanyPaise, 50000);
  });
  it('tracks budget usage by category and funding', () => {
    const food: Budget = {
      id: 'b1', name: 'Food', category: 'Food', funding: 'ALL', period: 'MONTHLY', amountPaise: 500000,
      startDate: '', endDate: '', active: true, updatedAt: '',
    };
    const u = budgetUsage(food, list, '2026-12-09');
    assert.equal(u.spentPaise, 200000);
    assert.equal(u.remainingPaise, 300000);
    const companyOnly = budgetUsage({ ...food, category: '', funding: 'COMPANY' }, list, '2026-12-09');
    assert.equal(companyOnly.spentPaise, 130000);
    assert.equal(primaryBudget([food])?.id, 'b1');
  });
});

describe('company budget cap (sponsorship)', () => {
  const food = (p: Partial<Budget>): Budget => ({
    id: 'cb', name: 'Food — company', category: 'Food', funding: 'COMPANY', period: 'MONTHLY', amountPaise: 20000,
    startDate: '', endDate: '', active: true, updatedAt: '', ...p,
  });
  it('the company covers up to its budget and the rest is split', () => {
    const cover = companyCover([food({})], [], 'Food', '2026-12-09');
    assert.equal(cover.paise, 20000); // ₹200 limit, nothing used yet
    const sponsored = Math.min(60000, cover.paise); // ₹600 bill
    assert.equal(netSplittable(60000, sponsored), 40000); // ₹400 split
  });
  it('spending already sponsored this month reduces what is left', () => {
    const used = txn({ category: 'Food', totalPaise: 15000, sponsoredPaise: 15000 });
    assert.equal(companyCover([food({})], [used], 'Food', '2026-12-09').paise, 5000);
  });
  it('once the budget is used up, nothing is covered', () => {
    const used = txn({ category: 'Food', totalPaise: 25000, sponsoredPaise: 20000 });
    assert.equal(companyCover([food({})], [used], 'Food', '2026-12-09').paise, 0);
  });
  it('editing an entry does not count its own old sponsorship', () => {
    const self = txn({ id: 'me', category: 'Food', totalPaise: 15000, sponsoredPaise: 15000 });
    assert.equal(companyCover([food({})], [self], 'Food', '2026-12-09', 'me').paise, 20000);
  });
  it('with no company budget for the category, nothing is covered', () => {
    assert.equal(companyCover([food({})], [], 'Travel', '2026-12-09').paise, 0);
    assert.equal(companyCover([food({ funding: 'ALL' })], [], 'Food', '2026-12-09').paise, 0);
  });
  it('an all-category company budget covers any category, and the tightest limit wins', () => {
    const all = food({ id: 'all', category: '', amountPaise: 10000 });
    assert.equal(companyCover([food({}), all], [], 'Food', '2026-12-09').paise, 10000);
    assert.equal(companyCover([all], [], 'Travel', '2026-12-09').paise, 10000);
  });
  it('a budget for another month does not apply', () => {
    assert.equal(companyCover([food({ period: 'CUSTOM', startDate: '2026-11-01', endDate: '2026-11-30' })], [], 'Food', '2026-12-09').paise, 0);
  });
});

describe('bill text extraction (OCR parsing)', () => {
  it('reads total, date and merchant from a restaurant bill', () => {
    const p = parseBillText(
      [
        'PANCHAMI GARDEN RESTAURANT',
        'GSTIN: 29ABCDE1234F1Z5',
        'Tax Invoice',
        'Date: 09/12/2026  Time: 13:45',
        'Bill No: 4521',
        'Veg Thali     2    480.00',
        'Sub Total          1,700.00',
        'CGST 2.5%            42.50',
        'SGST 2.5%            42.50',
        'Grand Total        2,000.00',
        'Thank you! Visit again',
      ].join('\n'),
    );
    assert.equal(p.totalPaise, 200000);
    assert.equal(p.date, '2026-12-09');
    assert.equal(p.merchant, 'Panchami Garden Restaurant');
  });
  it('ignores "Total Qty" and handles Rs. amounts', () => {
    const p = parseBillText('Sri Krishna Hardware\n12-Dec-2026\nCable 3m  2  300\nTotal Qty: 3\nTOTAL Rs. 845.50');
    assert.equal(p.totalPaise, 84550);
    assert.equal(p.date, '2026-12-12');
    assert.equal(p.merchant, 'Sri Krishna Hardware');
  });
});

describe('access levels', () => {
  const today = '2026-12-09';
  it('owner is always admin; pending / removed people have no access', () => {
    assert.equal(effectiveLevel(MEMBERS[0], today), 1);
    assert.equal(effectiveLevel(m('x', 'X', 2, { status: 'PENDING' }), today), 0);
    assert.equal(effectiveLevel(m('x', 'X', 1, { status: 'REMOVED' }), today), 0);
  });
  it('temporary admin drops to member after the end date', () => {
    const temp = m('t', 'Temp', 1, { adminUntil: '2026-12-10' });
    assert.equal(effectiveLevel(temp, '2026-12-10'), 1);
    assert.equal(effectiveLevel(temp, '2026-12-11'), 2);
  });
  it('viewers cannot log; members settle only their own debts and never with the company', () => {
    assert.equal(permsFor(m('v', 'V', 3), today).canLog, false);
    assert.equal(canRecordSettlement('rahul', 'uday', 'rahul', 2), true);
    assert.equal(canRecordSettlement('uday', 'rahul', 'rahul', 2), true);
    assert.equal(canRecordSettlement('arjun', 'priya', 'rahul', 2), false);
    assert.equal(canRecordSettlement('rahul', COMPANY_ID, 'rahul', 2), false);
    assert.equal(canRecordSettlement('arjun', 'priya', 'uday', 1), true);
  });
  it('members edit only spends they paid from a personal account', () => {
    assert.equal(canEditTxn(txn({ paidById: 'rahul' }), 'rahul', 2), true);
    assert.equal(canEditTxn(txn({ paidById: 'uday' }), 'rahul', 2), false);
    assert.equal(canEditTxn(txn({ paidById: 'rahul', accountType: 'COMPANY' }), 'rahul', 2), false);
    assert.equal(canEditTxn(txn({ paidById: 'rahul' }), 'rahul', 3), false);
  });
});

describe('transaction history', () => {
  const list = [
    txn({ id: 'old', date: '2026-12-08', time: '09:00', totalPaise: 100_00, description: 'Lunch at Paradise' }),
    txn({ id: 'late', time: '18:00', totalPaise: 250_00, description: 'Cab', category: 'Travel', accountType: 'COMPANY' }),
    txn({ id: 'early', time: '08:00', totalPaise: 50_00, description: 'Tea' }),
    txn({ id: 'gone', time: '10:00', totalPaise: 999_00, status: 'VOID' }),
    txn({ id: 'paid', time: '20:00', entryType: 'SETTLEMENT', category: 'Settlement', totalPaise: 70_00, shares: [{ memberId: 'rahul', amountPaise: 70_00 }] }),
  ];

  it('lists everything, newest first, by day', () => {
    const h = txnHistory(list);
    assert.deepEqual(
      h.days.map((d) => [d.date, d.txns.map((t) => t.id)]),
      [['2026-12-09', ['paid', 'late', 'gone', 'early']], ['2026-12-08', ['old']]],
    );
    assert.equal(h.found, 5);
  });

  it('adds up spends and settlements separately, without deleted entries', () => {
    const h = txnHistory(list);
    assert.deepEqual([h.spentPaise, h.spends, h.settledPaise, h.settlements], [400_00, 3, 70_00, 1]);
    assert.equal(h.days[0].spentPaise, 300_00);
  });

  it('filters and searches', () => {
    assert.equal(txnHistory(list, 'SETTLEMENT').found, 1);
    assert.equal(txnHistory(list, 'EXPENSE').found, 4);
    assert.deepEqual(txnHistory(list, 'ALL', ' paradise LUNCH ').days[0].txns.map((t) => t.id), ['old']);
    assert.equal(txnHistory(list, 'ALL', 'rahul', (t) => t.shares.map((x) => x.memberId).join(' ')).found, 1);
    assert.deepEqual(txnHistory(list, 'ALL', 'nothing like this').days, []);
  });

  it('shows only the newest ones first', () => {
    const { days } = txnHistory(list);
    assert.deepEqual(firstOf(days, 2).map((d) => d.txns.length), [2]);
    assert.deepEqual(firstOf(days, 5).map((d) => d.txns.length), [4, 1]);
    // the day's total still counts the whole day
    assert.equal(firstOf(days, 2)[0].spentPaise, 300_00);
  });
});
