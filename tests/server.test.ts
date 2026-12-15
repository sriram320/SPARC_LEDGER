/**
 * Tests for the server rules in apps-script/Code.gs (the file that runs in
 * Google Apps Script), loaded here with an in-memory store instead of a sheet.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, it } from 'node:test';
import vm from 'node:vm';
import { computeBalances } from '../src/domain/ledger';
import type { Member, Transaction } from '../src/types';

type Rec = Record<string, unknown>;
type Gs = {
  handle_: (body: Rec, env: Rec) => Rec & { ok: boolean; error?: string; code?: string };
  normaliseMember_: (m: unknown) => Rec | null;
  OWNER_EMAILS: string[];
  SHEET_ID: string;
  TAB: Record<string, string>;
  memberExpenseRows_: (txns: unknown[], nameOf: (id: string) => string) => (string | number)[][];
  templateTabs_: () => { name: string }[];
  overviewSheet_: (end: string) => { rows: (string | number)[][] };
  billPhotoFormula_: (id: string) => string;
};

const gs = {} as Gs;
vm.createContext(gs);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8'), gs);
gs.OWNER_EMAILS = ['uday@sparc.test', 'uday.second@gmail.test'];

let tables: Record<string, Rec[]> = {};
let sheets: Record<string, { headers: string[]; rows: unknown[][] }> = {};
let props = { orgCode: '', companyAccounts: [] as string[] };
let logs: string[][] = []; // Activity_Log, newest first
let today = '2026-12-09';
const secret = 'test-secret';

const env = {
  load: () =>
    JSON.parse(
      JSON.stringify({
        members: (tables.members ?? []).map(gs.normaliseMember_),
        txns: tables.txns ?? [],
        budgets: tables.budgets ?? [],
        categories: tables.categories ?? [],
      }),
    ),
  loadInventory: () => JSON.parse(JSON.stringify({ items: tables.items ?? [], moves: tables.moves ?? [] })),
  writeTable: (name: string, headers: string[], rows: unknown[][]) => {
    sheets[name] = { headers, rows };
    const json = headers.indexOf('Record_JSON');
    const key = {
      Master_Ledger: 'txns',
      Members: 'members',
      Budgets: 'budgets',
      Categories: 'categories',
      Inventory: 'items',
      Stock_Moves: 'moves',
    }[name];
    if (key && json >= 0) tables[key] = rows.map((r) => JSON.parse(String(r[json])));
  },
  writeSummary: () => undefined,
  appendLog: (rows: string[][]) => {
    logs = [...JSON.parse(JSON.stringify(rows)), ...logs];
  },
  loadProps: () => JSON.parse(JSON.stringify(props)),
  saveProps: (p: typeof props) => {
    props = JSON.parse(JSON.stringify(p));
  },
  saveFile: () => ({ id: 'file1', url: 'https://drive.google.com/file/d/file1/view' }),
  verifyGoogle: (proof: { dev?: { email: string; name: string } }) => ({ email: proof.dev!.email, name: proof.dev!.name, picture: '' }),
  hmac: (s: string) => crypto.createHmac('sha256', secret).update(s).digest('base64url'),
  b64: (s: string) => Buffer.from(s, 'utf8').toString('base64url'),
  unb64: (s: string) => Buffer.from(s, 'base64url').toString('utf8'),
  ownerEmail: () => 'uday@sparc.test',
  uuid: () => crypto.randomUUID(),
  nowMs: () => Date.now(),
  nowIso: () => new Date().toISOString(),
  today: () => today,
  stamp: () => `${today} 12:00:00`,
  sheetUrl: () => 'https://docs.google.com/spreadsheets/d/x',
  withLock: <T>(fn: () => T) => fn(),
};

/** Results come from the sandbox's own Array/Object types: copy them out for deepEqual. */
const call = (body: Rec) => JSON.parse(JSON.stringify(gs.handle_(body, env))) as ReturnType<Gs['handle_']>;
async function login(email: string, name: string) {
  const r = call({ action: 'login', proof: { dev: { email, name } } });
  assert.equal(r.ok, true, r.error);
  return String(r.token);
}
const profile = (name: string) => ({ name, emoji: '🚀', photoUrl: '', accounts: ['HDFC'] });

