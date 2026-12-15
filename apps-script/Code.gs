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
 *   • Sheets (see templateTabs_): Company_Overview first, Activity_Log last.
 *     The hidden last column of the data sheets (Record_JSON) is what the app
 *     reads back — edit entries in the app, not in the sheet.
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
  overview: 'Company_Overview',
  memberSummary: 'Member_Summary',
  memberExpenses: 'Member_Expenses',
  log: 'Activity_Log',
  ledger: 'Master_Ledger',
  summary: 'Settlement_Summary',
  audit: 'Company_Expenses',
  bills: 'Bills',
  budgets: 'Budgets',
  inventory: 'Inventory',
  moves: 'Stock_Moves',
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
  'Bill_Photo', 'Bill_Photo_Link', 'Extracted_Text',
];
/** Bills tab: the column that shows the photo itself (an IMAGE() of the Drive file). */
var BILL_PHOTO_COL = BILL_HEADERS.indexOf('Bill_Photo');
/** Height of a Bills row, in pixels, so the photo is big enough to read. */
var BILL_ROW_HEIGHT = 160;
var MEMBER_HEADERS = [
  'Name', 'Email', 'Access_Level', 'Status', 'Admin_Until', 'Accounts', 'Emoji', 'Requested_At', 'Member_ID', 'Record_JSON',
];
var BUDGET_HEADERS = [
  'Name', 'Category', 'Funding', 'Period', 'Amount', 'Start_Date', 'End_Date', 'Active', 'Budget_ID', 'Record_JSON',
];
var CATEGORY_HEADERS = ['Category', 'Active', 'Updated_At', 'Record_JSON'];
var INVENTORY_HEADERS = [
  'Item', 'Item_Code', 'Category', 'Unit', 'On_Hand', 'Where', 'Reorder_At', 'Status', 'Cost_Each', 'Stock_Value', 'Vendor',
  'Tracking', 'Notes', 'Updated_At', 'Item_ID', 'Record_JSON',
];
var MOVE_HEADERS = [
  'Reference', 'Date', 'Time', 'Operation', 'Item', 'Lot_Or_Serial', 'In_Out', 'Quantity', 'Unit', 'From', 'To', 'Cost_Each',
  'Value', 'Vendor_Or_Person', 'Note', 'Done_By', 'Status', 'Move_ID', 'Record_JSON',
];
var BILL_TEXT_MAX = 2000;
var OCR_MAX = 8000;
var MAX_UPLOAD_CHARS = 12 * 1024 * 1024; // base64 characters (~9 MB image)

// ============================================================ the Google Sheet template

/** Raise this number when the template changes: the server then rebuilds the layout by itself. */
var TEMPLATE_VERSION = '4';
var OVERVIEW_BUDGETS = 20; // rows reserved on Company_Overview
var OVERVIEW_CUSTOM_CATEGORIES = 12;
var SUMMARY_MEMBERS = 60; // rows reserved on Member_Summary
var BUILT_IN_CATEGORIES = ['Food', 'Amenities', 'Travel', 'Stay'];

var MEMBER_EXPENSE_HEADERS = [
  'Member', 'Date', 'Time', 'Entry_Type', 'Category', 'Description', 'Paid_By', 'Account_Type', 'Total_Bill',
  'Paid_Own_Money', 'Paid_Company_Account', 'Own_Share', 'Settlement_Paid', 'Settlement_Received',
  'Balance_With_Team', 'Balance_With_Company', 'Transaction_ID', 'Member_ID',
];
var MEMBER_EXPENSE_MONEY = [8, 9, 10, 11, 12, 13, 14, 15];
var LOG_HEADERS = ['When', 'Name', 'Email', 'Access_Level', 'Action', 'Item', 'Details', 'Entry_ID'];

/** Every sheet, in order: company first, then entries and people, the activity log last. */
function templateTabs_() {
  var purple = '#7C2D92';
  var teal = '#14B8A6';
  var orange = '#FF6B3D';
  var green = '#3BB273';
  var slate = '#0F172A';
  return [
    { name: TAB.overview, color: purple, widths: [330, 130, 150, 130, 130, 130, 130, 90, 110] },
    { name: TAB.budgets, color: purple, headers: BUDGET_HEADERS, widths: [180, 120, 110, 100, 110, 110, 110, 80, 120, 80] },
    { name: TAB.audit, color: purple, headers: LEDGER_HEADERS.slice(0, -1), widths: ledgerWidths_() },
    { name: TAB.ledger, color: orange, headers: LEDGER_HEADERS, widths: ledgerWidths_() },
    { name: TAB.memberSummary, color: teal, widths: [180, 130, 100, 80, 130, 150, 130, 130, 130, 140, 150, 160, 80], hide: [13] },
    {
      name: TAB.memberExpenses, color: teal, headers: MEMBER_EXPENSE_HEADERS,
      widths: [150, 95, 65, 110, 110, 230, 150, 110, 110, 130, 160, 110, 130, 150, 150, 160, 120, 120], hide: [17, 18],
    },
    { name: TAB.summary, color: teal, widths: [420, 160, 140, 140, 140, 100] },
    { name: TAB.bills, color: orange, headers: BILL_HEADERS, widths: [120, 95, 65, 150, 110, 110, 230, 110, 170, 260, 360] },
    { name: TAB.inventory, color: green, headers: INVENTORY_HEADERS, widths: [220, 110, 130, 60, 80, 220, 90, 80, 100, 110, 160, 110, 240, 190, 120, 80] },
    { name: TAB.moves, color: green, headers: MOVE_HEADERS, widths: [100, 95, 65, 140, 220, 130, 80, 80, 60, 130, 130, 100, 110, 170, 240, 150, 100, 120, 80] },
    { name: TAB.members, color: slate, headers: MEMBER_HEADERS, widths: [170, 230, 150, 100, 110, 240, 70, 190, 120, 80] },
    { name: TAB.categories, color: slate, headers: CATEGORY_HEADERS, widths: [180, 80, 200, 80] },
    { name: TAB.log, color: slate, headers: LOG_HEADERS, widths: [150, 170, 230, 110, 200, 240, 520, 120] },
  ];
}

function ledgerWidths_() {
  return [120, 95, 65, 150, 110, 140, 110, 230, 110, 190, 160, 220, 190, 150, 110, 90, 80, 210, 190, 220, 260, 80];
}

/** One column of Master_Ledger without its header. `end` is '' in Google Sheets (open-ended range). */
function ledgerCol_(col, end) {
  return TAB.ledger + '!$' + col + '$2:$' + col + (end ? '$' + end : '');
}

/** SUMIFS over the live entries of one kind in Master_Ledger (I total, J company part, K members' part). */
function ledgerSum_(col, kind, extra) {
  var l = function (c) { return TAB.ledger + '!$' + c + ':$' + c; };
  var f = 'SUMIFS(' + l(col) + ',' + l('O') + ',"' + kind + '",' + l('Q') + ',"ACTIVE"';
  (extra || []).forEach(function (x) { f += ',' + l(x[0]) + ',' + x[1]; });
  return f + ')';
}

/**
 * Company_Overview: live formulas over Master_Ledger and Budgets.
 * Returns { rows: values and formulas, styles: { styleName: [A1 ranges] } }.
 */
