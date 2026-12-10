/**
 * SPARC Ledger — server
 * =====================
 * A Google Apps Script web app bound to the OWNER's Google Sheet (Uday's).
 * Every phone / browser talks to this script; nobody else needs access to the
 * sheet, so company budgets and company figures stay with the admins.
 *
 *   • Sign-in: the app sends a Google token, this script checks it with Google
 *     and returns a SPARC session (valid SESSION_DAYS days).
 *   • Roles: Level 1 Admin, Level 2 Member, Level 3 Viewer — enforced HERE,
 *     not only in the app.
 *   • Tabs: Master_Ledger, Settlement_Summary, Company_Audit, Bills, Budgets,
 *     Members, Categories. The last column of the data tabs (Record_JSON) is
 *     what the app reads back — edit entries in the app, not in the sheet.
 *
 * Setup: docs/SERVER_SETUP.md (paste this file, run `setup`, deploy as web app).
 * The same file also runs inside the local test server (server/dev-server.js).
 */

// ============================================================ settings — edit these

/** OAuth client ID of type "Web application" (the same EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID the app uses). */
var CLIENT_ID = '263433494563-urtump4kbq6olaris74cnbmh3onog836.apps.googleusercontent.com';
/** Shown in the app. */
var ORG_NAME = 'Space Propulsion Aerospace and Research Pvt Ltd';
/** Optional: only Google accounts of this domain may sign in, e.g. 'sparc.in'. */
var ALLOWED_DOMAIN = '';
/**
 * The owner's e-mail addresses and the Sheet ID are NOT in this file: they live in
 * Config.gs, a second file in the same Apps Script project (see Config.example.gs),
 * so they never end up in the public GitHub repository.
 *   ownerEmails: the owner (Level 1 admin, full access). Every address listed signs
 *                in as the SAME person; the first is the main one.
 *                Empty = the Google account that deployed this script.
 *   sheetId:     the Google Sheet that holds the data. Empty = the Sheet this
 *                script is attached to.
 */
var OWNER_EMAILS = [];
var SHEET_ID = '';

function settings_() {
  var c = typeof sparcConfig_ === 'function' ? sparcConfig_() || {} : {};
  return {
    ownerEmails: Array.isArray(c.ownerEmails) && c.ownerEmails.length ? c.ownerEmails : OWNER_EMAILS,
    sheetId: c.sheetId || SHEET_ID,
  };
}
/** How long a sign-in lasts before the app asks again. */
var SESSION_DAYS = 30;

// ============================================================ constants

var API_VERSION = 2;
var COMPANY = 'COMPANY';
var LEVEL_NAMES = { 1: 'Admin', 2: 'Member', 3: 'Viewer' };
var TAB = {
  ledger: 'Master_Ledger',
  summary: 'Settlement_Summary',
  audit: 'Company_Audit',
  bills: 'Bills',
  budgets: 'Budgets',
  members: 'Members',
  categories: 'Categories',
};
var LEDGER_HEADERS = [
  'Transaction_ID', 'Date', 'Time', 'Paid_By', 'Account_Type', 'Bank_Details', 'Category', 'Description',
  'Total_Bill', 'Company_Sponsored_Amount', 'Net_Splittable_Amount', 'Split_Among', 'Per_Person_Share',
  'Sync_Timestamp', 'Entry_Type', 'Split_Type', 'Status', 'Logged_By', 'Updated_At', 'Receipt_Link',
  'Bill_Text', 'Record_JSON',
];
var LEDGER_MONEY = [8, 9, 10, 12];
var BILL_HEADERS = [
  'Transaction_ID', 'Date', 'Time', 'Paid_By', 'Account_Type', 'Category', 'Description', 'Total_Bill',
  'Bill_Photo_Link', 'Extracted_Text',
];
var MEMBER_HEADERS = [
  'Name', 'Email', 'Access_Level', 'Status', 'Admin_Until', 'Accounts', 'Emoji', 'Requested_At', 'Member_ID', 'Record_JSON',
];
var BUDGET_HEADERS = [
  'Name', 'Category', 'Funding', 'Period', 'Amount', 'Start_Date', 'End_Date', 'Active', 'Budget_ID', 'Record_JSON',
];
var CATEGORY_HEADERS = ['Category', 'Active', 'Updated_At', 'Record_JSON'];
var BILL_TEXT_MAX = 2000;
var OCR_MAX = 8000;
var MAX_UPLOAD_CHARS = 12 * 1024 * 1024; // base64 characters (~9 MB image)

// ============================================================ web app entry points (Apps Script only)

function doGet() {
  var ready = false;
  var error = '';
  try {
    var env = sheetEnv_();
    env.ensureTabsIfMissing();
    ready = true;
  } catch (err) {
    error = String((err && err.message) || err);
  }
  return json_({ ok: true, app: 'SPARC Ledger API', version: API_VERSION, sheetReady: ready, sheetError: error });
}