let owner = '';
let ownerId = '';
async function joinAs(email: string, name: string, level: 1 | 2 | 3) {
  const token = await login(email, name);
  const j = call({ action: 'join', token, code: props.orgCode, ...profile(name) });
  assert.equal(j.ok, true, j.error);
  const id = String((j.me as Rec).id);
  const a = call({ action: 'admin.member', token: owner, memberId: id, patch: { status: 'ACTIVE', level } });
  assert.equal(a.ok, true, a.error);
  return { token, id };
}

function expense(p: Rec): Rec {
  return {
    id: crypto.randomUUID(),
    entryType: 'EXPENSE',
    date: '2026-12-09',
    time: '13:00',
    accountType: 'PERSONAL',
    bankDetails: 'UPI',
    category: 'Food',
    description: 'Lunch',
    totalPaise: 60000,
    sponsoredPaise: 0,
    splitType: 'EQUAL',
    status: 'ACTIVE',
    createdAt: '2026-12-09T07:30:00.000Z',
    updatedAt: '2026-12-09T07:30:00.000Z',
    receipt: null,
    ...p,
  };
}

const sync = (token: string, transactions: Rec[] = []) => call({ action: 'sync', token, push: { transactions } });

beforeEach(async () => {
  tables = {};
  sheets = {};
  logs = [];
  props = { orgCode: '', companyAccounts: [] };
  today = '2026-12-09';
  owner = await login('uday@sparc.test', 'Uday');
  const j = call({ action: 'join', token: owner, ...profile('Uday Kiran Reddy') });
  assert.equal(j.ok, true, j.error);
  ownerId = String((j.me as Rec).id);
});

describe('server: sign-in and joining', () => {
  it('the owner becomes Level 1 admin and gets an organisation code', () => {
    const me = tables.members[0];
    assert.equal(me.isOwner, true);
    assert.equal(me.level, 1);
    assert.equal(me.status, 'ACTIVE');
    assert.match(props.orgCode, /^SPARC-[A-Z0-9]{6}$/);
  });

  it("the owner's second Google account signs in as the same person", async () => {
    const t = await login('UDAY.SECOND@gmail.test', 'Uday (Gmail)');
    const r = call({ action: 'login', proof: { dev: { email: 'uday.second@gmail.test', name: 'Uday' } } });
    assert.equal(r.isOwner, true);
    assert.equal(r.email, 'uday@sparc.test');
    assert.equal((r.me as Rec).id, ownerId);
    const s = sync(t);
    assert.equal(s.ok, true, s.error);
    assert.equal(tables.members.length, 1);
  });

  it('Code.gs itself holds no owner e-mails or Sheet ID (they live in the private Config.gs)', () => {
    const fresh = {} as Gs;
    vm.createContext(fresh);
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8'), fresh);
    assert.equal(fresh.OWNER_EMAILS.length, 0);
    assert.equal(fresh.SHEET_ID, '');
    assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8'), /@gmail\.com'|sparclabs/);
  });

  const configFile = path.join(__dirname, '..', 'apps-script', 'Config.gs');
  it('Config.gs settings reach the server code', { skip: !fs.existsSync(configFile) && 'no private Config.gs here' }, () => {
    const fresh = {} as Gs & { settings_: () => { ownerEmails: string[]; sheetId: string } };
    vm.createContext(fresh);
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8'), fresh);
    vm.runInContext(fs.readFileSync(configFile, 'utf8'), fresh);
    const s = fresh.settings_();
    assert.ok(s.ownerEmails.length > 0);
    assert.ok(s.sheetId.length > 10);
  });

  it('rejects a forged or missing session token', () => {
    assert.equal(call({ action: 'sync', token: 'abc.def' }).code, 'AUTH');
    assert.equal(call({ action: 'sync' }).code, 'AUTH');
    const [payload] = owner.split('.');
    const forged = Buffer.from(JSON.stringify({ e: 'uday@sparc.test', x: Date.now() + 1e9 })).toString('base64url');
    assert.notEqual(forged, payload);
    assert.equal(call({ action: 'sync', token: `${forged}.${owner.split('.')[1]}` }).code, 'AUTH');
  });

  it('a newcomer needs the right code and then waits for approval', async () => {
    const t = await login('rahul@sparc.test', 'Rahul');
    assert.equal(call({ action: 'join', token: t, code: 'WRONG', ...profile('Rahul') }).code, 'BAD_CODE');
    const j = call({ action: 'join', token: t, code: props.orgCode.toLowerCase(), ...profile('Rahul') });
    assert.equal(j.ok, true);
    assert.equal((j.me as Rec).status, 'PENDING');
    const s = sync(t);
    assert.equal(s.access, false);
    assert.equal(s.transactions, undefined);
    // the admin sees the request
    const admin = sync(owner);
    assert.ok((admin.members as Rec[]).some((m) => m.email === 'rahul@sparc.test' && m.status === 'PENDING'));
  });
});