function overviewSheet_(end) {
  var rows = [];
  var styles = {};
  var style = function (name, a1) { (styles[name] = styles[name] || []).push(a1); };
  var put = function (cells) { rows.push(cells); return rows.length; };
  var month = 'TEXT($B$3,"yyyy-mm")';
  var inMonth = ['B', month + '&"-*"'];
  var n;

  put(['COMPANY OVERVIEW']);
  style('title', 'A1');
  put([ORG_NAME + '. The SPARC Ledger app fills in this file by itself.']);
  style('note', 'A2');
  put(['Month shown', '=TODAY()', 'Type any date in the yellow cell to see that month.']);
  style('label', 'A3');
  style('input', 'B3');
  style('note', 'C3');
  put([]);

  // ---------------------------------------------------------------- money
  n = put(['COMPANY MONEY']);
  style('section', 'A' + n + ':I' + n);
  n = put(['Figure (₹)', 'This month', 'All time']);
  style('head', 'A' + n + ':C' + n);
  var both = function (label, col, kind, extra) {
    return put([label, '=' + ledgerSum_(col, kind, (extra || []).concat([inMonth])), '=' + ledgerSum_(col, kind, extra)]);
  };
  var firstMoney = rows.length + 1;
  var all = both('Total spent by everyone', 'I', 'EXPENSE');
  both('   Company’s part', 'J', 'EXPENSE');
  both('   Members’ part', 'K', 'EXPENSE');
  both('Paid from company accounts', 'I', 'EXPENSE', [['E', '"Company"']]);
  var owed = both('Company’s part that members paid themselves', 'J', 'EXPENSE', [['E', '"Personal"']]);
  var paidBack = both('   Already paid back to members', 'I', 'SETTLEMENT', [['D', '"Company"']]);
  var due = put(['Company still owes members', '', '=C' + owed + '-C' + paidBack]);
  var share = both('Members’ part paid from company accounts', 'K', 'EXPENSE', [['E', '"Company"']]);
  var recovered = both('   Already paid back to the company', 'I', 'SETTLEMENT', [['L', '"Company"']]);
  var toRecover = put(['Members still owe the company', '', '=C' + share + '-C' + recovered]);
  style('money', 'B' + firstMoney + ':C' + toRecover);
  [all, due, toRecover].forEach(function (r) { style('bold', 'A' + r + ':C' + r); });
  put([]);

  // ---------------------------------------------------------------- budgets
  n = put(['BUDGETS (month shown, or the budget’s own dates)']);
  style('section', 'A' + n + ':I' + n);
  n = put(['Budget', 'Category', 'Counts', 'Period', 'Limit (₹)', 'Spent (₹)', 'Left (₹)', 'Used', 'Status']);
  style('head', 'A' + n + ':I' + n);
  var firstBudget = rows.length + 1;
  for (var i = 0; i < OVERVIEW_BUDGETS; i++) put(budgetLine_(rows.length + 1, i + 2, month, end));
  style('money', 'E' + firstBudget + ':G' + rows.length);
  style('percent', 'H' + firstBudget + ':H' + rows.length);
  var statusRange = 'I' + firstBudget + ':I' + rows.length;
  put([]);

  // ---------------------------------------------------------------- categories
  n = put(['SPENDING BY CATEGORY (month shown)']);
  style('section', 'A' + n + ':I' + n);
  n = put(['Category', 'Total (₹)', 'Company’s part (₹)', 'Members’ part (₹)', 'All time (₹)']);
  style('head', 'A' + n + ':E' + n);
  var firstCat = rows.length + 1;
  var catRow = function (name) {
    var r = rows.length + 1;
    var sum = function (col, extra) {
      return '=IF($A' + r + '="","",' + ledgerSum_(col, 'EXPENSE', [['G', '$A' + r]].concat(extra)) + ')';
    };
    put([name, sum('I', [inMonth]), sum('J', [inMonth]), sum('K', [inMonth]), sum('I', [])]);
  };
  BUILT_IN_CATEGORIES.forEach(catRow);
  for (var k = 0; k < OVERVIEW_CUSTOM_CATEGORIES; k++) {
    var src = TAB.categories + '!$A$' + (k + 2);
    // skips blanks and names already listed above
    catRow('=IF(' + src + '="","",IF(COUNTIF($A$' + firstCat + ':$A' + rows.length + ',' + src + ')>0,"",' + src + '))');
  }
  var lastCat = rows.length;
  var total = rows.length + 2;
  put(['Other'].concat(['B', 'C', 'D', 'E'].map(function (c) {
    return '=' + c + total + '-SUM(' + c + firstCat + ':' + c + lastCat + ')';
  })));
  put([
    'Total',
    '=' + ledgerSum_('I', 'EXPENSE', [inMonth]), '=' + ledgerSum_('J', 'EXPENSE', [inMonth]),
    '=' + ledgerSum_('K', 'EXPENSE', [inMonth]), '=' + ledgerSum_('I', 'EXPENSE'),
  ]);
  style('money', 'B' + firstCat + ':E' + total);
  style('bold', 'A' + total + ':E' + total);
  put([]);

  // ---------------------------------------------------------------- months
  n = put(['MONTH BY MONTH (12 months up to the month shown)']);
  style('section', 'A' + n + ':I' + n);
  n = put(['Month', 'Total (₹)', 'Company’s part (₹)', 'Members’ part (₹)']);
  style('head', 'A' + n + ':D' + n);
  var firstMonth = rows.length + 1;
  for (var m = 0; m < 12; m++) {
    var inThat = ['B', 'TEXT($A' + (rows.length + 1) + ',"yyyy-mm")&"-*"'];
    put([
      '=EDATE(DATE(YEAR($B$3),MONTH($B$3),1),' + (0 - m) + ')',
      '=' + ledgerSum_('I', 'EXPENSE', [inThat]),
      '=' + ledgerSum_('J', 'EXPENSE', [inThat]),
      '=' + ledgerSum_('K', 'EXPENSE', [inThat]),
    ]);
  }
  style('month', 'A' + firstMonth + ':A' + rows.length);
  style('money', 'B' + firstMonth + ':D' + rows.length);
  put([]);

  // ---------------------------------------------------------------- inventory
  n = put(['INVENTORY']);
  style('section', 'A' + n + ':I' + n);
  var stock = function (c) { return TAB.inventory + '!$' + c + ':$' + c; };
  n = put(['Stock value (₹)', '=SUM(' + stock('J') + ')']);
  style('money', 'B' + n);
  style('bold', 'A' + n + ':B' + n);
  put(['Items kept', '=COUNTIF(' + stock('H') + ',"OK")+COUNTIF(' + stock('H') + ',"LOW")+COUNTIF(' + stock('H') + ',"OUT")']);
  put(['   Running low', '=COUNTIF(' + stock('H') + ',"LOW")']);
  put(['   Out of stock', '=COUNTIF(' + stock('H') + ',"OUT")']);
  put([]);

  // ---------------------------------------------------------------- guide
  n = put(['SHEETS IN THIS FILE']);
  style('section', 'A' + n + ':I' + n);
  [
    [TAB.overview, 'This page: company money, budgets, spending by category and by month.'],
    [TAB.budgets, 'Every budget and its limit. Change budgets in the app: Admin panel, Company budgets.'],
    [TAB.audit, 'Only the entries that involve company money.'],
    [TAB.ledger, 'Every entry ever made, including deleted ones (Status = VOID).'],
    [TAB.memberSummary, 'One line per person: what they paid, their share, and what they owe or get back.'],
    [TAB.memberExpenses, 'Every person’s own expenses, entry by entry.'],
    [TAB.summary, 'Who has to pay whom. Updated when an admin’s app syncs.'],
    [TAB.bills, 'Bill photos and the text read from them.'],
    [TAB.inventory, 'Every item the company keeps: how many, where, and what it is worth.'],
    [TAB.moves, 'Every time stock came in, went out, moved, was counted or scrapped.'],
    [TAB.members, 'People, their access level and accounts.'],
    [TAB.categories, 'Custom categories added in the app.'],
    [TAB.log, 'Every sign-in and every change, with date and time. Newest first.'],
  ].forEach(function (g) {
    n = put(g);
    style('label', 'A' + n);
    style('note', 'B' + n);
  });
  n = put(['Change things in the app, not here: the app rewrites these sheets.']);
  style('note', 'A' + n);

  return { rows: rows, styles: styles, statusRange: statusRange };
}