function doPost(e) {
  var body = {};
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: 'Bad request.', code: 'BAD_REQUEST' });
  }
  var env;
  try {
    env = sheetEnv_();
    env.ensureTabsIfMissing();
  } catch (err) {
    return json_({ ok: false, error: 'The server cannot open the Google Sheet: ' + String((err && err.message) || err), code: 'NOT_SETUP' });
  }
  return json_(handle_(body, env));
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** Run this ONCE from the Apps Script editor (▶ Run → setup) to create the tabs and grant permissions. */
function setup() {
  var env = sheetEnv_();
  env.ensureTabs();
  var props = env.loadProps();
  if (!props.orgCode) {
    props.orgCode = newCode_();
    env.saveProps(props);
  }
  DriveApp.getRootFolder(); // asks for the Drive permission now (bill photos)
  UrlFetchApp.fetch('https://www.googleapis.com/discovery/v1/apis?name=oauth2', { muteHttpExceptions: true });
  Logger.log('SPARC Ledger is set up in "' + env.sheetName() + '". Owner: ' + ownerEmails_(env).join(' / ') +
    '  ·  Organisation code: ' + props.orgCode);
  Logger.log('Next: Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone).');
}

// ============================================================ request handling (shared with the test server)

function fail_(message, code) {
  var e = new Error(message);
  e.code = code || 'ERROR';
  throw e;
}

function handle_(body, env) {
  try {
    var action = String((body && body.action) || '');
    if (action === 'ping') return { ok: true, version: API_VERSION };
    if (action === 'login') return login_(body, env);
    var email = verifySession_(body.token, env);
    return env.withLock(function () {
      var db = env.load();
      var ctx = {
        env: env,
        db: db,
        email: email,
        me: findBy_(db.members, function (m) { return m.email === email; }),
        today: env.today(),
        now: env.nowIso(),
      };
      ctx.isOwnerEmail = isOwnerEmail_(email, env);
      ctx.level = effectiveLevel_(ctx.me, ctx.today);
      switch (action) {
        case 'join': return join_(body, ctx);
        case 'profile': return profile_(body, ctx);
        case 'sync': return sync_(body, ctx);
        case 'admin.member': return adminMember_(body, ctx);
        case 'admin.budget': return adminBudget_(body, ctx);
        case 'admin.org': return adminOrg_(body, ctx);
        case 'uploadBill': return uploadBill_(body, ctx);
      }
      fail_('Unknown request: ' + action, 'BAD_REQUEST');
    });
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err), code: (err && err.code) || 'ERROR' };
  }
}

// ------------------------------------------------------------ sessions

function login_(body, env) {
  var who = env.verifyGoogle(body.proof || {});
  var signedInAs = String(who.email || '').trim().toLowerCase();
  if (!signedInAs) fail_('Google did not share your e-mail address.', 'AUTH');
  var email = canonicalEmail_(signedInAs, env);
  var owner = isOwnerEmail_(email, env);
  if (!owner && ALLOWED_DOMAIN && email.slice(-(ALLOWED_DOMAIN.length + 1)) !== '@' + ALLOWED_DOMAIN.toLowerCase()) {
    fail_('Please sign in with your @' + ALLOWED_DOMAIN + ' account.', 'AUTH');
  }
  var expires = env.nowMs() + SESSION_DAYS * 86400000;
  var payload = env.b64(JSON.stringify({ e: email, x: expires }));
  var db = env.load();
  var me = findBy_(db.members, function (m) { return m.email === email; });
  return {
    ok: true,
    token: payload + '.' + env.hmac(payload),
    expires: expires,
    email: email,
    name: String(who.name || ''),
    picture: String(who.picture || ''),
    isOwner: owner,
    me: me ? memberView_(me, me, 1) : null,
    orgName: ORG_NAME,
  };
}

function verifySession_(token, env) {
  var parts = String(token || '').split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) fail_('Please sign in.', 'AUTH');
  if (env.hmac(parts[0]) !== parts[1]) fail_('Your sign-in is no longer valid. Please sign in again.', 'AUTH');
  var p;
  try {
    p = JSON.parse(env.unb64(parts[0]));
  } catch (e) {
    fail_('Please sign in again.', 'AUTH');
  }
  if (!p || !p.e || !(p.x > env.nowMs())) fail_('Your sign-in expired. Please sign in again.', 'AUTH');
  return canonicalEmail_(String(p.e).toLowerCase(), env);
}

/** The owner's addresses, main one first. */
function ownerEmails_(env) {
  var list = (settings_().ownerEmails || [])
    .map(function (e) { return String(e || '').trim().toLowerCase(); })
    .filter(function (e) { return e; });
  if (!list.length) {
    var deployer = String(env.ownerEmail() || '').trim().toLowerCase();
    if (deployer) list.push(deployer);
  }
  return list;
}

/** Any of the owner's addresses → his main address, so he is one person whichever account he uses. */
function canonicalEmail_(email, env) {
  var list = ownerEmails_(env);
  return list.indexOf(email) >= 0 ? list[0] : email;
}

function isOwnerEmail_(email, env) {
  var list = ownerEmails_(env);
  return list.length > 0 && list[0] === email;
}

// ------------------------------------------------------------ access levels

function effectiveLevel_(m, today) {
  if (!m || m.status !== 'ACTIVE') return 0;
  if (m.isOwner) return 1;
  if (m.level === 1 && m.adminUntil && m.adminUntil < today) return 2;
  return m.level === 1 || m.level === 2 || m.level === 3 ? m.level : 3;
}

function requireAdmin_(ctx) {
  if (ctx.level !== 1) fail_('Only admins can do this.', 'FORBIDDEN');
}

// ------------------------------------------------------------ join / profile