describe('server: what each level may do', () => {
  it('a member logs their own personal spend, nothing else', async () => {
    const rahul = await joinAs('rahul@sparc.test', 'Rahul', 2);
    const own = expense({ paidById: rahul.id, shares: [{ memberId: rahul.id, amountPaise: 30000 }, { memberId: ownerId, amountPaise: 30000 }] });
    const forOwner = expense({ paidById: ownerId, shares: [{ memberId: rahul.id, amountPaise: 60000 }] });
    const company = expense({ paidById: rahul.id, accountType: 'COMPANY', shares: [{ memberId: rahul.id, amountPaise: 60000 }] });
    const sponsored = expense({ paidById: rahul.id, sponsoredPaise: 20000, shares: [{ memberId: rahul.id, amountPaise: 40000 }] });
    const r = sync(rahul.token, [own, forOwner, company, sponsored]);
    assert.deepEqual(r.accepted, [own.id]);
    assert.equal((r.rejected as Rec[]).length, 3);
    assert.equal(tables.txns.length, 1);
    assert.equal(tables.txns[0].loggedBy, 'rahul@sparc.test');
  });

  it('a member cannot overwrite someone else’s entry by reusing its id', async () => {
    const rahul = await joinAs('rahul@sparc.test', 'Rahul', 2);
    const e = expense({ paidById: ownerId, shares: [{ memberId: ownerId, amountPaise: 60000 }] });
    assert.deepEqual(sync(owner, [e]).accepted, [e.id]);
    const hijack = { ...e, paidById: rahul.id, shares: [{ memberId: rahul.id, amountPaise: 60000 }], updatedAt: '2027-01-01T00:00:00.000Z' };
    const r = sync(rahul.token, [hijack]);
    assert.equal((r.rejected as Rec[]).length, 1);
    assert.equal(tables.txns[0].paidById, ownerId);
  });

  it('a member settles only debts they are part of, and never with the Company', async () => {
    const rahul = await joinAs('rahul@sparc.test', 'Rahul', 2);
    const arjun = await joinAs('arjun@sparc.test', 'Arjun', 2);
    const s = (from: string, to: string) =>
      expense({ entryType: 'SETTLEMENT', category: 'Settlement', paidById: from, totalPaise: 1000, splitType: 'EXACT', shares: [{ memberId: to, amountPaise: 1000 }] });
    const mine = s(rahul.id, arjun.id);
    const others = s(arjun.id, ownerId);
    const company = s(rahul.id, 'COMPANY');
    const r = sync(rahul.token, [mine, others, company]);
    assert.deepEqual(r.accepted, [mine.id]);
  });

  it('a viewer cannot write at all', async () => {
    const v = await joinAs('viewer@sparc.test', 'Viewer', 3);
    const r = sync(v.token, [expense({ paidById: v.id, shares: [{ memberId: v.id, amountPaise: 60000 }] })]);
    assert.equal((r.accepted as string[]).length, 0);
    assert.match(String((r.rejected as Rec[])[0].reason), /Viewers/);
  });

  it('refuses a split that does not add up', () => {
    const r = sync(owner, [expense({ paidById: ownerId, shares: [{ memberId: ownerId, amountPaise: 100 }] })]);
    assert.match(String((r.rejected as Rec[])[0].reason), /add up/);
  });
});