/** One line of the budget table: row `r` of Company_Overview shows row `br` of Budgets. */
function budgetLine_(r, br, month, end) {
  var b = function (col) { return TAB.budgets + '!$' + col + '$' + br; };
  var lc = function (c) { return ledgerCol_(c, end); };
  var day = function (custom, dd) { return 'IF(' + b('D') + '="CUSTOM",' + b(custom) + ',' + month + '&"' + dd + '")'; };
  var ifRow = function (f) { return '=IF($A' + r + '="","",' + f + ')'; };
  return [
    '=IF(' + b('A') + '="","",' + b('A') + ')',
    ifRow(b('B')),
    ifRow('IF(' + b('C') + '="COMPANY","Company’s part",IF(' + b('C') + '="PERSONAL","Members’ part","Whole bill"))'),
    ifRow('IF(' + b('D') + '="CUSTOM",' + b('F') + '&" to "&' + b('G') + ',"Monthly")'),
    ifRow(b('E')),
    ifRow(
      'SUMPRODUCT((' + lc('O') + '="EXPENSE")*(' + lc('Q') + '="ACTIVE")' +
      '*(' + lc('B') + '>=' + day('F', '-01') + ')*(' + lc('B') + '<=' + day('G', '-31') + ')' +
      '*(((' + b('B') + '="All")+(' + lc('G') + '=' + b('B') + '))>0)' +
      '*((' + b('C') + '="COMPANY")*' + lc('J') + '+(' + b('C') + '="PERSONAL")*' + lc('K') + '+(' + b('C') + '="ALL")*' + lc('I') + '))'
    ),
    ifRow('E' + r + '-F' + r),
    ifRow('IF(E' + r + '=0,0,F' + r + '/E' + r + ')'),
    ifRow('IF(' + b('H') + '="No","Off",IF(F' + r + '>E' + r + ',"OVER BUDGET",IF(F' + r + '>=0.8*E' + r + ',"Nearly used","OK")))'),
  ];
}

/** Member_Summary: one line per person, added up from Member_Expenses by Member_ID. */
function memberSummarySheet_() {
  var rows = [[
    'Member', 'Access', 'Status', 'Entries', 'Paid own money (₹)', 'Paid company account (₹)', 'Own share (₹)',
    'Own share, month shown on overview (₹)', 'Settlements paid (₹)', 'Settlements received (₹)',
    'Balance with team (₹): plus gets back, minus owes', 'Balance with company (₹): plus gets back, minus owes', 'Member_ID',
  ]];
  var x = function (c) { return TAB.memberExpenses + '!$' + c + ':$' + c; };
  var line = function (i) {
    var src = function (c) { return '=IF(' + TAB.members + '!$A$' + i + '="","",' + TAB.members + '!$' + c + '$' + i + ')'; };
    var sum = function (c, extra) {
      return '=IF($A' + i + '="","",SUMIFS(' + x(c) + ',' + x('R') + ',$M' + i + (extra || '') + '))';
    };
    return [
      src('A'), src('C'), src('D'),
      '=IF($A' + i + '="","",COUNTIFS(' + x('R') + ',$M' + i + '))',
      sum('J'), sum('K'), sum('L'),
      sum('L', ',' + x('B') + ',TEXT(' + TAB.overview + '!$B$3,"yyyy-mm")&"-*"'),
      sum('M'), sum('N'), sum('O'), sum('P'), src('I'),
    ];
  };
  for (var i = 2; i < SUMMARY_MEMBERS + 2; i++) rows.push(line(i));
  return { rows: rows, styles: { money: ['E2:L' + rows.length] } };
}

/**
 * One row per person per live entry, following the app's ledger rules:
 * personal account → sharers owe the payer, the company owes the payer its part;
 * company account → sharers owe the company.
 */
function memberExpenseRows_(txns, nameOf) {
  var out = [];
  txns.forEach(function (t) {
    if (t.status !== 'ACTIVE') return;
    var per = {};
    var order = [];
    var row = function (id) {
      if (!per[id]) {
        per[id] = { own: 0, company: 0, share: 0, paid: 0, received: 0, team: 0, co: 0 };
        order.push(id);
      }
      return per[id];
    };
    if (t.entryType === 'SETTLEMENT') {
      var to = t.shares[0] ? t.shares[0].memberId : '';
      if (!to) return;
      if (t.paidById === COMPANY) {
        row(to).received += t.totalPaise;
        row(to).co -= t.totalPaise;
      } else if (to === COMPANY) {
        row(t.paidById).paid += t.totalPaise;
        row(t.paidById).co += t.totalPaise;
      } else {
        row(t.paidById).paid += t.totalPaise;
        row(t.paidById).team += t.totalPaise;
        row(to).received += t.totalPaise;
        row(to).team -= t.totalPaise;
      }
    } else {
      var fromCompany = t.accountType === 'COMPANY';
      var payer = row(t.paidById);
      if (fromCompany) {
        payer.company += t.totalPaise;
      } else {
        payer.own += t.totalPaise;
        payer.team += t.totalPaise - t.sponsoredPaise;
        payer.co += t.sponsoredPaise;
      }
      t.shares.forEach(function (s) {
        var p = row(s.memberId);
        p.share += s.amountPaise;
        if (fromCompany) p.co -= s.amountPaise;
        else p.team -= s.amountPaise;
      });
    }
    order.forEach(function (id) {
      var p = per[id];
      out.push([
        nameOf(id), t.date, t.time, t.entryType === 'SETTLEMENT' ? 'Settlement' : 'Expense', t.category, t.description,
        nameOf(t.paidById), t.accountType === 'COMPANY' ? 'Company' : 'Personal', rupees_(t.totalPaise),
        rupees_(p.own), rupees_(p.company), rupees_(p.share), rupees_(p.paid), rupees_(p.received),
        rupees_(p.team), rupees_(p.co), t.id, id,
      ]);
    });
  });
  // grouped by person, newest first
  return out.sort(function (a, b) {
    return a[0].localeCompare(b[0]) || a[17].localeCompare(b[17]) || (b[1] + b[2]).localeCompare(a[1] + a[2]);
  });
}

// ------------------------------------------------------------ activity log

/** Remembers one line for Activity_Log; it is written once the request has succeeded. */
function log_(ctx, action, item, details, id) {
  ctx.logs = ctx.logs || [];
  ctx.logs.push({ action: action, item: item || '', details: details || '', id: id || '' });
}

function flushLogs_(ctx) {
  if (!ctx.logs || !ctx.logs.length || !ctx.env.appendLog) return;
  var stamp = ctx.env.stamp();
  var level = effectiveLevel_(ctx.me, ctx.today);
  var who = ctx.me ? ctx.me.name : ctx.name || '';
  var access = ctx.me && ctx.me.isOwner ? 'Owner' : level ? LEVEL_NAMES[level] : 'No access yet';
  try {
    ctx.env.appendLog(
      ctx.logs.map(function (l) {
        return [stamp, who, ctx.email, access, l.action, l.item, String(l.details).slice(0, 1000), l.id];
      })
    );
  } catch (e) {
    /* the log must never block someone's entry or sign-in */
  }
}

function money_(p) {
  return '₹' + rupees_(p).toFixed(2);
}

