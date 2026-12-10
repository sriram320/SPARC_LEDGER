# Build and install the Android APK

The APK is built on Expo's cloud build service (**EAS Build**), so you don't need Android Studio or Java on your PC. The free plan is enough. A build takes about 10–20 minutes.

Before you start, finish steps 1–4 of [GOOGLE_CLOUD_SETUP.md](GOOGLE_CLOUD_SETUP.md), so you have the **Web client ID**, and [SERVER_SETUP.md](SERVER_SETUP.md), so you have the **server URL** (`…/exec`).

---

## 1. One-time setup

```bash
# from the project folder
cd "D:\LEDGER APP SPARC"
npm install

# Expo account: create one free at https://expo.dev/signup
npm install --global eas-cli
eas login
eas whoami                     # should print your Expo username
```

(If you'd rather not install globally, use `npx eas-cli@latest <command>` wherever you see `eas <command>`.)

EAS uploads your project from Git, so commit first. You need this for GitHub anyway:

```bash
git init
git add .
git commit -m "SPARC Ledger"
```

Link the project to your Expo account:

```bash
eas build:configure            # choose "Android" (or "All"); keeps the existing eas.json
```

This registers the project on expo.dev and adds a `projectId`. If EAS says it **cannot write to the dynamic config (app.config.js)**, add the ID it prints to `app.json` by hand, then commit:

```json
{
  "expo": {
    "...": "...",
    "extra": { "eas": { "projectId": "PASTE-THE-ID-HERE" } }
  }
}
```

`app.config.js` builds on `app.json`, so the ID is picked up automatically.

## 2. Give the build your Google client ID and server URL

Cloud builds **don't read** `.env` or `.env.local` from your PC. The values have to be stored on EAS, in the same environment the build profile uses (`preview`):

```bash
eas env:set --name EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID --value 1234567890-xxxx.apps.googleusercontent.com --environment preview --visibility plaintext
eas env:set --name EXPO_PUBLIC_SPARC_API_URL --value https://script.google.com/macros/s/XXXX/exec --environment preview --visibility plaintext

# optional
eas env:set --name EXPO_PUBLIC_ALLOWED_EMAIL_DOMAIN --value yourcompany.com --environment preview --visibility plaintext
eas env:set --name EXPO_PUBLIC_ORG_NAME --value "Space Propulsion Aerospace and Research Pvt Ltd" --environment preview --visibility plaintext

eas env:list --environment preview   # check
```

`EXPO_PUBLIC_…` values are baked into the app when it's built. If you change one, build again.

## 3. Build the APK

```bash
eas build -p android --profile preview
# (same as: npm run build:apk)
```

- On the first build, EAS asks **"Generate a new Android Keystore?"** Answer **Yes**. EAS keeps this signing key safe for you, and every later build uses the same key.
- The terminal shows a link to the build page. When the build finishes, that page has a **download link and QR code** for the `.apk`.

The `preview` profile in [eas.json](../eas.json) has `"android": { "buildType": "apk" }`. Without it, EAS would produce an `.aab`, which is meant for the Play Store and can't be installed directly.

## 4. Register the APK's SHA-1 with Google (first build only)

Google Sign-In only works once the signing key from step 3 is registered:

```bash
eas credentials -p android
# → choose profile "preview" → Keystore → copy "SHA1 Fingerprint"
```

Then create the **Android** OAuth client with package `com.sparc.ledger` and that SHA-1. [GOOGLE_CLOUD_SETUP.md, step 5](GOOGLE_CLOUD_SETUP.md#5-android-oauth-client-sha-1-fingerprint) has the details. You don't need to rebuild afterwards: the APK you already built starts working once Google accepts the client, which can take a few minutes.

## 5. Install on the phone

1. On the phone, open the build page link or scan the QR code, then download the `.apk`.
2. Tap the downloaded file. If Android asks, allow **Install unknown apps** for your browser or Files app.
3. If Play Protect warns about an unknown developer, tap **More details → Install anyway**. The app is signed with your own key, not a Play Store key.
4. Open **SPARC Ledger** and tap **Sign in with Google**. Fill in your name, emoji or photo, and your accounts, then enter the organisation code and tap **Request access**. Uday taps **Create organisation** instead.
5. Allow notifications when asked if you want the optional end-of-day reminder. Uploading doesn't depend on it: entries upload by themselves whenever the phone is online.

To install over USB instead: `adb install path\to\sparc-ledger.apk`.

Share the same APK file with teammates, for example over WhatsApp or Drive. Every phone uses the same SHA-1, so no extra Google setup is needed.

## 6. Ship an update

1. Change the code and commit.
2. In `app.json`, increase `expo.android.versionCode` by 1 (e.g. `1` → `2`) and optionally `expo.version`. The build uses these values because `eas.json` sets `"appVersionSource": "local"`.
3. Run `eas build -p android --profile preview` again.
4. Install the new APK over the old one. Data on the phone is kept because the signing key is the same.

## 7. Production profile (optional)

`eas build -p android --profile production` also makes an APK, using the `production` EAS environment. Run the `eas env:set` commands with `--environment production` first. EAS creates a separate keystore if you ask it to, and each keystore needs its own Android OAuth client (SHA-1). For a single organisation, `preview` is enough.

---

## Alternative: build on your own PC (not recommended on Windows)

`eas build --local` only runs on macOS or Linux. On Windows, a local build needs JDK 17 and the Android SDK:

```bash
npx expo prebuild -p android      # generates the android/ folder (git-ignored; never edit by hand)
cd android
.\gradlew assembleRelease
.\gradlew signingReport           # prints the SHA-1 of the key this build uses
```

The APK ends up in `android\app\build\outputs\apk\release\`. Gradle on Windows often fails on paths with spaces (`D:\LEDGER APP SPARC`), so copy the project to a path without spaces first. This build is signed with a different key from the EAS build, so it needs its own Android OAuth client with the SHA-1 that `signingReport` prints. The EAS cloud build avoids all of this.

## Troubleshooting

| Problem | Fix |
|---|---|
| `eas build` complains about uncommitted changes or no Git | Commit first: `git add .` then `git commit -m "update"`. |
| Build log: "google-services.json is missing" | The Google Sign-In plugin lost its options. Keep it configured in `app.config.js` with `iosUrlScheme`, as it is now. |
| App says "This build has no EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID" | Step 2 wasn't done for the profile's environment. Run `eas env:set ... --environment preview`, then rebuild. |
| "Google rejected this build (DEVELOPER_ERROR)" | Step 4: the SHA-1 or package name isn't registered. Check with `npx @react-native-google-signin/config-doctor`. |
| App says "The server address is not set" | `EXPO_PUBLIC_SPARC_API_URL` wasn't set for the profile's environment (step 2). Set it and rebuild. |
| No EOD reminder | **Android Settings → Apps → SPARC Ledger → Notifications**: allow. Also disable battery optimisation for the app so the background sync can run. |