describe('server: what each level may see', () => {
  it('members never receive company money, budgets or the org code', async () => {
    const rahul = await joinAs('rahul@sparc.test', 'Rahul', 2);
    const priya = await joinAs('priya@sparc.test', 'Priya', 2);
    // Uday pays ₹2,000 from the company card; ₹800 is company budget, ₹1,200 split between Rahul and Priya.
    const lunch = expense({
      paidById: ownerId,
      accountType: 'COMPANY',
      bankDetails: 'ICICI Corporate',
      totalPaise: 200000,
      sponsoredPaise: 80000,
      shares: [{ memberId: rahul.id, amountPaise: 60000 }, { memberId: priya.id, amountPaise: 60000 }],
    });
    // A reimbursement to Priya only concerns Priya.
    const reimb = expense({ entryType: 'SETTLEMENT', category: 'Settlement', paidById: 'COMPANY', totalPaise: 5000, splitType: 'EXACT', shares: [{ memberId: priya.id, amountPaise: 5000 }] });
    sync(owner, [lunch, reimb]);
    assert.equal(call({ action: 'admin.budget', token: owner, budget: { name: 'Food', category: 'Food', funding: 'COMPANY', period: 'MONTHLY', amountPaise: 500000 } }).ok, true);

    const r = sync(rahul.token);
    const seen = r.transactions as Rec[];
    assert.equal(seen.length, 1, 'Rahul does not see the reimbursement to Priya');
    assert.equal(seen[0].sponsoredPaise, 0);
    assert.equal(seen[0].totalPaise, 120000);
    assert.equal(seen[0].bankDetails, '');
    assert.deepEqual(r.budgets, []);
    assert.equal((r.org as Rec).orgCode, '');
    assert.deepEqual((r.org as Rec).companyAccounts, []);
    const other = (r.members as Rec[]).find((m) => m.id === priya.id)!;
    assert.equal(other.email, '');
    assert.deepEqual(other.accounts, []);

    const admin = sync(owner);
    assert.equal((admin.transactions as Rec[]).find((t) => t.id === lunch.id)!.sponsoredPaise, 80000);
    assert.equal((admin.budgets as Rec[]).length, 1);
    assert.equal((admin.org as Rec).orgCode, props.orgCode);
  });
});

describe('server: admin access', () => {
  it('only the owner grants admin; temporary admin ends on its date', async () => {
    const rahul = await joinAs('rahul@sparc.test', 'Rahul', 2);
    const arjun = await joinAs('arjun@sparc.test', 'Arjun', 2);
    // owner makes Rahul admin until 10 Dec
    assert.equal(call({ action: 'admin.member', token: owner, memberId: rahul.id, patch: { level: 1, adminUntil: '2026-12-10' } }).ok, true);
    // Rahul (admin) can move Arjun to viewer, but cannot make him admin
    assert.equal(call({ action: 'admin.member', token: rahul.token, memberId: arjun.id, patch: { level: 3 } }).ok, true);
    assert.equal(call({ action: 'admin.member', token: rahul.token, memberId: arjun.id, patch: { level: 1 } }).code, 'FORBIDDEN');
    assert.equal(call({ action: 'admin.member', token: rahul.token, memberId: ownerId, patch: { status: 'REMOVED' } }).code, 'FORBIDDEN');
    assert.equal(sync(rahul.token).level, 1);
    today = '2026-12-11';
    assert.equal(sync(rahul.token).level, 2);
    assert.equal(call({ action: 'admin.member', token: rahul.token, memberId: arjun.id, patch: { level: 2 } }).code, 'FORBIDDEN');
  });

  it('a removed member loses access immediately', async () => {
    const rahul = await joinAs('rahul@sparc.test', 'Rahul', 2);
    call({ action: 'admin.member', token: owner, memberId: rahul.id, patch: { status: 'REMOVED' } });
    assert.equal(sync(rahul.token).access, false);
  });
});

