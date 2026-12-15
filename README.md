# SPARC Ledger

Group-expense tracker for **Space Propulsion Aerospace and Research Pvt Ltd**.
Each person logs what they paid and how (Cash, UPI, cards or their own named accounts). The app splits bills, applies the company's budget cover, works out who owes whom, reads bill photos to text, and keeps everything in a Google Sheet owned by Uday.

- **Works offline.** Entries are saved on the phone first and upload by themselves when the network is back.
- **Access levels.** Admin (Level 1), Member (Level 2) and Viewer (Level 3), each with its own dashboard.
- **Inventory.** Admins keep the company's stock in the app: receive, issue, return, transfer, count, scrap, and a buying list.
- **Company figures stay private.** Only admins see company budgets and company totals; the server never sends them to anyone else.

| | Web (GitHub Pages / localhost) | Android APK |
|---|---|---|
| Sign-in | Sign in with Google (browser pop-up) | Native Sign in with Google |
| Bill text extraction | Tesseract.js, in the browser | Google ML Kit, on the phone |
| Offline uploads | When the browser is back online, while the app is open | When the phone is back online, also in the background |

---

## 1. Access levels

| Level | Who | Can |
|---|---|---|
| **Owner** (Level 1) | Uday Kiran Reddy, with either of his Google accounts (set in `apps-script/Config.gs`); the same person either way | Everything an admin can, plus: make someone an admin (permanently or until a date), remove admin, change the organisation code. Owns the Google Sheet. |
| **1 · Admin** | People Uday makes admin | Approve and decline join requests, set levels, remove members, company accounts and budgets, log company spending and company sponsorship, edit any entry, see company totals, run the inventory |
| **2 · Member** | Approved teammates | Log their own spending from their own accounts, settle their own debts and credits, see their own and interpersonal balances |
| **3 · Viewer** | Approved read-only people | See their dashboard only |

**Joining:**

1. Sign in with Google.
2. A new person gives only their name, an emoji or their Google photo, and the accounts they pay from (any name: "HDFC Savings", "GPay UPI"…).
3. They enter the **organisation code** Uday shared and tap **Request access**.
4. An admin approves the request under **More → Admin panel** and chooses the level. The person's app opens by itself.

A temporary admin goes back to Member automatically after their last day.

---

## 2. Test it on this PC

You need **Node.js LTS** (`winget install OpenJS.NodeJS.LTS`, then open a new terminal).

```bash
cd "D:\LEDGER APP SPARC"
npm install
npm run server        # terminal 1: local test server on http://localhost:8787
npm run web           # terminal 2: the app on http://localhost:8081
```

`.env.local` must contain:

```
EXPO_PUBLIC_SPARC_API_URL=http://localhost:8787
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=<the Web client ID>
```

Then sign in with **Sign in with Google**. `http://localhost:8081` must be listed under the client's Authorized JavaScript origins.

- The owner's addresses from `apps-script/Config.gs` sign in as the owner. Sign in as him first and tap **Create organisation**.
- Any other Google account is a new person who has to request access with the code.
- To be several people at once, use separate browser profiles, each signed in to a different Google account.

The test server runs the **same** `apps-script/Code.gs` as the real server and keeps its data in `server/.data/`. Open **http://localhost:8787/sheet** to see the tabs the Google Sheet would have. Delete `server/.data/` to start again from nothing.

To test offline: in the browser's DevTools, open **Network** and set it to **Offline**, add an entry, then set it back to **No throttling**. The entry uploads within a few seconds.

Other commands:

```bash
npm test               # unit tests: splits, sponsor maths, budgets, settlement, bill parsing, access levels, server rules
npm run typecheck      # tsc --noEmit
npm run lint           # ESLint (expo config)
npm run export:web     # static web build into dist/
npm run build:apk      # EAS cloud build of the installable APK
```

---

## 3. Go live

1. [docs/GOOGLE_CLOUD_SETUP.md](docs/GOOGLE_CLOUD_SETUP.md): create the Google sign-in client ID (about 15 minutes).
2. [docs/SERVER_SETUP.md](docs/SERVER_SETUP.md): put the server script on Uday's Google Sheet and deploy it (about 10 minutes).
3. Put both values in `.env.local`, in GitHub (section 7) and in EAS for the APK ([docs/BUILD_APK.md](docs/BUILD_APK.md)).

---

## 4. Ledger rules (what gets recorded)

`Net Splittable = Total Bill − Company Sponsored`. Only the net amount is split, by **Equal**, **Exact ₹** or **Percent**.

**Paid with** is a dropdown: the payer's own named accounts, then **Cash, UPI, Credit card, Debit card**. When an admin pays from the company, it lists the company accounts and company Cash/UPI/cards.

**The company covers spending only up to its budget.** Admins set company budgets per category (or for all categories) under **Admin panel → Company budgets**. Anything above the budget is split among the people who had the items. If no company budget applies, the company covers nothing.

| Paid through | Covered by the company budget | The rest |
|---|---|---|
| **Personal** account | The company owes the payer this amount (a reimbursement) | Each participant owes the payer their share |
| **Company** account (admins only) | Company cost; nobody owes it | Each participant owes the **company** their share |

