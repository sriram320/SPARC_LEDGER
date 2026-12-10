# Server setup (Google Apps Script on Uday's Google Sheet)

The app talks to one small server: a Google Apps Script attached to the owner's Google Sheet. It is free and runs on Google's servers, with no hosting to pay for or maintain.

Why a server at all? Without one, every person would need edit access to the whole Sheet, and anyone could open it and read the company budgets. With the script in between:

- only **Uday's** Google account owns and opens the Sheet
- each person signs in with Google, and the script checks who they are and what level they have
- members and viewers get only their own and interpersonal figures; company budgets and company totals never leave the server for them
- a member can't change someone else's entries, even by calling the server directly

Do this **once**, signed in to the owner's Google account (Uday's). It takes about 10 minutes. You need the **Web client ID** from [GOOGLE_CLOUD_SETUP.md](GOOGLE_CLOUD_SETUP.md) first.

---

## 1. Open the Sheet and paste the script

The server is two files:

| File | What it holds | In GitHub? |
|---|---|---|
| [apps-script/Code.gs](../apps-script/Code.gs) | the server itself, plus `CLIENT_ID` (the Web client ID, public by design) and `ALLOWED_DOMAIN` (empty, so any Google account can ask to join) | yes |
| `apps-script/Config.gs` | the owner's Google addresses (`ownerEmails`, main one first; each one signs in as the **same** person) and the Sheet ID (`sheetId`) | **no**, it stays on your PC. If it's missing, copy [Config.example.gs](../apps-script/Config.example.gs) to `Config.gs` and fill it in. |

1. Sign in to Google as the account that **owns** the Sheet (one of Uday's), and open the Sheet.
2. Open **Extensions → Apps Script**.
3. Delete everything in `Code.gs`, then paste the whole content of `apps-script/Code.gs` from this project.
4. Click **+** next to *Files* → **Script**, name it `Config`, delete what's in it, and paste the whole content of `apps-script/Config.gs`.
5. Click **Save** (the disk icon).

**Turn off link sharing on the Sheet.** In the Sheet, click **Share** and set *General access* to **Restricted**. With "Anyone with the link", anyone who has the link can read the company budgets and everyone's entries, whatever their level in the app. The app doesn't need link sharing: the script reaches the Sheet as Uday.

## 2. Run `setup` once

1. In the toolbar's function list, choose **setup**, then click **▶ Run**.
2. Google asks for permission. Click **Review permissions**, pick the owner's account, then **Advanced → Go to (project name) (unsafe) → Allow**. The "unsafe" warning only means Google hasn't reviewed your own script.
3. The execution log shows a line like:
   ```
   SPARC Ledger is set up. Owner: uday@… · Organisation code: SPARC-7KQ2M9
   ```

The Sheet now has these tabs: `Master_Ledger`, `Settlement_Summary`, `Company_Audit`, `Bills`, `Budgets`, `Members`, `Categories`.

## 3. Deploy it as a web app

1. Click **Deploy → New deployment**.
2. Click the gear next to *Select type* and choose **Web app**.
3. Set:
   - Description: `SPARC Ledger`
   - **Execute as: Me** (the owner)
   - **Who has access: Anyone**
4. Click **Deploy** and copy the **Web app URL**. It ends in `/exec`.

"Anyone" only means the address can be reached. Every request still has to carry a Google sign-in that the script checks, and the person still needs an approved access level.

## 4. Give the URL to the app

| Where | How |
|---|---|
| Local (`npm run web`) | in `.env.local`: `EXPO_PUBLIC_SPARC_API_URL=https://script.google.com/macros/s/…/exec`, then restart `npm run web` |
| GitHub Pages | repo **Settings → Secrets and variables → Actions → Variables**: `EXPO_PUBLIC_SPARC_API_URL` |
| Android APK | `eas env:set --name EXPO_PUBLIC_SPARC_API_URL --value https://script.google.com/macros/s/…/exec --environment preview --visibility plaintext` |

## 5. First sign-in

1. Uday opens the app and taps **Sign in with Google** with one of the addresses in `Config.gs`.
2. He fills in his name, an emoji or his Google photo, and his accounts (any names, e.g. "HDFC Savings", "GPay UPI"), then taps **Create organisation**. He is the owner, Level 1.
3. **More → Admin panel** shows the organisation code. Tap **Share code** and send it to the team.
4. Under **Company accounts**, add the company's bank accounts and cards.
5. Under **Company budgets**, set the company budgets (e.g. Food ₹200 per month).

Each teammate signs in with Google, enters their details and the organisation code, and taps **Request access**. Uday sees the request under **Join requests** and approves it as **Member** (Level 2) or **Viewer** (Level 3), or **Admin** (Level 1), permanent or until a date.

---

## Changing the script later

After editing `Code.gs`, the live app keeps using the old version until you publish a new one:

1. **Deploy → Manage deployments**.
2. Click the pencil on the existing deployment.
3. Under **Version**, choose **New version**, then **Deploy**.

This keeps the same `/exec` URL. A **New deployment** would create a new URL, and you'd have to update it everywhere.

## Good to know

- **Script Properties** (Project Settings → Script Properties) hold the organisation code, company accounts, the Drive folder for bill photos and `SESSION_SECRET`. Deleting `SESSION_SECRET` signs everyone out; the app asks them to sign in again.
- **Bill photos** go to a Drive folder called **SPARC Ledger Bills** in the owner's Drive. Each photo is shared as "anyone with the link can view" so the app can show it; the links are only given to people involved in that entry.
- **Don't edit the data tabs by hand.** The last column (`Record_JSON`, hidden) is what the app reads back, and the visible columns are rewritten from it after every change. Correct entries in the app instead.
- **Google's quotas** for a free account (about 20,000 web-app calls a day) are far more than a team needs.
- To change the owner's addresses, edit `ownerEmails` in the `Config` file (main address first) and deploy a new version.
- The tabs are created automatically the first time the server runs, even if `setup` didn't finish. Opening the `/exec` URL in a browser shows `"sheetReady":true` when the server can reach the Sheet.

## Troubleshooting

| Symptom | Fix |
|---|---|
| App: "The server address is not set" | `EXPO_PUBLIC_SPARC_API_URL` is missing in this build. Set it (step 4) and rebuild or restart. |
| App: "This sign-in was made for a different app. Check CLIENT_ID in the server script." | `CLIENT_ID` in `Code.gs` doesn't match the app's `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`. Fix it, then deploy a new version. |
| App: "The organisation is not set up yet" | Uday (the owner) has to sign in and tap **Create organisation** before anyone can request access. |
| App can't reach the server; the browser shows a Google login page for the `/exec` URL | The deployment's **Who has access** isn't **Anyone**. Edit the deployment and change it. |
| Changes to the script have no effect | You saved but didn't deploy a new version (see above). |
| "Exception: You do not have permission to call DriveApp" | Run `setup` again from the editor and allow all permissions. |
| App: "The server cannot open the Google Sheet" | The account that deployed the script can't edit the Sheet in `Config.gs` (`sheetId`). Deploy from the account that owns the Sheet. |