describe('server: inventory', () => {
  type Inv = {
    items: Rec[];
    quants: { itemId: string; location: string; lot: string; qty: number }[];
    moves: Rec[];
    locations: string[];
    asOf: string;
  };
  const invOf = (r: Rec) => r.inventory as Inv;
  const item = (token: string, p: Rec, opening?: Rec) =>
    call({ action: 'admin.item', token, item: { id: crypto.randomUUID(), name: 'Bolt', unit: 'pcs', costPaise: 1000, ...p }, ...(opening ? { opening } : {}) });
  const stock = (p: Rec) =>
    call({ action: 'admin.stock', token: owner, op: { id: crypto.randomUUID(), date: '2026-12-09', time: '10:00', from: 'Main store', to: 'Main store', ...p } });
  const qty = (r: Rec, itemId: string, location?: string) =>
    invOf(r).quants.filter((q) => q.itemId === itemId && (!location || q.location === location)).reduce((s, q) => s + q.qty, 0);
  const add = (p: Rec = {}) => {
    const r = item(owner, p);
    assert.equal(r.ok, true, r.error);
    return String(invOf(r).items.at(-1)!.id);
  };
  const ok = (r: ReturnType<typeof call>) => {
    assert.equal(r.ok, true, r.error);
    return r;
  };

  it('members and viewers receive no inventory and cannot touch it; a Level 1 admin can', async () => {
    const id = add();
    const rahul = await joinAs('rahul@sparc.test', 'Rahul', 2);
    const vik = await joinAs('vik@sparc.test', 'Vik', 3);
    for (const p of [rahul, vik]) {
      assert.equal(sync(p.token).inventory, null);
      assert.equal(item(p.token, { name: 'Nut' }).code, 'FORBIDDEN');
      for (const action of ['admin.stock', 'admin.stockUndo', 'admin.location']) {
        assert.equal(call({ action, token: p.token, op: {}, opId: 'x', name: 'x' }).code, 'FORBIDDEN');
      }
    }
    call({ action: 'admin.member', token: owner, memberId: rahul.id, patch: { level: 1 } });
    assert.equal(invOf(sync(rahul.token)).items[0].id, id);
    ok(item(rahul.token, { name: 'Nut' }));
  });

  it('an item gets a code, its opening stock, and a unique name and code', () => {
    const r = ok(item(owner, {}, { id: crypto.randomUUID(), qty: 25, location: 'Main store', date: '2026-12-09', time: '10:00' }));
    const it0 = invOf(r).items[0];
    assert.equal(it0.sku, 'ITM-0001');
    assert.equal(qty(r, String(it0.id)), 25);
    assert.match(String(item(owner, { name: 'bolt' }).error), /already have/);
    assert.match(String(item(owner, { name: 'Nut', sku: 'itm-0001' }).error), /already used/);
    assert.equal(invOf(ok(item(owner, { name: 'Nut' }))).items[1].sku, 'ITM-0002');
  });

  it('receive, issue, transfer, count and scrap add up', () => {
    const id = add();
    ok(call({ action: 'admin.location', token: owner, name: 'Lab' }));
    ok(stock({ kind: 'RECEIPT', lines: [{ itemId: id, qty: 10 }] }));
    ok(stock({ kind: 'ISSUE', lines: [{ itemId: id, qty: 2.5 }] }));
    let r = ok(stock({ kind: 'TRANSFER', to: 'Lab', lines: [{ itemId: id, qty: 3 }] }));
    assert.equal(qty(r, id, 'Main store'), 4.5);
    assert.equal(qty(r, id, 'Lab'), 3);
    r = ok(stock({ kind: 'ADJUST', to: 'Lab', lines: [{ itemId: id, qty: 2 }] }));
    assert.equal(qty(r, id, 'Lab'), 2);
    assert.equal(invOf(r).moves[0].ref, 'ADJ/00001');
    assert.equal(invOf(r).moves[0].before, 3);
    ok(stock({ kind: 'SCRAP', from: 'Lab', lines: [{ itemId: id, qty: 1 }] }));
    r = ok(stock({ kind: 'RETURN', lines: [{ itemId: id, qty: 0.5 }] }));
    assert.equal(qty(r, id), 6);
  });

  it('never takes out more than there is, even split over two lines', () => {
    const id = add();
    ok(stock({ kind: 'RECEIPT', lines: [{ itemId: id, qty: 5 }] }));
    assert.match(String(stock({ kind: 'ISSUE', lines: [{ itemId: id, qty: 6 }] }).error), /Only 5 pcs of Bolt/);
    assert.equal(stock({ kind: 'ISSUE', lines: [{ itemId: id, qty: 3 }, { itemId: id, qty: 3 }] }).ok, false);
    assert.equal(stock({ kind: 'ISSUE', lines: [{ itemId: id, qty: -1 }] }).ok, false);
    assert.equal(stock({ kind: 'ISSUE', from: 'Moon', lines: [{ itemId: id, qty: 1 }] }).ok, false);
    assert.equal(qty(sync(owner), id), 5);
  });

  it('the same operation sent twice is recorded once', () => {
    const id = add();
    const op = { id: crypto.randomUUID(), kind: 'RECEIPT', lines: [{ itemId: id, qty: 5 }] };
    ok(stock(op));
    const r = ok(stock(op));
    assert.equal(qty(r, id), 5);
    assert.equal(invOf(r).moves.length, 1);
  });

  it('receiving updates the average cost; cancelling it puts the cost back', () => {
    const id = add({ costPaise: 1000 });
    ok(stock({ kind: 'RECEIPT', lines: [{ itemId: id, qty: 10 }] }));
    const opId = crypto.randomUUID();
    let r = ok(stock({ id: opId, kind: 'RECEIPT', lines: [{ itemId: id, qty: 10, unitCostPaise: 2000 }] }));
    assert.equal(invOf(r).items[0].costPaise, 1500);
    r = ok(call({ action: 'admin.stockUndo', token: owner, opId }));
    assert.equal(invOf(r).items[0].costPaise, 1000);
    assert.equal(qty(r, id), 10);
    assert.equal(invOf(r).moves[0].status, 'VOID');
  });

  it('a receipt whose stock was already used cannot be cancelled', () => {
    const id = add();
    const opId = crypto.randomUUID();
    ok(stock({ id: opId, kind: 'RECEIPT', lines: [{ itemId: id, qty: 5 }] }));
    ok(stock({ kind: 'ISSUE', lines: [{ itemId: id, qty: 4 }] }));
    assert.match(String(call({ action: 'admin.stockUndo', token: owner, opId }).error), /already been used/);
    assert.equal(qty(sync(owner), id), 1);
  });

  it('serial numbers: one piece each, never twice in stock', () => {
    const id = add({ name: 'Load cell', tracking: 'SERIAL' });
    assert.equal(stock({ kind: 'RECEIPT', lines: [{ itemId: id, qty: 1 }] }).ok, false); // no number
    assert.equal(stock({ kind: 'RECEIPT', lines: [{ itemId: id, qty: 2, lot: 'A1' }] }).ok, false);
    ok(stock({ kind: 'RECEIPT', lines: [{ itemId: id, qty: 1, lot: 'A1' }, { itemId: id, qty: 1, lot: 'A2' }] }));
    assert.match(String(stock({ kind: 'RETURN', lines: [{ itemId: id, qty: 1, lot: 'A1' }] }).error), /already in stock/);
    const out = crypto.randomUUID();
    ok(stock({ id: out, kind: 'ISSUE', lines: [{ itemId: id, qty: 1, lot: 'A1' }] }));
    ok(stock({ kind: 'RETURN', lines: [{ itemId: id, qty: 1, lot: 'A1' }] }));
    assert.match(String(call({ action: 'admin.stockUndo', token: owner, opId: out }).error), /in stock again/);
    const r = ok(stock({ kind: 'ADJUST', lines: [{ itemId: id, qty: 1, lot: 'A1' }, { itemId: id, qty: 0, lot: 'A2' }] }));
    assert.deepEqual(invOf(r).quants.map((q) => q.lot), ['A1']);
    assert.match(String(item(owner, { id, name: 'Load cell', tracking: 'NONE' }).error), /nothing is in stock/);
  });

  it('an item or place that still holds stock cannot be removed', () => {
    const id = add();
    ok(call({ action: 'admin.location', token: owner, name: 'Lab' }));
    ok(stock({ kind: 'RECEIPT', to: 'Lab', lines: [{ itemId: id, qty: 1 }] }));
    assert.equal(item(owner, { id, active: false }).ok, false);
    assert.equal(call({ action: 'admin.location', token: owner, name: 'Lab', remove: true }).ok, false);
    ok(stock({ kind: 'SCRAP', from: 'Lab', lines: [{ itemId: id, qty: 1 }] }));
    assert.equal(invOf(ok(item(owner, { id, active: false }))).items[0].active, false);
    assert.deepEqual(invOf(ok(call({ action: 'admin.location', token: owner, name: 'Lab', remove: true }))).locations, ['Main store']);
    assert.equal(stock({ kind: 'RECEIPT', lines: [{ itemId: id, qty: 1 }] }).ok, false);
  });

  it('locations survive a change of the company accounts', () => {
    ok(call({ action: 'admin.location', token: owner, name: 'Lab' }));
    ok(call({ action: 'admin.org', token: owner, companyAccounts: ['ICICI'] }));
    assert.deepEqual(invOf(sync(owner)).locations, ['Main store', 'Lab']);
  });

  it('every change is in the activity log', () => {
    logs = [];
    const id = add();
    const opId = crypto.randomUUID();
    ok(stock({ id: opId, kind: 'RECEIPT', partner: 'Acme', lines: [{ itemId: id, qty: 5 }] }));
    ok(call({ action: 'admin.stockUndo', token: owner, opId }));
    assert.deepEqual(logs.map((l) => l[4]), ['Stock operation cancelled', 'Stock received', 'Item added']);
    assert.match(logs[1][6], /Bolt 5 pcs; To: Main store; With: Acme/);
  });
});