function txnItem_(t, nameOf) {
  if (t.entryType === 'SETTLEMENT') {
    return nameOf(t.paidById) + ' → ' + nameOf(t.shares[0] ? t.shares[0].memberId : '') + ' ' + money_(t.totalPaise);
  }
  return (t.description || t.category) + ' ' + money_(t.totalPaise);
}

function txnFields_(t, nameOf) {
  return [
    ['Date', t.date + ' ' + t.time],
    ['Paid by', nameOf(t.paidById)],
    ['Account', t.accountType === 'COMPANY' ? 'Company' : 'Personal'],
    ['Paid with', t.bankDetails],
    ['Category', t.category],
    ['Description', t.description],
    ['Total', money_(t.totalPaise)],
    ['Company’s part', money_(t.sponsoredPaise)],
    ['Split', t.shares.map(function (s) { return nameOf(s.memberId) + ' ' + money_(s.amountPaise); }).join(', ')],
    ['Bill photo', t.receipt && t.receipt.driveFileId ? 'yes' : 'no'],
  ];
}

/** "Total: ₹200.00 → ₹250.00; …" with only the fields that differ. */
function changes_(before, after) {
  return after
    .map(function (f, i) {
      return before[i][1] === f[1] ? '' : f[0] + ': ' + (before[i][1] || '(empty)') + ' → ' + (f[1] || '(empty)');
    })
    .filter(function (s) { return s; })
    .join('; ');
}

function logTxn_(ctx, before, after, nameOf) {
  var kind = after.entryType === 'SETTLEMENT' ? 'Settlement' : 'Expense';
  var fields = txnFields_(after, nameOf);
  var text = fields
    .map(function (f) { return f[1] ? f[0] + ': ' + f[1] : ''; })
    .filter(function (s) { return s; })
    .join('; ');
  var item = txnItem_(after, nameOf);
  if (!before) return log_(ctx, kind + ' added', item, text, after.id);
  if (before.status !== after.status) {
    return log_(ctx, kind + (after.status === 'VOID' ? ' deleted' : ' restored'), item, text, after.id);
  }
  var diff = changes_(txnFields_(before, nameOf), fields);
  if (diff) log_(ctx, kind + ' changed', item, diff, after.id);
}

function memberAccess_(m) {
  return LEVEL_NAMES[m.level] + (m.level === 1 && m.adminUntil ? ' until ' + m.adminUntil : '');
}

function budgetFields_(b) {
  return [
    ['Name', b.name],
    ['Category', b.category || 'All'],
    ['Counts', b.funding === 'COMPANY' ? 'Company’s part' : b.funding === 'PERSONAL' ? 'Members’ part' : 'Whole bill'],
    ['Period', b.period === 'CUSTOM' ? b.startDate + ' to ' + b.endDate : 'Monthly'],
    ['Limit', money_(b.amountPaise)],
    ['Active', b.active ? 'yes' : 'no'],
  ];
}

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
  return json_({ ok: true, app: 'SPARC Ledger API', version: API_VERSION, template: TEMPLATE_VERSION, sheetReady: ready, sheetError: error });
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
      var out = dispatch_(action, body, ctx);
      flushLogs_(ctx);
      return out;
    });
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err), code: (err && err.code) || 'ERROR' };
  }
}

function dispatch_(action, body, ctx) {
  switch (action) {
    case 'join': return join_(body, ctx);
    case 'profile': return profile_(body, ctx);
    case 'sync': return sync_(body, ctx);
    case 'admin.member': return adminMember_(body, ctx);
    case 'admin.budget': return adminBudget_(body, ctx);
    case 'admin.org': return adminOrg_(body, ctx);
    case 'admin.item': return adminItem_(body, ctx);
    case 'admin.stock': return adminStock_(body, ctx);
    case 'admin.stockUndo': return adminStockUndo_(body, ctx);
    case 'admin.location': return adminLocation_(body, ctx);
    case 'uploadBill': return uploadBill_(body, ctx);
  }
  fail_('Unknown request: ' + action, 'BAD_REQUEST');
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
  var ctx = { env: env, me: me, email: email, name: String(who.name || ''), today: env.today() };
  log_(ctx, 'Signed in', '', 'Google account: ' + signedInAs);
  try {
    env.withLock(function () { flushLogs_(ctx); });
  } catch (e) {
    /* the sheet is busy: signing in matters more than the log line */
  }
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
    log_(ctx, ctx.me ? 'Profile changed' : 'Organisation created', p.name);
    ctx.me = me;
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
    log_(ctx, me.status === 'ACTIVE' ? 'Profile changed' : 'Access requested', p.name);
    ctx.me = me;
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
  var p = cleanProfile_(body);
  var was = copy_(ctx.me);
  applyProfile_(ctx.me, p);
  ctx.me.updatedAt = ctx.now;
  saveMembers_(ctx);
  if (was.name !== p.name && ctx.db.txns.length) saveTxns_(ctx); // the new name on every sheet
  var fields = function (m) {
    return [['Name', m.name], ['Emoji', m.emoji], ['Photo', m.photoUrl ? 'yes' : 'no'], ['Accounts', m.accounts.join(', ')]];
  };
  var diff = changes_(fields(was), fields(ctx.me));
  if (diff) log_(ctx, 'Profile changed', p.name, diff);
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
  var nameOf = nameOf_(db);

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
    logTxn_(ctx, existing, t, nameOf);
    if (existing) db.txns[db.txns.indexOf(existing)] = t;
    else db.txns.push(t);
    byId[t.id] = t;
    changed += 1;
  });
  if (changed) saveTxns_(ctx);

  var catsBefore = {};
  db.categories.forEach(function (c) { catsBefore[c.name.toLowerCase()] = c.active; });
  if (level <= 2 && Array.isArray(push.categories) && mergeCategories_(db, push.categories)) {
    db.categories.forEach(function (c) {
      var old = catsBefore[c.name.toLowerCase()];
      if (old !== c.active && (old !== undefined || c.active)) log_(ctx, c.active ? 'Category added' : 'Category removed', c.name);
    });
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
    inventory: level === 1 ? inventoryView_(ctx) : null,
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
  var access = function () { return [['Status', target.status], ['Access', memberAccess_(target)]]; };
  var was = access();
  target.level = level;
  target.adminUntil = adminUntil;
  target.status = status;
  target.updatedAt = ctx.now;
  saveMembers_(ctx);
  var verb = 'Access changed';
  if (was[0][1] !== status) {
    if (status === 'ACTIVE') verb = was[0][1] === 'PENDING' ? 'Member approved' : 'Member restored';
    if (status === 'REMOVED') verb = 'Member removed';
    if (status === 'REJECTED') verb = 'Request declined';
  }
  log_(ctx, verb, target.name + ' (' + target.email + ')', changes_(was, access()));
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
  var fields = budgetFields_(budget);
  log_(
    ctx,
    existing ? 'Budget changed' : 'Budget added',
    name,
    existing ? changes_(budgetFields_(existing), fields) : fields.map(function (f) { return f[0] + ': ' + f[1]; }).join('; '),
    id
  );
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
    var old = (props.companyAccounts || []).join(', ');
    props.companyAccounts = body.companyAccounts
      .map(function (a) { return str_(a).replace(/\s+/g, ' ').slice(0, 40); })
      .filter(function (a) {
        var k = a.toLowerCase();
        if (!a || seen[k]) return false;
        seen[k] = true;
        return true;
      })
      .slice(0, 12);
    log_(ctx, 'Company accounts changed', '', changes_([['Accounts', old]], [['Accounts', props.companyAccounts.join(', ')]]));
  }
  if (body.newCode) {
    props.orgCode = newCode_();
    log_(ctx, 'New organisation code');
  }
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
  log_(ctx, 'Bill photo uploaded', name, file.url);
  return { ok: true, fileId: file.id, url: file.url };
}

