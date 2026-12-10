# Google Cloud setup (Sign in with Google)

You do this once, about 15 minutes. The app uses Google only to know **who** is signing in. It never asks for access to anyone's Drive or Sheets: the Sheet is reached only through the server script ([SERVER_SETUP.md](SERVER_SETUP.md)), which runs as Uday.

At the end you'll have:

- a **Web client ID**, used by the web app **and** by the Android app
- an **Android OAuth client** registered with the APK's SHA-1 fingerprint

You need a Google account. If the company uses Google Workspace, use the Workspace admin account (or ask the admin), so you can choose **Internal** in step 3.

> Google has renamed parts of the console. The OAuth consent screen now lives under **Google Auth Platform**, with the pages *Branding*, *Audience*, *Data access* and *Clients*. If your console still shows **APIs & Services → OAuth consent screen**, the same fields are there.

---

## 1. Create a project

1. Open <https://console.cloud.google.com/> and click the project picker at the top, then **New project**.
2. Name: `SPARC Ledger`. Click **Create**, then select the new project.

## 2. No APIs to enable

Sign-in needs no extra API. The Sheets and Drive work is done by the Apps Script, which has its own built-in access, so skip **APIs & Services → Library**.

## 3. Consent screen (Google Auth Platform)

Open **Google Auth Platform**. If it asks you to get started, fill in these pages:

**Branding**
- App name: `SPARC Ledger`
- User support email and developer contact: your email
- Authorized domains: you can leave this empty while testing. If you publish on GitHub Pages and Google asks for one, add `<your-user>.github.io`.

**Audience**
- **Internal**: pick this if your organisation uses Google Workspace. Only accounts in your Workspace can sign in, with no user limit and no Google review. This is the best option.
- **External**: pick this if people use personal Gmail accounts. Then, under **Audience**, click **Publish app** (status **In production**). Because the app only asks for basic sign-in scopes, Google doesn't need to review it, and anyone with a Google account can sign in. They still can't see anything until Uday approves their join request. (You can also stay in **Testing** and list each person under **Test users**, up to 100. Anyone not on that list can't sign in.)

**Data access → Add or remove scopes.** Add only:

| Scope | Why |
|---|---|
| `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile` | know who is signing in (name, e-mail, photo) |

These are non-sensitive scopes, so no verification is needed. Don't add Sheets or Drive scopes: the app doesn't use them.

## 4. Web client ID (needed for web AND Android)

1. Go to **Google Auth Platform → Clients → Create client** (older consoles: **APIs & Services → Credentials → Create credentials → OAuth client ID**).
2. Application type: **Web application**. Name: `SPARC Ledger Web`.
3. Under **Authorized JavaScript origins**, add every address the web app is opened from. Enter scheme and host only, with no path and no trailing slash:
   - `http://localhost:8081` for `npm run web`
   - `https://<your-github-user>.github.io` for GitHub Pages
4. **Authorized redirect URIs**: leave empty. The app uses the pop-up token flow.
5. Click **Create** and copy the **Client ID**. It looks like `1234567890-abc...apps.googleusercontent.com`.

Put the client ID in four places:

| Where | How |
|---|---|
| Server script | `CLIENT_ID` at the top of `Code.gs` ([SERVER_SETUP.md](SERVER_SETUP.md), step 1). The script accepts only sign-ins made for this ID. |
| Local development | Copy `.env.example` to `.env.local` and set `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=...`, then restart `npm run web` |
| GitHub Pages | Repo **Settings → Secrets and variables → Actions → Variables → New repository variable**, named `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` |
| Android APK (EAS) | `npx eas-cli@latest env:set --name EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID --value <id> --environment preview --visibility plaintext`. Also run it with `--environment production` if you build that profile. |

The client ID isn't a secret: it ships inside the web page. The real protection is the origin list (web), the SHA-1 (Android) and the test-user list or Internal audience.

Optional: to allow only company accounts, set `EXPO_PUBLIC_ALLOWED_EMAIL_DOMAIN=yourcompany.com` the same way, and `ALLOWED_DOMAIN` in `Code.gs`. The script's setting is the one that is enforced.

## 5. Android OAuth client (SHA-1 fingerprint)

Android sign-in only works when Google recognises **the exact signing key** of the APK. EAS creates that key on your first build, so do step 5 **after** the first `eas build` (see [BUILD_APK.md](BUILD_APK.md)).

**Get the SHA-1.** Pick one method:

- **EAS credentials** (simplest):
  ```bash
  npx eas-cli@latest credentials -p android
  ```
  Choose the build profile (`preview`), then **Keystore**. It prints `SHA1 Fingerprint: AB:CD:...`.
- **Config Doctor**, the Google Sign-In library's own checker. With the APK installed on a phone connected by USB, or an emulator:
  ```bash
  npx @react-native-google-signin/config-doctor
  ```
  It reads the installed app's fingerprint and tells you whether a matching Android client exists.
- **Expo dashboard:** expo.dev → your project → **Credentials → Android → com.sparc.ledger**.

**Create the client.**

1. Go to **Clients → Create client → Android**. Name: `SPARC Ledger Android`.
2. Package name: `com.sparc.ledger`.
3. SHA-1 certificate fingerprint: paste the value from above.
4. Click **Create**. You **don't** need to copy this client's ID anywhere: the app keeps using the *Web* client ID, and Google matches the Android client by package name and SHA-1.

Each signing key needs its own Android client. If you later make another build profile with a different keystore, or distribute through the Play Store (Play re-signs with its own key: **Play Console → App integrity**), add one more Android client with that SHA-1.

Changes can take a few minutes to apply.

## 6. Check it works

1. Finish [SERVER_SETUP.md](SERVER_SETUP.md) so the app has a server URL.
2. Run `npm run web` and tap **Sign in with Google**. Choose your account. Google shows only "name, e-mail and profile picture".
3. As Uday, fill in the profile and tap **Create organisation**. As anyone else, fill in the profile and the organisation code and tap **Request access**.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Web: `origin_mismatch` or `redirect_uri_mismatch` | The address in the browser isn't in **Authorized JavaScript origins**. Add it exactly (e.g. `http://localhost:8081`, with no trailing `/`). |
| Web: nothing happens on Sign in | The browser blocked the pop-up. Allow pop-ups for the site. |
| `access_denied` / "has not completed the Google verification process" | External app in Testing: add that person under **Audience → Test users**. |
| Android: "Google rejected this build (DEVELOPER_ERROR)" | The SHA-1 or package name doesn't match an Android client, or the APK was built without `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`. Run Config Doctor. |
| Android: "Google Sign-In is not available in Expo Go" | Expected. Install the APK built with EAS. |
| "This sign-in was made for a different app" | `CLIENT_ID` in `Code.gs` isn't the same Web client ID the app uses. Fix it and deploy a new version of the script. |
| "Please sign in with your @… account" | `ALLOWED_DOMAIN` (script) or `EXPO_PUBLIC_ALLOWED_EMAIL_DOMAIN` (app) is set and they used an account from another domain. |