describe('server: the Google Sheet template', () => {
  it('company overview is the first sheet and the activity log the last', () => {
    const names = [...gs.templateTabs_()].map((t) => t.name);
    assert.equal(names[0], 'Company_Overview');
    assert.equal(names.at(-1), 'Activity_Log');
    assert.equal(new Set(names).size, names.length);
    assert.deepEqual(Object.values(gs.TAB).sort(), names.sort());
  });

  it('every overview formula has balanced brackets and quotes', () => {
    for (const row of gs.overviewSheet_('').rows) {
      for (const cell of row) {
        if (typeof cell !== 'string' || !cell.startsWith('=')) continue;
        assert.equal(cell.split('(').length, cell.split(')').length, cell);
        assert.equal((cell.split('"').length - 1) % 2, 0, cell);
      }
    }
  });

  it('logs sign-ins, and expenses added, changed and deleted', async () => {
    const rahul = await joinAs('rahul@sparc.test', 'Rahul', 2);
    assert.deepEqual(logs.map((l) => l[4]), ['Member approved', 'Access requested', 'Signed in', 'Organisation created', 'Signed in']);
    logs = [];
    const e = expense({ paidById: rahul.id, shares: [{ memberId: rahul.id, amountPaise: 60000 }] });
    sync(rahul.token, [e]);
    sync(rahul.token, [e]); // sent twice: nothing changed, nothing logged
    sync(rahul.token, [{ ...e, totalPaise: 70000, shares: [{ memberId: rahul.id, amountPaise: 70000 }], updatedAt: '2026-12-09T08:00:00.000Z' }]);
    sync(rahul.token, [{ ...e, totalPaise: 70000, shares: [{ memberId: rahul.id, amountPaise: 70000 }], status: 'VOID', updatedAt: '2026-12-09T09:00:00.000Z' }]);
    assert.deepEqual(logs.map((l) => l[4]), ['Expense deleted', 'Expense changed', 'Expense added']);
    assert.equal(logs[1][1], 'Rahul');
    assert.equal(logs[1][3], 'Member');
    assert.match(logs[1][6], /Total: ₹600\.00 → ₹700\.00/);
    assert.doesNotMatch(logs[1][6], /Category/);
    assert.equal(logs[1][7], e.id);
  });

  it('logs access and budget changes', async () => {
    const rahul = await joinAs('rahul@sparc.test', 'Rahul', 2);
    logs = [];
    call({ action: 'admin.member', token: owner, memberId: rahul.id, patch: { level: 1, adminUntil: '2026-12-20' } });
    const b = { id: 'budget-1', name: 'Food', category: 'Food', funding: 'COMPANY', period: 'MONTHLY', amountPaise: 20000 };
    call({ action: 'admin.budget', token: owner, budget: b });
    call({ action: 'admin.budget', token: owner, budget: { ...b, amountPaise: 30000 } });
    assert.deepEqual(logs.map((l) => l[4]), ['Budget changed', 'Budget added', 'Access changed']);
    assert.equal(logs[0][3], 'Owner');
    assert.equal(logs[0][6], 'Limit: ₹200.00 → ₹300.00');
    assert.equal(logs[2][6], 'Access: Member → Admin until 2026-12-20');
  });

  it('a refused request is not logged', async () => {
    const rahul = await joinAs('rahul@sparc.test', 'Rahul', 2);
    logs = [];
    call({ action: 'admin.budget', token: rahul.token, budget: { name: 'X', amountPaise: 100 } });
    sync(rahul.token, [expense({ paidById: ownerId, shares: [{ memberId: ownerId, amountPaise: 60000 }] })]);
    assert.deepEqual(logs, []);
  });

  it("each person's sheet figures match the app's balances", () => {
    const t = (p: Rec) => expense({ shares: [], ...p }) as unknown as Transaction;
    const txns = [
      t({ paidById: 'a', totalPaise: 200000, sponsoredPaise: 80000, shares: [{ memberId: 'a', amountPaise: 40000 }, { memberId: 'b', amountPaise: 40000 }, { memberId: 'c', amountPaise: 40000 }] }),
      t({ paidById: 'a', accountType: 'COMPANY', totalPaise: 60000, sponsoredPaise: 20000, shares: [{ memberId: 'b', amountPaise: 20000 }, { memberId: 'c', amountPaise: 20000 }] }),
      t({ paidById: 'b', entryType: 'SETTLEMENT', totalPaise: 10000, shares: [{ memberId: 'a', amountPaise: 10000 }] }),
      t({ paidById: 'COMPANY', entryType: 'SETTLEMENT', totalPaise: 30000, shares: [{ memberId: 'a', amountPaise: 30000 }] }),
      t({ paidById: 'c', entryType: 'SETTLEMENT', totalPaise: 5000, shares: [{ memberId: 'COMPANY', amountPaise: 5000 }] }),
      t({ paidById: 'b', status: 'VOID', totalPaise: 99900, shares: [{ memberId: 'a', amountPaise: 99900 }] }),
    ];
    const bal = computeBalances(txns, ['a', 'b', 'c'].map((id) => ({ id }) as Member));
    const rows = gs.memberExpenseRows_(txns, (id) => id.toUpperCase());
    for (const id of ['a', 'b', 'c']) {
      const add = (col: number) => Math.round([...rows].filter((r) => r[17] === id).reduce((s, r) => s + Number(r[col]), 0) * 100);
      assert.equal(add(14), bal.memberNet[id], id + ' with the team');
      assert.equal(add(15), bal.company.positions.find((p) => p.memberId === id)?.amountPaise ?? 0, id + ' with the company');
    }
  });
});