// ------------------------------------------------------------ inventory (Level 1 only)

/**
 * Stock works like Odoo's inventory: nothing is overwritten, every change is a
 * move of some quantity from one place to another ('' = outside the company),
 * and what is on hand is the sum of the moves.
 */
var STOCK_KINDS = {
  RECEIPT: { code: 'IN', label: 'Stock received', takes: false, adds: true },
  ISSUE: { code: 'OUT', label: 'Stock issued', takes: true, adds: false },
  RETURN: { code: 'RET', label: 'Stock returned', takes: false, adds: true },
  TRANSFER: { code: 'INT', label: 'Stock transferred', takes: true, adds: true },
  ADJUST: { code: 'ADJ', label: 'Stock counted', takes: false, adds: true },
  SCRAP: { code: 'SCR', label: 'Stock scrapped', takes: true, adds: false },
};
var DEFAULT_LOCATION = 'Main store';
var MAX_STOCK_QTY = 1e9;
var MOVES_SENT = 500; // newest moves sent to the app; the sheet keeps all of them

/** Items, moves and locations: read only when a request needs them. */
function inventory_(ctx) {
  if (ctx.inv) return ctx.inv;
  var raw = ctx.env.loadInventory();
  var locations = ctx.env.loadProps().locations || [];
  ctx.inv = {
    items: raw.items.filter(function (i) { return i && i.id && i.name; }),
    moves: raw.moves.filter(function (m) { return m && m.id && m.itemId && STOCK_KINDS.hasOwnProperty(m.kind); }),
    locations: locations.length ? locations.slice() : [DEFAULT_LOCATION],
  };
  return ctx.inv;
}

/** Quantities are kept to 3 decimals. Blank or not a number → NaN. */
function qty_(v) {
  if (v === undefined || v === null || v === '') return NaN;
  return round3_(Number(v));
}

function round3_(n) {
  return isFinite(n) ? Math.round(n * 1000) / 1000 : NaN;
}

function stockKey_(itemId, location, lot) {
  return JSON.stringify([itemId, location, lot]);
}

/** What is on hand: { key of item + location + lot: quantity }. */
function stockOnHand_(moves) {
  var have = {};
  moves.forEach(function (m) {
    if (m.status !== 'VOID') moveStock_(have, m);
  });
  return have;
}

function moveStock_(have, m) {
  var add = function (location, qty) {
    if (!location) return;
    var k = stockKey_(m.itemId, location, m.lot);
    have[k] = round3_((have[k] || 0) + qty);
  };
  add(m.from, -m.qty);
  add(m.to, m.qty);
}

/** Total on hand of one item, everywhere (or only one lot of it). */
function stockTotal_(have, itemId, lot) {
  return round3_(Object.keys(have).reduce(function (sum, k) {
    var p = JSON.parse(k);
    return p[0] === itemId && (lot === undefined || p[2] === lot) ? sum + have[k] : sum;
  }, 0));
}

function stockStatus_(item, qty) {
  if (qty <= 0) return 'OUT';
  return item.minQty > 0 && qty <= item.minQty ? 'LOW' : 'OK';
}

function inventoryView_(ctx) {
  var inv = inventory_(ctx);
  var have = stockOnHand_(inv.moves);
  var quants = [];
  Object.keys(have).forEach(function (k) {
    var p = JSON.parse(k);
    if (have[k]) quants.push({ itemId: p[0], location: p[1], lot: p[2], qty: have[k] });
  });
  return {
    asOf: ctx.now,
    items: inv.items,
    quants: quants,
    moves: inv.moves.slice(-MOVES_SENT).reverse(),
    locations: inv.locations,
  };
}

function itemFields_(i) {
  return [
    ['Name', i.name],
    ['Code', i.sku],
    ['Category', i.category],
    ['Unit', i.unit],
    ['Cost', money_(i.costPaise)],
    ['Reorder at', i.minQty ? String(i.minQty) : ''],
    ['Fill up to', i.maxQty ? String(i.maxQty) : ''],
    ['Vendor', i.vendor],
    ['Tracking', i.tracking],
    ['Notes', i.notes],
    ['In use', i.active ? 'yes' : 'no'],
  ];
}

/** The next free item code: ITM-0001, ITM-0002… */
function nextSku_(items) {
  var top = items.reduce(function (n, i) {
    var m = /^ITM-(\d+)$/.exec(i.sku);
    return m ? Math.max(n, Number(m[1])) : n;
  }, 0);
  return 'ITM-' + ('0000' + (top + 1)).slice(-Math.max(4, String(top + 1).length));
}

/** Adds or changes an item. `opening` (new items only) puts the stock you already have on the shelf. */
function adminItem_(body, ctx) {
  requireAdmin_(ctx);
  var inv = inventory_(ctx);
  var r = body.item || {};
  var id = str_(r.id);
  if (!/^[A-Za-z0-9-]{8,64}$/.test(id)) fail_('Bad item id.', 'BAD_REQUEST');
  var existing = findBy_(inv.items, function (i) { return i.id === id; });
  var others = inv.items.filter(function (i) { return i !== existing; });

  var name = str_(r.name).replace(/\s+/g, ' ').slice(0, 80);
  if (!name) fail_('Give the item a name.', 'BAD_REQUEST');
  var active = r.active !== false;
  if (active && others.some(function (i) { return i.active && i.name.toLowerCase() === name.toLowerCase(); })) {
    fail_('You already have an item called “' + name + '”.', 'BAD_REQUEST');
  }
  var sku = str_(r.sku).replace(/\s+/g, ' ').slice(0, 40) || (existing ? existing.sku : '') || nextSku_(inv.items);
  if (others.some(function (i) { return i.sku.toLowerCase() === sku.toLowerCase(); })) {
    fail_('The item code “' + sku + '” is already used by another item.', 'BAD_REQUEST');
  }
  var cost = int_(r.costPaise || 0);
  if (!(cost >= 0) || cost > 1e11) fail_('Enter a valid cost.', 'BAD_REQUEST');
  var minQty = qty_(r.minQty || 0);
  var maxQty = qty_(r.maxQty || 0);
  if (!(minQty >= 0) || !(maxQty >= 0) || minQty > MAX_STOCK_QTY || maxQty > MAX_STOCK_QTY) {
    fail_('Enter valid reorder quantities.', 'BAD_REQUEST');
  }
  if (maxQty && maxQty < minQty) fail_('“Fill up to” cannot be less than “Reorder at”.', 'BAD_REQUEST');
  var tracking = r.tracking === 'LOT' || r.tracking === 'SERIAL' ? r.tracking : 'NONE';
  if (existing) {
    var left = stockTotal_(stockOnHand_(inv.moves), id);
    if (left !== 0 && existing.tracking !== tracking) {
      fail_('Lot / serial tracking can only be changed when nothing is in stock.', 'BAD_REQUEST');
    }
    if (left !== 0 && existing.active && !active) {
      fail_('There is still stock of this item. Issue, scrap or count it to zero first.', 'BAD_REQUEST');
    }
  }
  var item = {
    id: id,
    name: name,
    sku: sku,
    category: str_(r.category).replace(/\s+/g, ' ').slice(0, 40) || 'General',
    unit: str_(r.unit).slice(0, 12) || 'pcs',
    costPaise: cost,
    minQty: minQty,
    maxQty: maxQty,
    vendor: str_(r.vendor).slice(0, 60),
    notes: str_(r.notes).slice(0, 500),
    tracking: tracking,
    active: active,
    createdAt: existing ? existing.createdAt : ctx.now,
    updatedAt: ctx.now,
  };
  var fields = itemFields_(item);
  if (existing) {
    inv.items[inv.items.indexOf(existing)] = item;
    var diff = changes_(itemFields_(existing), fields);
    var verb = existing.active === active ? 'Item changed' : active ? 'Item restored' : 'Item removed';
    if (diff) log_(ctx, verb, name, diff, id);
  } else {
    inv.items.push(item);
    log_(
      ctx, 'Item added', name,
      fields.map(function (f) { return f[1] ? f[0] + ': ' + f[1] : ''; }).filter(function (s) { return s; }).join('; '),
      id
    );
  }
  var o = body.opening;
  if (o && qty_(o.qty) > 0) {
    postStock_(ctx, inv, {
      id: o.id, kind: 'ADJUST', to: o.location, date: o.date, time: o.time, note: 'Opening stock',
      lines: [{ itemId: id, qty: o.qty }],
    });
  }
  saveInventory_(ctx);
  return { ok: true, inventory: inventoryView_(ctx) };
}