function cleanProfile_(b) {
  var name = str_(b.name).replace(/\s+/g, ' ').slice(0, 40);
  if (!name) fail_('Please enter your name.', 'BAD_REQUEST');
  var photo = str_(b.photoUrl);
  if (photo && !/^https:\/\//.test(photo)) photo = '';
  var seen = {};
  var accounts = (Array.isArray(b.accounts) ? b.accounts : [])
    .map(function (a) { return str_(a).replace(/\s+/g, ' ').slice(0, 30); })
    .filter(function (a) {
      var k = a.toLowerCase();
      if (!a || seen[k]) return false;
      seen[k] = true;
      return true;
    })
    .slice(0, 8);
  return { name: name, emoji: str_(b.emoji).slice(0, 8), photoUrl: photo.slice(0, 500), accounts: accounts };
}

function applyProfile_(m, p) {
  m.name = p.name;
  m.emoji = p.emoji;
  m.photoUrl = p.photoUrl;
  m.accounts = p.accounts;
}

function join_(body, ctx) {
  var db = ctx.db;
  var p = cleanProfile_(body);
  var me = ctx.me;
  if (ctx.isOwnerEmail) {
    if (!me) {
      me = newMember_(ctx);
      db.members.push(me);
    }
    applyProfile_(me, p);
    me.status = 'ACTIVE';
    me.level = 1;
    me.isOwner = true;
    me.adminUntil = '';
    var props = ctx.env.loadProps();
    if (!props.orgCode) {
      props.orgCode = newCode_();
      ctx.env.saveProps(props);
    }
  } else {
    var props2 = ctx.env.loadProps();
    if (!props2.orgCode) fail_('The organisation is not set up yet — the owner has to sign in first.', 'NOT_SETUP');
    if (normCode_(body.code) !== normCode_(props2.orgCode)) {
      fail_('That organisation code is not right. Check it with your admin.', 'BAD_CODE');
    }
    if (!me) {
      me = newMember_(ctx);
      db.members.push(me);
    }
    applyProfile_(me, p);
    if (me.status !== 'ACTIVE') {
      me.status = 'PENDING';
      me.requestedAt = ctx.now;
    }
  }
  me.updatedAt = ctx.now;
  saveMembers_(ctx);
  return { ok: true, me: memberView_(me, me, 1) };
}

function profile_(body, ctx) {
  if (!ctx.me) fail_('Join the organisation first.', 'NO_ACCESS');
  applyProfile_(ctx.me, cleanProfile_(body));
  ctx.me.updatedAt = ctx.now;
  saveMembers_(ctx);
  return { ok: true, me: memberView_(ctx.me, ctx.me, 1) };
}

function newMember_(ctx) {
  return {
    id: ctx.env.uuid(),
    name: '',
    email: ctx.email,
    emoji: '',
    photoUrl: '',
    accounts: [],
    level: 2,
    adminUntil: '',
    status: 'PENDING',
    isOwner: false,
    requestedAt: ctx.now,
    updatedAt: ctx.now,
  };
}

function newCode_() {
  var chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  var s = '';
  for (var i = 0; i < 6; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
  return 'SPARC-' + s;
}

function normCode_(c) {
  return str_(c).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// ------------------------------------------------------------ sync

function sync_(body, ctx) {
  var db = ctx.db;
  var me = ctx.me;
  var level = ctx.level;
  if (!level) {
    return { ok: true, access: false, me: me ? memberView_(me, me, 1) : null, org: { name: ORG_NAME } };
  }
  var push = body.push || {};
  var accepted = [];
  var rejected = [];
  var changed = 0;
  var byId = {};
  db.txns.forEach(function (t) { byId[t.id] = t; });
  var memberIds = {};
  db.members.forEach(function (m) { memberIds[m.id] = true; });
  var stamp = ctx.env.stamp();

  (Array.isArray(push.transactions) ? push.transactions : []).slice(0, 500).forEach(function (raw) {
    var id = str_(raw && raw.id);
    var t;
    try {
      t = cleanTxn_(raw, memberIds);
    } catch (e) {
      rejected.push({ id: id, reason: e.message });
      return;
    }
    var existing = byId[t.id];
    var why = canWrite_(t, me, level) || (existing ? canWrite_(existing, me, level) : '');
    if (why) {
      rejected.push({ id: t.id, reason: why });
      return;
    }
    accepted.push(t.id);
    if (existing && existing.updatedAt >= t.updatedAt) return; // the server copy is as new or newer
    t.loggedBy = existing ? existing.loggedBy || ctx.email : ctx.email;
    t.createdAt = existing ? existing.createdAt || t.createdAt : t.createdAt;
    t.syncedAt = stamp;
    if (existing) db.txns[db.txns.indexOf(existing)] = t;
    else db.txns.push(t);
    byId[t.id] = t;
    changed += 1;
  });
  if (changed) saveTxns_(ctx);

  if (level <= 2 && Array.isArray(push.categories) && mergeCategories_(db, push.categories)) {
    ctx.env.writeTable(TAB.categories, CATEGORY_HEADERS, db.categories.map(categoryRow_), []);
  }
  if (level === 1 && Array.isArray(body.summary) && body.summary.length) {
    ctx.env.writeSummary(cleanSummary_(body.summary));
  }

  return {
    ok: true,
    access: true,
    level: level,
    me: memberView_(me, me, level),
    members: db.members
      .filter(function (m) { return level === 1 || m.status === 'ACTIVE' || m.status === 'REMOVED'; })
      .map(function (m) { return memberView_(m, me, level); }),
    transactions: db.txns.map(function (t) { return txnView_(t, me, level); }).filter(function (t) { return !!t; }),
    categories: db.categories,
    budgets: level === 1 ? db.budgets : [],
    org: orgView_(ctx, level),
    accepted: accepted,
    rejected: rejected,
    serverTime: ctx.now,
    stamp: stamp,
  };
}

function canWrite_(t, me, level) {
  if (level === 1) return '';
  if (level !== 2) return 'Viewers cannot add or change entries.';
  if (t.entryType === 'SETTLEMENT') {
    var to = t.shares[0] ? t.shares[0].memberId : '';
    if (t.paidById === COMPANY || to === COMPANY) return 'Only admins record payments to or from the Company.';
    if (t.paidById !== me.id && to !== me.id) return 'You can only record settlements you are part of.';
    return '';
  }
  if (t.paidById !== me.id) return 'You can only log spends you paid yourself.';
  if (t.accountType === 'COMPANY') return 'Only admins can log company-account spending.';
  if (t.sponsoredPaise > 0) return 'Only admins can mark company sponsorship.';
  return '';
}

function cleanTxn_(r, memberIds) {
  if (!r || typeof r !== 'object') fail_('Bad entry.');
  var id = str_(r.id);
  if (!/^[A-Za-z0-9-]{8,64}$/.test(id)) fail_('Bad entry id.');
  var entryType = r.entryType === 'SETTLEMENT' ? 'SETTLEMENT' : 'EXPENSE';
  var date = str_(r.date);
  var time = str_(r.time);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail_('Bad date.');
  if (!/^\d{2}:\d{2}$/.test(time)) fail_('Bad time.');
  var total = int_(r.totalPaise);
  if (!(total > 0) || total > 1e11) fail_('The amount must be more than zero.');
  var sponsored = entryType === 'EXPENSE' ? int_(r.sponsoredPaise) : 0;
  if (sponsored < 0 || sponsored > total) fail_('The company-sponsored amount cannot be more than the bill.');
  var paidById = str_(r.paidById);
  var shares = (Array.isArray(r.shares) ? r.shares : []).map(function (s) {
    var sh = { memberId: str_(s && s.memberId), amountPaise: int_(s && s.amountPaise) };
    if (s && s.percent !== undefined && s.percent !== null && isFinite(Number(s.percent))) sh.percent = Number(s.percent);
    if (sh.amountPaise < 0) fail_('A share cannot be negative.');
    return sh;
  });
  if (entryType === 'SETTLEMENT') {
    if (shares.length !== 1) fail_('A settlement needs exactly one receiver.');
    var to = shares[0].memberId;
    if (to === paidById) fail_('A settlement needs two different people.');
    if (!(memberIds[paidById] || paidById === COMPANY) || !(memberIds[to] || to === COMPANY)) fail_('Unknown person.');
    if (paidById === COMPANY && to === COMPANY) fail_('Bad settlement.');
    if (shares[0].amountPaise !== total) fail_('Bad settlement amount.');
  } else {
    if (!memberIds[paidById]) fail_('Unknown payer.');
    var sum = 0;
    shares.forEach(function (s) {
      if (!memberIds[s.memberId]) fail_('Unknown person in the split.');
      sum += s.amountPaise;
    });
    if (sum !== total - sponsored) fail_('The split does not add up to the bill.');
  }
  var rc = r.receipt && typeof r.receipt === 'object' ? r.receipt : null;
  var receipt = null;
  if (rc && (str_(rc.driveFileId) || str_(rc.driveUrl) || str_(rc.ocrText))) {
    var url = str_(rc.driveUrl);
    receipt = {
      localRef: '',
      driveFileId: str_(rc.driveFileId).slice(0, 120),
      driveUrl: /^https?:\/\//.test(url) ? url.slice(0, 400) : '',
      ocrText: str_(rc.ocrText).slice(0, OCR_MAX),
    };
  }
  return {
    id: id,
    entryType: entryType,
    date: date,
    time: time,
    paidById: paidById,
    accountType: r.accountType === 'COMPANY' ? 'COMPANY' : 'PERSONAL',
    bankDetails: str_(r.bankDetails).slice(0, 60),
    category: str_(r.category).slice(0, 40) || (entryType === 'SETTLEMENT' ? 'Settlement' : 'Other'),
    description: str_(r.description).slice(0, 200),
    totalPaise: total,
    sponsoredPaise: sponsored,
    splitType: r.splitType === 'EXACT' || r.splitType === 'PERCENT' ? r.splitType : 'EQUAL',
    shares: shares,
    loggedBy: '',
    createdAt: str_(r.createdAt).slice(0, 40),
    updatedAt: str_(r.updatedAt).slice(0, 40) || new Date().toISOString(),
    status: r.status === 'VOID' ? 'VOID' : 'ACTIVE',
    syncStatus: 'SYNCED',
    syncedAt: '',
    syncError: '',
    receipt: receipt,
  };
}

function mergeCategories_(db, incoming) {
  var byName = {};
  db.categories.forEach(function (c) { byName[c.name.toLowerCase()] = c; });
  var changed = false;
  incoming.slice(0, 100).forEach(function (c) {
    var name = str_(c && c.name).replace(/\s+/g, ' ').slice(0, 40);
    if (!name) return;
    var next = { name: name, active: c.active !== false, updatedAt: str_(c.updatedAt).slice(0, 40) };
    var cur = byName[name.toLowerCase()];
    if (cur && cur.updatedAt >= next.updatedAt) return;
    if (cur) db.categories[db.categories.indexOf(cur)] = next;
    else db.categories.push(next);
    byName[name.toLowerCase()] = next;
    changed = true;
  });
  return changed;
}

function cleanSummary_(rows) {
  return rows.slice(0, 2000).map(function (r) {
    return (Array.isArray(r) ? r : []).slice(0, 40).map(function (c) {
      return typeof c === 'number' && isFinite(c) ? c : str_(c).slice(0, 500);
    });
  });
}

// ------------------------------------------------------------ what each level may see

function memberView_(m, viewer, level) {
  if (level === 1) return copy_(m);
  var self = viewer && m.id === viewer.id;
  return {
    id: m.id,
    name: m.name,
    email: self ? m.email : '',
    emoji: m.emoji,
    photoUrl: m.photoUrl,
    accounts: self ? m.accounts : [],
    level: m.level,
    adminUntil: self ? m.adminUntil : '',
    status: m.status,
    isOwner: m.isOwner,
    requestedAt: '',
    updatedAt: m.updatedAt,
  };
}

/** Members and viewers see their own entries in full, others' without company money or bank names. */
function txnView_(t, me, level) {
  if (level === 1) return t;
  var to = t.shares[0] ? t.shares[0].memberId : '';
  var mine = t.paidById === me.id;
  var involved = mine || t.shares.some(function (s) { return s.memberId === me.id; });
  if (t.entryType === 'SETTLEMENT' && (t.paidById === COMPANY || to === COMPANY) && !involved) return null;
  var v = copy_(t);
  if (!mine) {
    if (v.entryType === 'EXPENSE') {
      v.totalPaise = v.totalPaise - v.sponsoredPaise;
      v.sponsoredPaise = 0;
    }
    v.bankDetails = '';
    v.loggedBy = '';
  }
  if (!involved) v.receipt = null;
  return v;
}

function orgView_(ctx, level) {
  if (level !== 1) return { name: ORG_NAME, companyAccounts: [], orgCode: '', sheetUrl: '' };
  var props = ctx.env.loadProps();
  return {
    name: ORG_NAME,
    companyAccounts: props.companyAccounts || [],
    orgCode: props.orgCode || '',
    sheetUrl: ctx.env.sheetUrl(),
  };
}

// ------------------------------------------------------------ admin

function adminMember_(body, ctx) {
  requireAdmin_(ctx);
  var target = findBy_(ctx.db.members, function (m) { return m.id === str_(body.memberId); });
  if (!target) fail_('Member not found.', 'NOT_FOUND');
  if (target.isOwner) fail_('The owner’s access cannot be changed.', 'FORBIDDEN');
  if (target.id === ctx.me.id) fail_('You cannot change your own access.', 'FORBIDDEN');
  var p = body.patch || {};
  var level = p.level === undefined ? target.level : int_(p.level);
  if (level !== 1 && level !== 2 && level !== 3) fail_('Bad access level.', 'BAD_REQUEST');
  var adminUntil = p.adminUntil === undefined ? target.adminUntil : str_(p.adminUntil);
  if (adminUntil && !/^\d{4}-\d{2}-\d{2}$/.test(adminUntil)) fail_('Bad date for temporary admin access.', 'BAD_REQUEST');
  if (level !== 1) adminUntil = '';
  var status = p.status === undefined ? target.status : str_(p.status);
  if (['PENDING', 'ACTIVE', 'REJECTED', 'REMOVED'].indexOf(status) < 0) fail_('Bad status.', 'BAD_REQUEST');
  var touchesAdmin = target.level === 1 || level === 1;
  if (touchesAdmin && !ctx.me.isOwner) fail_('Only the owner can give or take away admin access.', 'FORBIDDEN');
  target.level = level;
  target.adminUntil = adminUntil;
  target.status = status;
  target.updatedAt = ctx.now;
  saveMembers_(ctx);
  return {
    ok: true,
    members: ctx.db.members.map(function (m) { return memberView_(m, ctx.me, 1); }),
  };
}

function adminBudget_(body, ctx) {
  requireAdmin_(ctx);
  var b = body.budget || {};
  var id = str_(b.id) || ctx.env.uuid();
  var name = str_(b.name).slice(0, 60);
  if (!name) fail_('Give the budget a name.', 'BAD_REQUEST');
  var amount = int_(b.amountPaise);
  if (!(amount > 0)) fail_('Enter a budget amount.', 'BAD_REQUEST');
  var period = b.period === 'CUSTOM' ? 'CUSTOM' : 'MONTHLY';
  var startDate = str_(b.startDate);
  var endDate = str_(b.endDate);
  if (period === 'CUSTOM' && (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate < startDate)) {
    fail_('Enter a valid start and end date.', 'BAD_REQUEST');
  }
  var budget = {
    id: id,
    name: name,
    category: str_(b.category).slice(0, 40),
    funding: b.funding === 'COMPANY' || b.funding === 'PERSONAL' ? b.funding : 'ALL',
    period: period,
    amountPaise: amount,
    startDate: period === 'CUSTOM' ? startDate : '',
    endDate: period === 'CUSTOM' ? endDate : '',
    active: b.active !== false,
    updatedAt: ctx.now,
  };
  var existing = findBy_(ctx.db.budgets, function (x) { return x.id === id; });
  if (existing) ctx.db.budgets[ctx.db.budgets.indexOf(existing)] = budget;
  else ctx.db.budgets.push(budget);
  ctx.env.writeTable(TAB.budgets, BUDGET_HEADERS, ctx.db.budgets.map(budgetRow_), [4]);
  return { ok: true, budgets: ctx.db.budgets };
}

function adminOrg_(body, ctx) {
  requireAdmin_(ctx);
  var props = ctx.env.loadProps();
  if (Array.isArray(body.companyAccounts)) {
    var seen = {};
    props.companyAccounts = body.companyAccounts
      .map(function (a) { return str_(a).replace(/\s+/g, ' ').slice(0, 40); })
      .filter(function (a) {
        var k = a.toLowerCase();
        if (!a || seen[k]) return false;
        seen[k] = true;
        return true;
      })
      .slice(0, 12);
  }
  if (body.newCode) props.orgCode = newCode_();
  ctx.env.saveProps(props);
  return { ok: true, org: orgView_(ctx, 1) };
}

function uploadBill_(body, ctx) {
  if (ctx.level !== 1 && ctx.level !== 2) fail_('You cannot upload bills.', 'FORBIDDEN');
  var data = str_(body.base64);
  if (!data) fail_('No image received.', 'BAD_REQUEST');
  if (data.length > MAX_UPLOAD_CHARS) fail_('The bill photo is too large.', 'BAD_REQUEST');
  var name = str_(body.name).replace(/[^A-Za-z0-9 ._-]/g, '').slice(0, 120) || 'bill.jpg';
  var mime = /^image\/(jpeg|png|webp)$/.test(str_(body.mime)) ? str_(body.mime) : 'image/jpeg';
  var file = ctx.env.saveFile(name, mime, data);
  return { ok: true, fileId: file.id, url: file.url };
}

// ------------------------------------------------------------ sheet rows

function saveMembers_(ctx) {
  ctx.env.writeTable(TAB.members, MEMBER_HEADERS, ctx.db.members.map(memberRow_), []);
}

function saveTxns_(ctx) {
  var db = ctx.db;
  var names = {};
  db.members.forEach(function (m) { names[m.id] = m.name; });
  var nameOf = function (id) { return id === COMPANY ? 'Company' : names[id] || id; };
  var sorted = db.txns.slice().sort(function (a, b) {
    return (a.date + a.time + a.createdAt).localeCompare(b.date + b.time + b.createdAt);
  });
  ctx.env.writeTable(TAB.ledger, LEDGER_HEADERS, sorted.map(function (t) { return ledgerRow_(t, nameOf, true); }), LEDGER_MONEY);
  var live = sorted.filter(function (t) { return t.status === 'ACTIVE'; });
  ctx.env.writeTable(
    TAB.audit,
    LEDGER_HEADERS.slice(0, -1),
    live.filter(isCompanyRelated_).map(function (t) { return ledgerRow_(t, nameOf, false); }),
    LEDGER_MONEY,
  );
  ctx.env.writeTable(
    TAB.bills,
    BILL_HEADERS,
    live.filter(function (t) { return t.entryType === 'EXPENSE' && t.receipt; }).map(function (t) { return billRow_(t, nameOf); }),
    [7],
  );
}

function isCompanyRelated_(t) {
  return (
    t.accountType === 'COMPANY' ||
    t.sponsoredPaise > 0 ||
    t.paidById === COMPANY ||
    t.shares.some(function (s) { return s.memberId === COMPANY; })
  );
}

function rupees_(p) {
  return Math.round(p) / 100;
}

function ledgerRow_(t, nameOf, withJson) {
  var sponsored = t.entryType === 'EXPENSE' ? t.sponsoredPaise : 0;
  var amounts = t.shares.map(function (s) { return s.amountPaise; });
  var allEqual = amounts.length > 0 && amounts.every(function (a) { return a === amounts[0]; });
  var perPerson = amounts.length === 0
    ? 0
    : allEqual
      ? rupees_(amounts[0])
      : t.shares.map(function (s) { return nameOf(s.memberId) + ': ' + rupees_(s.amountPaise).toFixed(2); }).join('; ');
  var row = [
    t.id,
    t.date,
    t.time,
    nameOf(t.paidById),
    t.accountType === 'COMPANY' ? 'Company' : 'Personal',
    t.bankDetails,
    t.category,
    t.description,
    rupees_(t.totalPaise),
    rupees_(sponsored),
    rupees_(t.totalPaise - sponsored),
    t.shares.map(function (s) { return nameOf(s.memberId); }).join(', '),
    perPerson,
    t.syncedAt,
    t.entryType,
    t.splitType,
    t.status,
    t.loggedBy,
    t.updatedAt,
    t.receipt ? t.receipt.driveUrl : '',
    t.receipt ? t.receipt.ocrText.slice(0, BILL_TEXT_MAX) : '',
  ];
  if (withJson) row.push(JSON.stringify(t));
  return row;
}

function billRow_(t, nameOf) {
  return [
    t.id,
    t.date,
    t.time,
    nameOf(t.paidById),
    t.accountType === 'COMPANY' ? 'Company' : 'Personal',
    t.category,
    t.description,
    rupees_(t.totalPaise),
    t.receipt.driveUrl,
    t.receipt.ocrText.slice(0, BILL_TEXT_MAX),
  ];
}

function memberRow_(m) {
  return [
    m.name,
    m.email,
    m.isOwner ? 'Owner (Admin)' : LEVEL_NAMES[m.level] + (m.level === 1 && m.adminUntil ? ' (temporary)' : ''),
    m.status,
    m.adminUntil,
    m.accounts.join(' | '),
    m.emoji,
    m.requestedAt,
    m.id,
    JSON.stringify(m),
  ];
}

function budgetRow_(b) {
  return [
    b.name,
    b.category || 'All',
    b.funding,
    b.period,
    rupees_(b.amountPaise),
    b.startDate,
    b.endDate,
    b.active ? 'Yes' : 'No',
    b.id,
    JSON.stringify(b),
  ];
}

function categoryRow_(c) {
  return [c.name, c.active ? 'Yes' : 'No', c.updatedAt, JSON.stringify(c)];
}

/** Rebuild records from a tab's Record_JSON column (normalised so old rows never crash the app). */
function normaliseMember_(m) {
  if (!m || !m.id || !m.email) return null;
  return {
    id: str_(m.id),
    name: str_(m.name),
    email: str_(m.email).toLowerCase(),
    emoji: str_(m.emoji),
    photoUrl: str_(m.photoUrl),
    accounts: Array.isArray(m.accounts) ? m.accounts.map(str_).filter(Boolean) : [],
    level: m.level === 1 || m.level === 3 ? m.level : 2,
    adminUntil: str_(m.adminUntil),
    status: ['PENDING', 'ACTIVE', 'REJECTED', 'REMOVED'].indexOf(m.status) >= 0 ? m.status : 'PENDING',
    isOwner: m.isOwner === true,
    requestedAt: str_(m.requestedAt),
    updatedAt: str_(m.updatedAt),
  };
}

// ------------------------------------------------------------ helpers

function str_(v) {
  return v === undefined || v === null ? '' : String(v).trim();
}

function int_(v) {
  var n = Number(v);
  return isFinite(n) ? Math.round(n) : NaN;
}

function copy_(o) {
  return JSON.parse(JSON.stringify(o));
}

function findBy_(list, fn) {
  for (var i = 0; i < list.length; i++) if (fn(list[i])) return list[i];
  return null;
}

// ============================================================ Google Sheets storage (Apps Script only)

function sheetEnv_() {
  var sheetId = settings_().sheetId;
  var ss = sheetId ? SpreadsheetApp.openById(sheetId) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) fail_('No Google Sheet: set sheetId in Config.gs.', 'NOT_SETUP');
  var props = PropertiesService.getScriptProperties();
  var tz = Session.getScriptTimeZone() || 'Asia/Kolkata';

  function secret() {
    var s = props.getProperty('SESSION_SECRET');
    if (!s) {
      s = Utilities.getUuid() + Utilities.getUuid();
      props.setProperty('SESSION_SECRET', s);
    }
    return s;
  }

  function tab(name) {
    return ss.getSheetByName(name) || ss.insertSheet(name);
  }

  function readJsonColumn(name) {
    var sh = ss.getSheetByName(name);
    if (!sh || sh.getLastRow() < 2) return [];
    var col = sh.getLastColumn();
    var header = sh.getRange(1, 1, 1, col).getValues()[0];
    var idx = header.indexOf('Record_JSON');
    if (idx < 0) return [];
    return sh
      .getRange(2, idx + 1, sh.getLastRow() - 1, 1)
      .getValues()
      .map(function (r) {
        try {
          return r[0] ? JSON.parse(r[0]) : null;
        } catch (e) {
          return null;
        }
      })
      .filter(function (x) { return !!x; });
  }

  function styleHeader(sh, width) {
    sh.getRange(1, 1, 1, width)
      .setFontWeight('bold')
      .setBackground('#0F172A')
      .setFontColor('#FFFFFF');
    sh.setFrozenRows(1);
  }

  var env = {
    load: function () {
      return {
        members: readJsonColumn(TAB.members).map(normaliseMember_).filter(function (m) { return !!m; }),
        txns: readJsonColumn(TAB.ledger).filter(function (t) { return t.id && Array.isArray(t.shares); }),
        budgets: readJsonColumn(TAB.budgets).filter(function (b) { return b.id; }),
        categories: readJsonColumn(TAB.categories).filter(function (c) { return c.name; }),
      };
    },
    writeTable: function (name, headers, rows, moneyCols) {
      var sh = tab(name);
      sh.clearContents();
      var width = headers.length;
      var data = [headers].concat(
        rows.map(function (r) {
          var out = r.slice(0, width);
          while (out.length < width) out.push('');
          return out;
        }),
      );
      if (rows.length) {
        // keep dates, times and ids as plain text (Sheets would turn them into dates)
        sh.getRange(2, 1, rows.length, width).setNumberFormat('@');
        moneyCols.forEach(function (c) {
          sh.getRange(2, c + 1, rows.length, 1).setNumberFormat('#,##0.00');
        });
      }
      sh.getRange(1, 1, data.length, width).setValues(data);
      styleHeader(sh, width);
      var jsonCol = headers.indexOf('Record_JSON');
      if (jsonCol >= 0) sh.hideColumns(jsonCol + 1);
    },
    writeSummary: function (rows) {
      var sh = tab(TAB.summary);
      sh.clearContents();
      if (!rows.length) return;
      var width = rows.reduce(function (w, r) { return Math.max(w, r.length); }, 1);
      var data = rows.map(function (r) {
        var out = r.slice();
        while (out.length < width) out.push('');
        return out;
      });
      sh.getRange(1, 1, data.length, width).setValues(data);
      sh.getRange(1, 1, data.length, 1).setFontWeight('bold');
      sh.setColumnWidth(1, 420);
    },
    ensureTabs: function () {
      var specs = [
        [TAB.ledger, LEDGER_HEADERS],
        [TAB.summary, null],
        [TAB.audit, LEDGER_HEADERS.slice(0, -1)],
        [TAB.bills, BILL_HEADERS],
        [TAB.budgets, BUDGET_HEADERS],
        [TAB.members, MEMBER_HEADERS],
        [TAB.categories, CATEGORY_HEADERS],
      ];
      specs.forEach(function (s) {
        var sh = tab(s[0]);
        if (s[1] && sh.getLastRow() === 0) {
          sh.getRange(1, 1, 1, s[1].length).setValues([s[1]]);
          styleHeader(sh, s[1].length);
          var jsonCol = s[1].indexOf('Record_JSON');
          if (jsonCol >= 0) sh.hideColumns(jsonCol + 1);
        }
        if (!s[1] && sh.getLastRow() === 0) {
          sh.getRange(1, 1).setValue('Who owes whom and company totals appear here when an admin’s app syncs.');
        }
      });
      var first = ss.getSheets()[0];
      if (first && first.getName() !== TAB.ledger && first.getLastRow() === 0 && ss.getSheets().length > 7) {
        ss.deleteSheet(first);
      }
    },
    /** Creates the template tabs the first time the server runs (cheap check afterwards). */
    ensureTabsIfMissing: function () {
      if (!ss.getSheetByName(TAB.ledger) || !ss.getSheetByName(TAB.members)) env.ensureTabs();
    },
    loadProps: function () {
      var accounts = [];
      try {
        accounts = JSON.parse(props.getProperty('COMPANY_ACCOUNTS') || '[]');
      } catch (e) {
        accounts = [];
      }
      return { orgCode: props.getProperty('ORG_CODE') || '', companyAccounts: accounts };
    },
    saveProps: function (p) {
      props.setProperty('ORG_CODE', p.orgCode || '');
      props.setProperty('COMPANY_ACCOUNTS', JSON.stringify(p.companyAccounts || []));
    },
    saveFile: function (name, mime, base64) {
      var folderId = props.getProperty('BILLS_FOLDER');
      var folder = null;
      try {
        folder = folderId ? DriveApp.getFolderById(folderId) : null;
      } catch (e) {
        folder = null;
      }
      if (!folder) {
        folder = DriveApp.createFolder('SPARC Ledger Bills');
        props.setProperty('BILLS_FOLDER', folder.getId());
      }
      var file = folder.createFile(Utilities.newBlob(Utilities.base64Decode(base64), mime, name));
      try {
        file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      } catch (e) {
        /* some Workspace domains forbid link sharing — admins still see it in Drive */
      }
      return { id: file.getId(), url: 'https://drive.google.com/file/d/' + file.getId() + '/view' };
    },
    verifyGoogle: function (proof) {
      if (proof.dev) fail_('Developer sign-in only works with the local test server.', 'AUTH');
      var url = proof.idToken
        ? 'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(proof.idToken)
        : proof.accessToken
          ? 'https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(proof.accessToken)
          : '';
      if (!url) fail_('Missing Google sign-in.', 'AUTH');
      var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      if (res.getResponseCode() !== 200) fail_('Google could not confirm your sign-in. Please try again.', 'AUTH');
      var info = JSON.parse(res.getContentText());
      if (info.aud !== CLIENT_ID && info.azp !== CLIENT_ID) {
        fail_('This sign-in was made for a different app. Check CLIENT_ID in the server script.', 'AUTH');
      }
      if (String(info.email_verified) !== 'true') fail_('Your Google e-mail address is not verified.', 'AUTH');
      var name = info.name || '';
      var picture = info.picture || '';
      if (proof.accessToken && !name) {
        var u = UrlFetchApp.fetch('https://openidconnect.googleapis.com/v1/userinfo', {
          headers: { Authorization: 'Bearer ' + proof.accessToken },
          muteHttpExceptions: true,
        });
        if (u.getResponseCode() === 200) {
          var j = JSON.parse(u.getContentText());
          name = j.name || '';
          picture = j.picture || '';
        }
      }
      return { email: info.email, name: name, picture: picture };
    },
    hmac: function (s) {
      return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(s, secret())).replace(/=+$/, '');
    },
    b64: function (s) {
      return Utilities.base64EncodeWebSafe(s, Utilities.Charset.UTF_8).replace(/=+$/, '');
    },
    unb64: function (s) {
      while (s.length % 4) s += '=';
      return Utilities.newBlob(Utilities.base64DecodeWebSafe(s)).getDataAsString('UTF-8');
    },
    ownerEmail: function () {
      return Session.getEffectiveUser().getEmail();
    },
    uuid: function () {
      return Utilities.getUuid();
    },
    nowMs: function () {
      return Date.now();
    },
    nowIso: function () {
      return new Date().toISOString();
    },
    today: function () {
      return Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
    },
    stamp: function () {
      return Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm:ss');
    },
    sheetUrl: function () {
      return ss.getUrl();
    },
    sheetName: function () {
      return ss.getName();
    },
    withLock: function (fn) {
      var lock = LockService.getScriptLock();
      lock.waitLock(25000);
      try {
        return fn();
      } finally {
        lock.releaseLock();
      }
    },
  };
  return env;
}