Example: the company's food budget has ₹200 left. Uday pays a ₹600 lunch from the company card for himself and two others. The company covers ₹200, and the other ₹400 is split three ways: each person, Uday included, owes the company about ₹133.

Members log only their own spending from their personal accounts, without company cover; an admin can add the company part to the entry afterwards.

**Settle Up** shows the fewest transfers that clear all debts (a debt-simplification graph). **Settle…** opens the settle dialog: choose **Full settlement** to clear the whole amount, or **Custom amount** to pay only part of it now. The dialog shows what is still owed after the payment, and the balances keep that rest (for example, Rahul owes ₹150 and pays ₹100: ₹50 stays owed). The same works for the company: if the company owes Uday ₹5,000 and he is reimbursed ₹2,000, **Reimburse… → Custom amount** records the ₹2,000 and the company still owes him ₹3,000. A part payment is saved as a settlement entry whose description says how much was still owed. Members can only settle debts they are part of; company reimbursements and recoveries are settled by admins. All amounts are stored as whole paise, so there are no rounding drifts.

---

## 5. Offline and uploading

- Every entry is saved on the device first with status **pending**. It keeps a UUID `Transaction_ID`, so a retry never creates a duplicate row.
- Pending entries upload automatically:
  - a few seconds after you save
  - as soon as the network comes back
  - when the app is opened
  - every 5 minutes
  - on Android, also in the background while the app is closed, when Android allows it
- Each upload also downloads the team's latest entries and updates the Google Sheet.
- An entry the server refuses (for example, it was logged for someone else) stays on the device marked **NOT ACCEPTED** with the reason, so it can be fixed.
- Admin-panel actions (approving people, levels, budgets) need a connection, because they change other people's access. So do inventory changes, because the server checks them against what is really in stock.
- **Signing out deletes the data stored on this device.** The app warns first if some entries haven't uploaded yet.

---

## 6. The Google Sheet (Uday's)

| Tab | Contents |
|---|---|
| `Company_Overview` | Company money this month and all time, each budget with what is spent and left, spending by category, and the last 12 months. Change the yellow date cell to see another month. |
| `Budgets` | Every budget and its limit |
| `Company_Expenses` | Only the entries that involve company money |
| `Master_Ledger` | Every entry: `Transaction_ID`, `Date`, `Time`, `Paid_By`, `Account_Type`, `Bank_Details`, `Category`, `Description`, `Total_Bill`, `Company_Sponsored_Amount`, `Net_Splittable_Amount`, `Split_Among`, `Per_Person_Share`, `Sync_Timestamp`, then the split data, status, bill link and bill text |
| `Member_Summary` | One line per person: paid, own share, settlements, balance with the team and with the company |
| `Member_Expenses` | Each person's own expenses and settlements, entry by entry |
| `Settlement_Summary` | Who pays whom. Updated when an admin's app uploads. |
| `Bills` | Every entry with a bill photo: the photo itself (shown in the cell), a Drive link to it, plus the text extracted from it. Bill photos are optional. |
| `Inventory` | Every item: code, category, how many, where, reorder level, cost and stock value |
| `Stock_Moves` | Every time stock came in, went out, moved, was counted or scrapped |
| `Members`, `Categories` | People and their access levels, custom categories |
| `Activity_Log` | Every sign-in and every change (entries, members, budgets, accounts, stock) with date, time, who, and old → new values. Newest first. |

Bill photos go to the **SPARC Ledger Bills** folder in Uday's Drive. The `Bills` tab shows each one with `=IMAGE()` from Drive, which needs the photo to be shared as "anyone with the link can view" (the server does this). If a Workspace domain forbids link sharing, the picture cell stays empty but the link still opens the photo for Uday. Don't edit the data tabs by hand: the hidden last column is what the app reads, and the visible columns are rewritten from it. Correct entries in the app.

---

## 7. Publish the web app on GitHub Pages

1. Create an empty repository on GitHub, for example `sparc-ledger`, then push this folder to it:
   ```bash
   git init
   git add .
   git commit -m "SPARC Ledger"
   git branch -M main
   git remote add origin https://github.com/<your-user>/sparc-ledger.git
   git push -u origin main
   ```
   On a free GitHub account, Pages only works for **public** repos. That's safe: the code contains no secrets and no data. The team's data lives in Uday's Google Sheet, behind the server's sign-in and access checks.
2. In the repo, open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Under **Settings → Secrets and variables → Actions → Variables**, add:
   - `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` (required)
   - `EXPO_PUBLIC_SPARC_API_URL` (required, the `/exec` URL)
   - `EXPO_PUBLIC_ALLOWED_EMAIL_DOMAIN` (optional)
   - `EXPO_PUBLIC_ORG_NAME` (optional)
4. Push to `main`. The workflow [.github/workflows/deploy-web.yml](.github/workflows/deploy-web.yml) builds the app and publishes it to `https://<your-user>.github.io/<repo-name>/`.
5. Add `https://<your-user>.github.io` to the Web OAuth client's **Authorized JavaScript origins** (see the Google Cloud guide).

