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

type Rec = Record<string, unknown>;
type Gs = {
  handle_: (body: Rec, env: Rec) => Rec & { ok: boolean; error?: string; code?: string };
  normaliseMember_: (m: unknown) => Rec | null;
  OWNER_EMAILS: string[];
  SHEET_ID: string;
  TAB: Record<string, string>;
};

const gs = {} as Gs;
vm.createContext(gs);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8'), gs);
gs.OWNER_EMAILS = ['uday@sparc.test', 'uday.second@gmail.test'];

let tables: Record<string, Rec[]> = {};
let props = { orgCode: '', companyAccounts: [] as string[] };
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
  writeTable: (name: string, headers: string[], rows: unknown[][]) => {
    const json = headers.indexOf('Record_JSON');
    const key = { Master_Ledger: 'txns', Members: 'members', Budgets: 'budgets', Categories: 'categories' }[name];
    if (key && json >= 0) tables[key] = rows.map((r) => JSON.parse(String(r[json])));
  },
  writeSummary: () => undefined,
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