/** Receive, issue, return, transfer, count or scrap. */
function adminStock_(body, ctx) {
  requireAdmin_(ctx);
  if (postStock_(ctx, inventory_(ctx), body.op || {})) saveInventory_(ctx);
  return { ok: true, inventory: inventoryView_(ctx) };
}

function stockLocation_(inv, name) {
  var wanted = str_(name).toLowerCase();
  var found = findBy_(inv.locations, function (l) { return l.toLowerCase() === wanted; });
  if (!found) fail_('Choose a location.', 'BAD_REQUEST');
  return found;
}

/** Adds the moves of one operation. Returns false when it was already recorded (the app tried again). */
function postStock_(ctx, inv, op) {
  var name = str_(op.kind);
  if (!STOCK_KINDS.hasOwnProperty(name)) fail_('Unknown stock operation.', 'BAD_REQUEST');
  var kind = STOCK_KINDS[name];
  var opId = str_(op.id);
  if (!/^[A-Za-z0-9-]{8,64}$/.test(opId)) fail_('Bad operation id.', 'BAD_REQUEST');
  if (inv.moves.some(function (m) { return m.opId === opId; })) return false;
  var date = str_(op.date);
  var time = str_(op.time);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) fail_('Enter a valid date.', 'BAD_REQUEST');
  var from = kind.takes ? stockLocation_(inv, op.from) : '';
  var to = kind.adds ? stockLocation_(inv, op.to) : '';
  if (from && from === to) fail_('Choose two different locations.', 'BAD_REQUEST');
  var lines = Array.isArray(op.lines) ? op.lines : [];
  if (!lines.length) fail_('Add at least one item.', 'BAD_REQUEST');
  if (lines.length > 200) fail_('That is too many lines for one operation.', 'BAD_REQUEST');

  var number = inv.moves.reduce(function (n, m) {
    return m.kind === name ? Math.max(n, Number(String(m.ref).split('/')[1]) || 0) : n;
  }, 0) + 1;
  var ref = kind.code + '/' + ('00000' + number).slice(-Math.max(5, String(number).length));
  var have = stockOnHand_(inv.moves);
  var counted = {};
  var text = [];

  lines.forEach(function (l, i) {
    var item = findBy_(inv.items, function (x) { return x.id === str_(l && l.itemId); });
    if (!item || !item.active) fail_('An item in this list no longer exists.', 'BAD_REQUEST');
    var lot = item.tracking === 'NONE' ? '' : str_(l.lot).replace(/\s+/g, ' ').slice(0, 40);
    var lotWord = item.tracking === 'SERIAL' ? 'serial number' : 'lot number';
    if (item.tracking !== 'NONE' && !lot) fail_('Enter the ' + lotWord + ' of ' + item.name + '.', 'BAD_REQUEST');
    var label = item.name + (lot ? ' (' + lot + ')' : '');
    var qty = qty_(l.qty);
    if (!(qty >= 0) || qty > MAX_STOCK_QTY || (qty === 0 && name !== 'ADJUST')) {
      fail_('Enter the quantity of ' + label + '.', 'BAD_REQUEST');
    }
    if (item.tracking === 'SERIAL' && qty !== 1 && !(name === 'ADJUST' && qty === 0)) {
      fail_('Each serial number is one piece: ' + label + '.', 'BAD_REQUEST');
    }
    var m = {
      id: opId + '-' + (i + 1), opId: opId, ref: ref, kind: name, itemId: item.id, lot: lot, qty: qty, from: from, to: to,
      unitCostPaise: item.costPaise, date: date, time: time, partner: str_(op.partner).slice(0, 80),
      note: str_(op.note).slice(0, 300), byName: ctx.me.name, byEmail: ctx.email, createdAt: ctx.now, status: 'ACTIVE',
    };
    if (name === 'ADJUST') {
      // you type what is really there; the difference becomes the move
      var k = stockKey_(item.id, to, lot);
      if (counted[k]) fail_(label + ' is in the list twice.', 'BAD_REQUEST');
      counted[k] = true;
      m.before = have[k] || 0;
      m.counted = qty;
      m.qty = round3_(Math.abs(qty - m.before));
      if (qty < m.before) {
        m.from = to;
        m.to = '';
      }
    }
    if (m.from && (have[stockKey_(item.id, m.from, lot)] || 0) < m.qty) {
      fail_(
        'Only ' + (have[stockKey_(item.id, m.from, lot)] || 0) + ' ' + item.unit + ' of ' + label + ' in ' + m.from + '.',
        'BAD_REQUEST'
      );
    }
    if (item.tracking === 'SERIAL' && m.to && !m.from && m.qty && stockTotal_(have, item.id, lot) > 0) {
      fail_('Serial number ' + lot + ' of ' + item.name + ' is already in stock.', 'BAD_REQUEST');
    }
    if (name === 'RECEIPT') {
      var given = l.unitCostPaise === undefined || l.unitCostPaise === null ? item.costPaise : int_(l.unitCostPaise);
      if (!(given >= 0) || given > 1e11) fail_('Enter a valid cost for ' + label + '.', 'BAD_REQUEST');
      m.unitCostPaise = given;
      // average cost: what is on the shelf and what just arrived, together
      var old = Math.max(0, stockTotal_(have, item.id));
      item.costPaise = Math.round((old * item.costPaise + m.qty * given) / (old + m.qty));
    }
    moveStock_(have, m);
    inv.moves.push(m);
    text.push(label + (name === 'ADJUST' ? ' ' + m.before + ' → ' + m.counted : ' ' + m.qty) + ' ' + item.unit);
  });

  log_(
    ctx, kind.label, ref,
    [text.join(', '), from ? 'From: ' + from : '', to ? (name === 'ADJUST' ? 'At: ' : 'To: ') + to : '',
      str_(op.partner) ? 'With: ' + str_(op.partner) : '', str_(op.note) ? 'Note: ' + str_(op.note) : '']
      .filter(function (s) { return s; }).join('; '),
    opId
  );
  return true;
}