describe('server: bill photos in the sheet', () => {
  it('the Bills tab carries the photo of each uploaded bill, next to its link', () => {
    const up = call({ action: 'uploadBill', token: owner, name: 'bill.jpg', mime: 'image/jpeg', base64: 'AAAA' });
    assert.equal(up.ok, true, up.error);
    const fileId = 'AbC123_-xyz789';
    const withPhoto = expense({
      paidById: ownerId,
      shares: [{ memberId: ownerId, amountPaise: 60000 }],
      receipt: { localRef: '', driveFileId: fileId, driveUrl: `https://drive.google.com/file/d/${fileId}/view`, ocrText: 'TOTAL 600' },
    });
    const noPhoto = expense({ paidById: ownerId, shares: [{ memberId: ownerId, amountPaise: 60000 }] });
    assert.equal(sync(owner, [withPhoto, noPhoto]).ok, true);
    const bills = sheets.Bills;
    assert.equal(bills.rows.length, 1); // bills are optional: entries without a photo are not listed
    const col = (h: string) => bills.headers.indexOf(h);
    assert.equal(bills.rows[0][col('Bill_Photo')], fileId);
    assert.equal(bills.rows[0][col('Bill_Photo_Link')], `https://drive.google.com/file/d/${fileId}/view`);
    assert.equal(bills.rows[0][col('Extracted_Text')], 'TOTAL 600');
  });

  it('the photo formula is built only from a plain Drive file id', () => {
    assert.equal(gs.billPhotoFormula_('AbC123_-xyz789'), '=IMAGE("https://drive.google.com/thumbnail?id=AbC123_-xyz789&sz=w600", 1)');
    assert.equal(gs.billPhotoFormula_(''), '');
    assert.equal(gs.billPhotoFormula_('x") & HYPERLINK("evil'), '');
  });
});