Never commit `.env.local`.

---

## 8. Folder structure

```
App.tsx                   sign-in → join → waiting for approval → app; tab shell
index.ts                  registers the Android background task, then the app
app.json / app.config.js  Expo config (package com.sparc.ledger, permissions, plugins)
eas.json                  EAS build profiles (preview/production → .apk)
apps-script/Code.gs       THE SERVER: Google Apps Script on Uday's Sheet (sign-in check, levels, data, tabs)
apps-script/Config.example.gs  template for Config.gs: owner e-mails + Sheet ID (Config.gs itself is not in Git)
server/dev-server.js      local test server: runs Code.gs on this PC with a JSON file instead of the Sheet
src/
  types.ts                Member, Transaction, Budget, access levels, payment methods (money in paise)
  config.ts               org name, client ID, server URL, sync timings
  theme.ts                colours, radii, spacing, category icons
  navigation.tsx          tab bar with the orange + button, stack routes, screen header
  api/                    client.ts (calls the server), sync.ts (upload + merge), summary.ts (summary tab rows)
  domain/                 pure logic, unit-tested, no React
    access.ts             levels, temporary admin expiry, who may edit or settle what
    split.ts              equal / exact / percent shares, sponsor deduction
    ledger.ts             balances, company accountability, entry descriptions
    settle.ts             minimum cash-flow debt simplification
    stats.ts              day/month/all spend stats, a person's own stats, who owes whom
    budget.ts             budget windows, usage and company cover
    inventory.ts          stock totals, low-stock alerts, buying list, the stock form
    receiptParse.ts       finds total / date / merchant in bill text
  google/                 Sign in with Google: auth.ts (web), auth.native.ts (Android)
  lib/                    money, dates, ids, network status, share/confirm helpers
  receipts/               camera/gallery capture, OCR, local bill storage
  scheduler/              Android background upload task and optional EOD reminder
  state/AppStore.tsx      the single store: data, session, permissions, auto-sync, all actions
  storage/db.ts           on-device storage
  components/             UI kit (cards, chips, rings, dropdown, toast, profile form, settle dialog…)
  screens/
    AccessScreens         sign-in, profile + organisation code, waiting for approval, my profile
    DashboardScreen       admin dashboard (company + personal + budgets) or member/viewer dashboard (own + interpersonal)
    AddExpenseScreen      bill scan + extracted text, payer, "Paid with" dropdown, split, company cover (admins)
    BalancesScreen        Settle Up: transfers, net balances, company accountability (admins), history
    MemberDetailScreen    one person vs everyone (and vs the company)
    BillsScreen           bill photos, extracted text, upload status
    AdminScreen           admin panel: org code, join requests, levels, temporary admin, company accounts
    BudgetsScreen         company and personal budgets (admins)
    HistoryScreen         History tab (admins): every transaction by day, with search
    InventoryScreen       More → Inventory (admins): items, buying list, history, places
    InventoryItemScreens  one item, and the form that adds or changes it
    StockScreens          receive / issue / return / transfer / count / scrap
    SettingsScreen        "More": profile, admin panel, inventory, upload status, EOD reminder, sign out
tests/
  domain.test.ts          domain logic and access levels
  inventory.test.ts       stock logic
  server.test.ts          the server script: joining, levels, what each level can see and change
docs/                     Google Cloud, server and APK guides
.github/workflows/        GitHub Pages deployment of the web app
```

---

## 9. Inventory (Level 1 only)

**More → Inventory** works like Odoo's inventory: nobody types over a stock figure. Each change is recorded as an operation with its own number, and the stock is what those operations add up to.

| Button | For | Number |
|---|---|---|
| **Receive** | New stock coming in. Updates the item's average cost. | `IN/00001` |
| **Issue** | Stock going to a person or project. Never more than there is. | `OUT/00001` |
| **Return** | Something issued comes back | `RET/00001` |
| **Transfer** | From one place to another | `INT/00001` |
| **Count** | Type what is really there; the app corrects the difference | `ADJ/00001` |
| **Scrap** | Damaged, expired or lost | `SCR/00001` |

- **Items:** name, category, unit, cost, vendor and a code (made automatically). An item can be tracked by lot or by serial number.
- **To buy:** items at or below "Reorder at", with how many reach "Fill up to".
- **Places:** where stock is kept. The first is **Main store**.
- **Mistakes:** open the operation in **History** and cancel it. It stays in the history, marked as cancelled. It can't be cancelled once that stock has been used.

---

## 10. Known limits

- On the web, uploads happen while the app is open in a tab. On Android, the background task also uploads when the app is closed, as often as Android allows (at least 15 minutes apart).
- A Google sign-in to the app lasts 30 days; then the app asks again. Entries made meanwhile stay on the device.
- Bill-text extraction is a helper, not an accountant. Check the detected total before saving.
- Apps Script answers in about 1–2 seconds, so uploads aren't instant, but they never block you from logging the next entry.