/** Cancels an operation that was entered by mistake. It stays in the history, marked as cancelled. */
function adminStockUndo_(body, ctx) {
  requireAdmin_(ctx);
  var inv = inventory_(ctx);
  var opId = str_(body.opId);
  var mine = inv.moves.filter(function (m) { return m.opId === opId; });
  if (!mine.length) fail_('That operation was not found.', 'NOT_FOUND');
  if (mine[0].status === 'VOID') return { ok: true, inventory: inventoryView_(ctx) };

  mine.forEach(function (m) { m.status = 'VOID'; });
  var have = stockOnHand_(inv.moves);
  mine.forEach(function (m) {
    var item = findBy_(inv.items, function (i) { return i.id === m.itemId; });
    [m.from, m.to].forEach(function (location) {
      if (location && (have[stockKey_(m.itemId, location, m.lot)] || 0) < 0) {
        fail_('This cannot be cancelled: some of that stock has already been used or moved. Use Count to correct it.', 'BAD_REQUEST');
      }
    });
    if (item && item.tracking === 'SERIAL' && stockTotal_(have, m.itemId, m.lot) > 1) {
      fail_('This cannot be cancelled: serial number ' + m.lot + ' is in stock again.', 'BAD_REQUEST');
    }
  });
  // take a cancelled receipt out of the average cost again
  inv.items.forEach(function (item) {
    var got = mine.filter(function (m) { return m.kind === 'RECEIPT' && m.itemId === item.id; });
    if (!got.length) return;
    var left = stockTotal_(have, item.id);
    var qty = got.reduce(function (s, m) { return s + m.qty; }, 0);
    var value = got.reduce(function (s, m) { return s + m.qty * m.unitCostPaise; }, 0);
    var cost = left > 0 ? Math.round(((left + qty) * item.costPaise - value) / left) : -1;
    if (cost >= 0) item.costPaise = cost;
  });
  log_(ctx, 'Stock operation cancelled', mine[0].ref, STOCK_KINDS[mine[0].kind].label, opId);
  saveInventory_(ctx);
  return { ok: true, inventory: inventoryView_(ctx) };
}

/** Adds or removes a place where stock is kept. */
function adminLocation_(body, ctx) {
  requireAdmin_(ctx);
  var inv = inventory_(ctx);
  var name = str_(body.name).replace(/\s+/g, ' ').slice(0, 40);
  if (!name) fail_('Give the location a name.', 'BAD_REQUEST');
  if (body.remove) {
    var found = stockLocation_(inv, name);
    var have = stockOnHand_(inv.moves);
    if (Object.keys(have).some(function (k) { return JSON.parse(k)[1] === found && have[k]; })) {
      fail_('There is still stock in ' + found + '. Move it first.', 'BAD_REQUEST');
    }
    if (inv.locations.length < 2) fail_('Keep at least one location.', 'BAD_REQUEST');
    inv.locations.splice(inv.locations.indexOf(found), 1);
    log_(ctx, 'Location removed', found);
  } else {
    if (inv.locations.some(function (l) { return l.toLowerCase() === name.toLowerCase(); })) {
      fail_('You already have a location called “' + name + '”.', 'BAD_REQUEST');
    }
    if (inv.locations.length >= 50) fail_('That is too many locations.', 'BAD_REQUEST');
    inv.locations.push(name);
    log_(ctx, 'Location added', name);
  }
  var props = ctx.env.loadProps();
  props.locations = inv.locations;
  ctx.env.saveProps(props);
  return { ok: true, inventory: inventoryView_(ctx) };
}

function saveInventory_(ctx) {
  var inv = inventory_(ctx);
  var have = stockOnHand_(inv.moves);
  var items = inv.items.slice().sort(function (a, b) {
    return a.category.localeCompare(b.category) || a.name.localeCompare(b.name);
  });
  ctx.env.writeTable(TAB.inventory, INVENTORY_HEADERS, items.map(function (i) { return itemRow_(i, have); }), [8, 9], [4, 6]);
  var byId = {};
  inv.items.forEach(function (i) { byId[i.id] = i; });
  ctx.env.writeTable(TAB.moves, MOVE_HEADERS, inv.moves.map(function (m) { return moveRow_(m, byId[m.itemId]); }), [11, 12], [7]);
}

function itemRow_(i, have) {
  var qty = stockTotal_(have, i.id);
  var places = {};
  Object.keys(have).forEach(function (k) {
    var p = JSON.parse(k);
    if (p[0] === i.id && have[k]) places[p[1]] = round3_((places[p[1]] || 0) + have[k]);
  });
  return [
    i.name, i.sku, i.category, i.unit, qty,
    Object.keys(places).map(function (l) { return l + ': ' + places[l]; }).join('; '),
    i.minQty || '', i.active ? stockStatus_(i, qty) : 'Removed', rupees_(i.costPaise), rupees_(qty * i.costPaise), i.vendor,
    i.tracking === 'SERIAL' ? 'Serial numbers' : i.tracking === 'LOT' ? 'Lots' : 'None', i.notes, i.updatedAt, i.id,
    JSON.stringify(i),
  ];
}

function moveRow_(m, item) {
  return [
    m.ref, m.date, m.time, STOCK_KINDS[m.kind].label, item ? item.name : m.itemId, m.lot,
    m.from && m.to ? 'Moved' : !m.qty ? 'No change' : m.to ? 'In' : 'Out',
    m.qty, item ? item.unit : '', m.from, m.to, rupees_(m.unitCostPaise), rupees_(m.qty * m.unitCostPaise), m.partner, m.note,
    m.byName, m.status === 'VOID' ? 'CANCELLED' : 'DONE', m.id, JSON.stringify(m),
  ];
}

// ------------------------------------------------------------ sheet rows

function saveMembers_(ctx) {
  ctx.env.writeTable(TAB.members, MEMBER_HEADERS, ctx.db.members.map(memberRow_), []);
}

function nameOf_(db) {
  var names = {};
  db.members.forEach(function (m) { names[m.id] = m.name; });
  return function (id) { return id === COMPANY ? 'Company' : names[id] || id; };
}

function saveTxns_(ctx) {
  var db = ctx.db;
  var nameOf = nameOf_(db);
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
    [],
    { imageCol: BILL_PHOTO_COL, rowHeight: BILL_ROW_HEIGHT },
  );
  ctx.env.writeTable(TAB.memberExpenses, MEMBER_EXPENSE_HEADERS, memberExpenseRows_(live, nameOf), MEMBER_EXPENSE_MONEY);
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
    billPhotoId_(t.receipt.driveFileId),
    t.receipt.driveUrl,
    t.receipt.ocrText.slice(0, BILL_TEXT_MAX),
  ];
}

/** The Drive file id of a bill photo, or '' if it isn't uploaded yet (or isn't a plain id). */
function billPhotoId_(id) {
  var s = str_(id);
  return /^[A-Za-z0-9_-]{10,200}$/.test(s) ? s : '';
}

