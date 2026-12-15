/**
 * LOCAL TEST SERVER for SPARC Ledger.
 *
 * Runs the real server code (apps-script/Code.gs) on your PC, storing data in
 * server/.data instead of a Google Sheet, so you can try sign-up, access
 * requests, levels and syncing without deploying anything. It accepts real
 * Google sign-ins (checked with Google, like the real server) and also
 * "Developer sign-in" (type any e-mail), which only works here.
 *
 *   npm run server             → http://localhost:8787
 *   The owner (Level 1) is the one in apps-script/Config.gs (ownerEmails).
 *   OWNER_EMAIL=a@x.com,b@y.com overrides the owner addresses.
 *
 * Data:  server/.data/db.json   (delete the folder to start from scratch)
 * Sheet: server/.data/*.csv     (what the Google Sheet tabs would contain)
 */
/* eslint-env node */
const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 8787);
// Owner addresses: the ones in Code.gs, unless OWNER_EMAIL (comma-separated) overrides them.
const OWNER_OVERRIDE = String(process.env.OWNER_EMAIL || '')
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);
const DATA = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, '.data');
const FILES = path.join(DATA, 'files');
const DB_FILE = path.join(DATA, 'db.json');
fs.mkdirSync(FILES, { recursive: true });

// ---------------------------------------------------------------- load Code.gs
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8'), sandbox, {
  filename: 'Code.gs',
});
const CONFIG = path.join(__dirname, '..', 'apps-script', 'Config.gs');
if (fs.existsSync(CONFIG)) vm.runInContext(fs.readFileSync(CONFIG, 'utf8'), sandbox, { filename: 'Config.gs' });
if (OWNER_OVERRIDE.length) sandbox.sparcConfig_ = () => ({ ownerEmails: OWNER_OVERRIDE });
const OWNER = [...(sandbox.settings_().ownerEmails || [])].join(' / ') || '(none: set apps-script/Config.gs)';
sandbox.ALLOWED_DOMAIN = '';

// ---------------------------------------------------------------- storage
function readDb() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch {
    return { tables: {}, summary: [], props: { orgCode: '', companyAccounts: [] }, secret: crypto.randomBytes(32).toString('hex') };
  }
}
let db = readDb();
const persist = () => fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 1));
persist();

const csvCell = (v) => {
  const s = v === undefined || v === null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
function writeCsv(name, rows) {
  fs.writeFileSync(path.join(DATA, `${name}.csv`), rows.map((r) => r.map(csvCell).join(',')).join('\n'));
}
const records = (name) =>
  (db.tables[name]?.rows ?? [])
    .map((r) => {
      try {
        return JSON.parse(r[db.tables[name].headers.indexOf('Record_JSON')]);
      } catch {
        return null;
      }
    })
    .filter(Boolean);

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const env = {
  load: () => ({
    members: records(sandbox.TAB.members).map(sandbox.normaliseMember_).filter(Boolean),
    txns: records(sandbox.TAB.ledger),
    budgets: records(sandbox.TAB.budgets),
    categories: records(sandbox.TAB.categories),
  }),
  loadInventory: () => ({ items: records(sandbox.TAB.inventory), moves: records(sandbox.TAB.moves) }),
  writeTable: (name, headers, rows) => {
    db.tables[name] = { headers: [...headers], rows: rows.map((r) => [...r]) };
    persist();
    const json = headers.indexOf('Record_JSON');
    const visible = (r) => (json >= 0 ? r.filter((_, i) => i !== json) : r);
    writeCsv(name, [visible(headers), ...rows.map(visible)]);
  },
  writeSummary: (rows) => {
    db.summary = rows;
    persist();
    writeCsv(sandbox.TAB.summary, rows);
  },
  appendLog: (rows) => {
    const old = db.tables[sandbox.TAB.log]?.rows ?? [];
    env.writeTable(sandbox.TAB.log, sandbox.LOG_HEADERS, [...rows, ...old]);
  },
  loadProps: () => JSON.parse(JSON.stringify(db.props)),
  saveProps: (p) => {
    db.props = { orgCode: p.orgCode || '', companyAccounts: [...(p.companyAccounts || [])], locations: [...(p.locations || [])] };
    persist();
  },
  saveFile: (name, mime, base64) => {
    const id = crypto.randomUUID();
    const ext = mime === 'image/png' ? '.png' : mime === 'image/webp' ? '.webp' : '.jpg';
    fs.writeFileSync(path.join(FILES, id + ext), Buffer.from(base64, 'base64'));
    return { id, url: `http://localhost:${PORT}/files/${id}${ext}` };
  },
  verifyGoogle: (proof) => {
    // A real Google sign-in, already checked with Google in checkGoogle() below.
    const google = checkedGoogle.get(proof);
    if (google) return google;
    const email = String(proof?.dev?.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      const e = new Error('Sign in with Google, or use Developer sign-in (type an e-mail).');
      e.code = 'AUTH';
      throw e;
    }
    return { email, name: String(proof.dev.name || email.split('@')[0]), picture: '' };
  },
  hmac: (s) => crypto.createHmac('sha256', db.secret).update(s).digest('base64url'),
  b64: (s) => Buffer.from(s, 'utf8').toString('base64url'),
  unb64: (s) => Buffer.from(s, 'base64url').toString('utf8'),
  ownerEmail: () => '',
  sheetName: () => 'Local test sheet',
  ensureTabsIfMissing: () => undefined,
  uuid: () => crypto.randomUUID(),
  nowMs: () => Date.now(),
  nowIso: () => new Date().toISOString(),
  today: () => localDate(new Date()),
  stamp: () => {
    const d = new Date();
    return `${localDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  },
  sheetUrl: () => `http://localhost:${PORT}/sheet`,
  withLock: (fn) => fn(),
};

// ---------------------------------------------------------------- real Google sign-in
// Same checks as verifyGoogle in Code.gs, done before the request reaches it
// (Apps Script fetches synchronously; Node can't). Only proof objects created
// here are trusted, so a client can't fake a checked sign-in.
const checkedGoogle = new WeakMap();
const authError = (message) => Object.assign(new Error(message), { code: 'AUTH' });

async function checkGoogle(proof) {
  const q = proof.idToken
    ? `id_token=${encodeURIComponent(proof.idToken)}`
    : `access_token=${encodeURIComponent(proof.accessToken)}`;
  const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?${q}`);
  if (!r.ok) throw authError('Google could not confirm your sign-in. Please try again.');
  const info = await r.json();
  if (info.aud !== sandbox.CLIENT_ID && info.azp !== sandbox.CLIENT_ID) {
    throw authError('This sign-in was made for a different app. Check CLIENT_ID in apps-script/Code.gs.');
  }
  if (String(info.email_verified) !== 'true') throw authError('Your Google e-mail address is not verified.');
  let name = info.name || '';
  let picture = info.picture || '';
  if (proof.accessToken && !name) {
    const u = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${proof.accessToken}` },
    });
    if (u.ok) {
      const j = await u.json();
      name = j.name || '';
      picture = j.picture || '';
    }
  }
  const checked = {};
  checkedGoogle.set(checked, { email: String(info.email || '').toLowerCase(), name, picture });
  return checked;
}