/** Sheet formula that shows a bill photo from Drive inside its cell. */
function billPhotoFormula_(id) {
  var s = billPhotoId_(id);
  return s ? '=IMAGE("https://drive.google.com/thumbnail?id=' + s + '&sz=w600", 1)' : '';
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

  /** Makes sure the sheet has at least this many rows and columns. */
  function room(sh, rows, cols) {
    if (sh.getMaxRows() < rows) sh.insertRowsAfter(sh.getMaxRows(), rows - sh.getMaxRows());
    if (sh.getMaxColumns() < cols) sh.insertColumnsAfter(sh.getMaxColumns(), cols - sh.getMaxColumns());
  }

  /** Text people typed must stay text: a leading = + - @ would otherwise run as a formula in the sheet. */
  function safe(v) {
    return typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v;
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

  /** Writes a formula sheet (Company_Overview, Member_Summary) and formats it. */
  function fillSheet(sh, spec) {
    var width = spec.rows.reduce(function (w, r) { return Math.max(w, r.length); }, 1);
    room(sh, spec.rows.length, width);
    sh.clear();
    sh.clearConditionalFormatRules();
    sh.getRange(1, 1, spec.rows.length, width).setValues(
      spec.rows.map(function (r) {
        var out = r.slice();
        while (out.length < width) out.push('');
        return out;
      })
    );
    var each = function (name, fn) {
      if (spec.styles[name]) fn(sh.getRangeList(spec.styles[name]));
    };
    each('title', function (l) { l.setFontSize(18).setFontWeight('bold'); });
    each('section', function (l) { l.setBackground('#7C2D92').setFontColor('#FFFFFF').setFontWeight('bold'); });
    each('head', function (l) { l.setBackground('#EDE7F3').setFontWeight('bold'); });
    each('bold', function (l) { l.setFontWeight('bold'); });
    each('label', function (l) { l.setFontWeight('bold'); });
    each('note', function (l) { l.setFontColor('#6B7280'); });
    each('input', function (l) {
      l.setBackground('#FFF59D').setFontWeight('bold').setNumberFormat('mmm yyyy').setHorizontalAlignment('center');
    });
    each('money', function (l) { l.setNumberFormat('#,##0.00'); });
    each('percent', function (l) { l.setNumberFormat('0%'); });
    each('month', function (l) { l.setNumberFormat('mmm yyyy').setHorizontalAlignment('left'); });
    if (spec.statusRange) {
      var range = sh.getRange(spec.statusRange);
      var rule = function (text, back, fore) {
        return SpreadsheetApp.newConditionalFormatRule()
          .whenTextEqualTo(text).setBackground(back).setFontColor(fore).setBold(true).setRanges([range]).build();
      };
      sh.setConditionalFormatRules([
        rule('OVER BUDGET', '#FEE2E2', '#B91C1C'),
        rule('Nearly used', '#FEF3C7', '#92400E'),
        rule('OK', '#DCFCE7', '#166534'),
      ]);
    }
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
    loadInventory: function () {
      return { items: readJsonColumn(TAB.inventory), moves: readJsonColumn(TAB.moves) };
    },
    /**
     * opts.imageCol: a column holding Drive file ids, shown as the pictures themselves
     * (IMAGE formulas, built here from checked ids, never from typed text).
     * opts.rowHeight: height of the data rows.
     */
    writeTable: function (name, headers, rows, moneyCols, numberCols, opts) {
      var sh = tab(name);
      sh.clearContents();
      var width = headers.length;
      var data = [headers].concat(
        rows.map(function (r) {
          var out = r.slice(0, width);
          while (out.length < width) out.push('');
          return out.map(safe);
        }),
      );
      room(sh, data.length, width);
      if (rows.length) {
        // keep dates, times and ids as plain text (Sheets would turn them into dates)
        sh.getRange(2, 1, rows.length, width).setNumberFormat('@');
        moneyCols.forEach(function (c) {
          sh.getRange(2, c + 1, rows.length, 1).setNumberFormat('#,##0.00');
        });
        (numberCols || []).forEach(function (c) {
          sh.getRange(2, c + 1, rows.length, 1).setNumberFormat('General');
        });
      }
      sh.getRange(1, 1, data.length, width).setValues(data);
      if (opts && opts.imageCol >= 0 && rows.length) {
        var pics = sh.getRange(2, opts.imageCol + 1, rows.length, 1);
        pics.setNumberFormat('General');
        pics.setFormulas(rows.map(function (r) { return [billPhotoFormula_(r[opts.imageCol])]; }));
        if (opts.rowHeight) sh.setRowHeights(2, rows.length, opts.rowHeight);
        sh.getRange(2, 1, rows.length, width).setVerticalAlignment('top');
      }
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
        return out.map(safe);
      });
      room(sh, data.length, width);
      sh.getRange(1, 1, data.length, width).setValues(data);
      sh.getRange(1, 1, data.length, 1).setFontWeight('bold');
    },
    /** New lines for Activity_Log, newest at the top. */
    appendLog: function (rows) {
      if (!rows.length) return;
      var sh = tab(TAB.log);
      var width = LOG_HEADERS.length;
      if (sh.getLastRow() === 0) {
        sh.getRange(1, 1, 1, width).setValues([LOG_HEADERS]);
        styleHeader(sh, width);
      }
      sh.insertRowsAfter(1, rows.length);
      sh.getRange(2, 1, rows.length, width)
        .setFontWeight('normal')
        .setBackground(null)
        .setFontColor('#000000')
        .setNumberFormat('@')
        .setVerticalAlignment('top')
        .setValues(rows.map(function (r) { return r.map(safe); }));
      sh.getRange(2, 6, rows.length, 2).setWrap(true);
    },
    /** Builds (or repairs) the whole template. Entries already in the sheet are kept. */
    ensureTabs: function () {
      var oldAudit = ss.getSheetByName('Company_Audit'); // its name in the first version
      if (oldAudit && !ss.getSheetByName(TAB.audit)) oldAudit.setName(TAB.audit);
      var specs = templateTabs_();
      specs.forEach(function (s, i) {
        var sh = tab(s.name);
        sh.setTabColor(s.color);
        room(sh, 2, s.widths.length);
        s.widths.forEach(function (w, col) { sh.setColumnWidth(col + 1, w); });
        if (s.headers) {
          if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, s.headers.length).setValues([s.headers]);
          styleHeader(sh, s.headers.length);
          var json = s.headers.indexOf('Record_JSON');
          if (json >= 0) sh.hideColumns(json + 1);
        }
        (s.hide || []).forEach(function (col) { sh.hideColumns(col); });
        ss.setActiveSheet(sh);
        ss.moveActiveSheet(i + 1);
      });
      // the empty "Sheet1" every new Google Sheet starts with
      var blank = ss.getSheetByName('Sheet1');
      if (blank && blank.getLastRow() === 0) ss.deleteSheet(blank);
      ss.setActiveSheet(ss.getSheetByName(TAB.log));
      ss.moveActiveSheet(ss.getSheets().length);

      fillSheet(tab(TAB.overview), overviewSheet_(''));
      var people = tab(TAB.memberSummary);
      var peopleSpec = memberSummarySheet_();
      fillSheet(people, peopleSpec);
      styleHeader(people, peopleSpec.rows[0].length);
      people.getRange(1, 1, 1, peopleSpec.rows[0].length).setWrap(true).setVerticalAlignment('middle');
      people.setFrozenColumns(1);
      var summary = tab(TAB.summary);
      if (summary.getLastRow() === 0) {
        summary.getRange(1, 1).setValue('Who pays whom appears here when an admin’s app syncs.');
      }
      // rebuild the sheets that are made from the entries
      var ctx = { env: env, db: env.load() };
      if (ctx.db.txns.length) saveTxns_(ctx);
      ss.setActiveSheet(tab(TAB.overview));
      props.setProperty('TEMPLATE_VERSION', TEMPLATE_VERSION);
    },
    /** Creates the template the first time the server runs, and again when a sheet is missing or the template is newer. */
    ensureTabsIfMissing: function () {
      var ready = function () {
        if (props.getProperty('TEMPLATE_VERSION') !== TEMPLATE_VERSION) return false;
        var names = ss.getSheets().map(function (sh) { return sh.getName(); });
        return templateTabs_().every(function (s) { return names.indexOf(s.name) >= 0; });
      };
      if (ready()) return;
      env.withLock(function () {
        if (!ready()) env.ensureTabs();
      });
    },
    loadProps: function () {
      var list = function (key) {
        try {
          return JSON.parse(props.getProperty(key) || '[]');
        } catch (e) {
          return [];
        }
      };
      return {
        orgCode: props.getProperty('ORG_CODE') || '',
        companyAccounts: list('COMPANY_ACCOUNTS'),
        locations: list('STOCK_LOCATIONS'),
      };
    },
    saveProps: function (p) {
      props.setProperty('ORG_CODE', p.orgCode || '');
      props.setProperty('COMPANY_ACCOUNTS', JSON.stringify(p.companyAccounts || []));
      props.setProperty('STOCK_LOCATIONS', JSON.stringify(p.locations || []));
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