// ---------------------------------------------------------------- http
const MIME = { '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function sheetPage() {
  const order = sandbox.templateTabs_().map((t) => t.name);
  const sorted = Object.entries(db.tables).sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
  const tabs = sorted.map(([name, t]) => {
    const json = t.headers.indexOf('Record_JSON');
    const keep = (r) => (json >= 0 ? r.filter((_, i) => i !== json) : r);
    const esc = (v) => String(v ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
    // Bills: show the photo itself, like the IMAGE() cell in the real sheet.
    const photo = t.headers.indexOf('Bill_Photo');
    const link = t.headers.indexOf('Bill_Photo_Link');
    const local = `http://localhost:${PORT}/files/`;
    const cell = (r, c, i) =>
      i === photo && link >= 0 && String(r[link] ?? '').startsWith(local)
        ? `<td><img src="${esc(r[link]).replace(/"/g, '&quot;')}" style="max-height:140px;max-width:160px"></td>`
        : `<td>${esc(c)}</td>`;
    return `<h2>${esc(name)}</h2><table><tr>${keep(t.headers).map((h) => `<th>${esc(h)}</th>`).join('')}</tr>${t.rows
      .map((r) => `<tr>${keep(r).map((c, i) => cell(r, c, i)).join('')}</tr>`)
      .join('')}</table>`;
  });
  const summary = (db.summary || []).map((r) => `<tr>${r.map((c) => `<td>${String(c ?? '')}</td>`).join('')}</tr>`).join('');
  return `<!doctype html><meta charset="utf-8"><title>SPARC Ledger — test sheet</title>
<style>body{font:13px system-ui;margin:20px}table{border-collapse:collapse;margin-bottom:24px}td,th{border:1px solid #ccc;padding:4px 6px;text-align:left;vertical-align:top;max-width:320px}th{background:#0F172A;color:#fff}</style>
<h1>Test “Google Sheet” (local server)</h1><p>Organisation code: <b>${db.props.orgCode || '(owner has not signed in yet)'}</b> · Owner: ${OWNER}</p>
${tabs.join('')}<h2>Settlement_Summary</h2><table>${summary}</table>`;
}

http
  .createServer((req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors);
      return res.end();
    }
    const url = new URL(req.url, `http://localhost:${PORT}`);
    if (req.method === 'GET' && url.pathname.startsWith('/files/')) {
      const file = path.join(FILES, path.basename(url.pathname));
      if (!fs.existsSync(file)) {
        res.writeHead(404, cors);
        return res.end('Not found');
      }
      res.writeHead(200, { ...cors, 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      return fs.createReadStream(file).pipe(res);
    }
    if (req.method === 'GET' && url.pathname === '/sheet') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(sheetPage());
    }
    if (req.method === 'GET') {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, app: 'SPARC Ledger API (local test server)', owner: OWNER }));
    }
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (c) => (body += c));
    req.on('end', async () => {
      let parsed = {};
      try {
        parsed = JSON.parse(body || '{}');
      } catch {
        parsed = {};
      }
      const proof = parsed.proof || {};
      let out;
      if (parsed.action === 'login' && !proof.dev && (proof.idToken || proof.accessToken)) {
        try {
          parsed.proof = await checkGoogle(proof);
        } catch (e) {
          out = { ok: false, error: e.code === 'AUTH' ? e.message : 'Could not reach Google to check the sign-in.', code: 'AUTH' };
        }
      }
      if (!out) out = sandbox.handle_(parsed, env);
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out));
      if (parsed.action && parsed.action !== 'sync') {
        console.log(`${new Date().toLocaleTimeString()}  ${parsed.action}  ${out.ok ? 'ok' : `✗ ${out.error}`}`);
      }
    });
  })
  .listen(PORT, () => {
    console.log(`SPARC Ledger test server: http://localhost:${PORT}`);
    console.log(`Owner (Level 1 admin): ${OWNER}`);
    console.log(`Organisation code: ${db.props.orgCode || '(created when the owner first signs in)'}`);
    console.log(`Test sheet view: http://localhost:${PORT}/sheet`);
  });
