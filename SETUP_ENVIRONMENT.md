# SETUP_ENVIRONMENT.md

Windows 10/11, nothing installed, **no Android Studio**. Commands are for **PowerShell** (not cmd).

> Build status: `build-all.bat` has now completed successfully in this workspace with JDK 17 and Android SDK 34. It generated `dist\tutor_app.apk` and `dist\student_app.apk`. GitHub Actions remains an alternative build path.

## Versions chosen (and why)

| Tool | Version | Why |
|---|---|---|
| Node.js | current LTS (20, 22 or 24 all work) | Capacitor 6 CLI needs Node 18+. |
| JDK | **17** (Temurin) | Capacitor 6 uses Gradle 8.2.1 + Android Gradle Plugin 8.2, which want JDK 17. (Capacitor 7 needs JDK 21, so I pinned Capacitor **6.2.4** to keep your JDK 17 requirement.) |
| Android platform | **android-34** (Android 14) | Capacitor 6 sets `compileSdk`/`targetSdk` to 34 (see `android/variables.gradle`). |
| Build-tools | **34.0.0** | Matches the platform. |
| Gradle | 8.2.1 | Downloaded automatically by the project's `gradlew`. |
| Python | 3.10+ | For the admin scripts. |

Phones: `minSdk` is 22 (Android 5.1), so almost any phone works.

---

## 1. Install Git, Node.js, JDK 17, Python

Easiest is `winget` (built into Windows 11 and recent Windows 10). Run PowerShell as normal user:

```powershell
winget install -e --id Git.Git
winget install -e --id OpenJS.NodeJS.LTS
winget install -e --id EclipseAdoptium.Temurin.17.JDK
winget install -e --id Python.Python.3.12
```

**Close PowerShell and open a new one** (so PATH refreshes), then verify:

```powershell
git --version
node --version
npm --version
java -version
python --version
```

Expected (numbers will differ slightly):

```
git version 2.4x.x.windows.1
v22.x.x            # or v20/v24
10.x.x
openjdk version "17.0.x" ...  Temurin-17...
Python 3.12.x
```

If `java -version` says 21 or something else, or "not recognized", see troubleshooting #1.

Set `JAVA_HOME` (PowerShell finds the Temurin folder for you):

```powershell
$jdk = (Get-ChildItem "C:\Program Files\Eclipse Adoptium" -Directory | Where-Object Name -like "jdk-17*" | Select-Object -First 1).FullName
setx JAVA_HOME $jdk
$jdk
```

Open a **new** PowerShell and check `echo $env:JAVA_HOME` prints that folder (no `\bin` at the end).

## 2. Android command-line tools only

1. Open <https://developer.android.com/studio#command-line-tools-only> and download **"Command line tools only" for Windows** (a zip named like `commandlinetools-win-XXXXXXX_latest.zip`; ~150 MB).
2. Extract so the final layout is exactly `C:\Android\cmdline-tools\latest\bin\sdkmanager.bat`:

```powershell
New-Item -ItemType Directory -Force C:\Android\cmdline-tools | Out-Null
Expand-Archive "$env:USERPROFILE\Downloads\commandlinetools-win-*_latest.zip" -DestinationPath C:\Android\cmdline-tools\tmp -Force
Move-Item C:\Android\cmdline-tools\tmp\cmdline-tools C:\Android\cmdline-tools\latest
Remove-Item C:\Android\cmdline-tools\tmp
```

3. Environment variables (permanent) and this session:

```powershell
setx ANDROID_HOME "C:\Android"
$new = "C:\Android\cmdline-tools\latest\bin;C:\Android\platform-tools"
setx PATH "$([Environment]::GetEnvironmentVariable('PATH','User'));$new"
$env:ANDROID_HOME = "C:\Android"; $env:PATH += ";$new"
```

4. Accept licences and install the packages:

```powershell
sdkmanager --version
1..30 | ForEach-Object { "y" } | sdkmanager --licenses
sdkmanager "platform-tools" "platforms;android-34" "build-tools;34.0.0"
sdkmanager --list_installed
```

Expected from the last command: a table listing `build-tools;34.0.0`, `platform-tools`, `platforms;android-34`. Verify adb:

```powershell
adb --version
```

Expected: `Android Debug Bridge version 1.0.41 ...`

## 3. Verify the whole toolchain in one go

```powershell
cd C:\Users\fchri\Desktop\Project
foreach ($c in 'git','node','npm','java','python','sdkmanager','adb') { "{0,-11} {1}" -f $c, ((Get-Command $c -ErrorAction SilentlyContinue).Source ?? 'MISSING') }
echo $env:JAVA_HOME $env:ANDROID_HOME
```

(`??` needs PowerShell 7. On Windows PowerShell 5.1 just run each `Get-Command <name>` yourself.) Nothing should say MISSING.

## 4. Create / prepare the Capacitor projects

The projects are already created in this repo: `npm install`, `npx cap init` equivalent (done by `scripts/prepare-android.mjs`, which writes `capacitor.config.json` from `src/config.js`), `npx cap add android` and `npx cap sync` have all been run, so the `android/` folders exist. If you ever need to redo it from scratch:

```powershell
cd C:\Users\fchri\Desktop\Project\tutor_app
npm install
Remove-Item -Recurse -Force android -ErrorAction SilentlyContinue
node scripts/prepare-android.mjs    # = "cap init": writes capacitor.config.json with appId com.franklin.tutor
npx vite build
npx cap add android
node scripts/prepare-android.mjs    # sets app label, CAMERA/INTERNET permissions, cleartext policy, signing hook
npx cap sync android
```

Do the same in `student_app` (appId `com.franklin.student`). Expected: `[success] android platform added!` and `Sync finished`.

**Before building, edit `src/config.js` in each app and set `apiBaseUrl`** to your deployed backend (step 9). The build refuses to run while it is still the placeholder.

## 5. Build a sideloadable debug APK

One command per app (does web build, prepare, sync, Gradle, and copies the APK to `Project\dist`):

```powershell
cd C:\Users\fchri\Desktop\Project\tutor_app
npm install
npm run apk
```

Or double-click `build-tutor.bat` / `build-student.bat` / `build-all.bat` in the project root (they run the same thing).

The first run downloads Gradle 8.2.1 and dependencies (a few hundred MB, 3-10 minutes). Expected final line:

```
DONE: C:\Users\fchri\Desktop\Project\dist\tutor_app.apk
```

Manual equivalent: `cd android; .\gradlew.bat assembleDebug`; the raw output is `android\app\build\outputs\apk\debug\app-debug.apk`.

**Put it on a phone**

- Easiest: email/WhatsApp/Drive the APK to the phone, or plug in USB and copy to the phone's Downloads folder.
- Open the file on the phone. Android asks to allow installs from that app (Chrome, Files, WhatsApp...): choose **Settings > allow from this source**, go back, tap **Install**. (Older Androids: Settings > Security > *Install unknown apps*.) Play Protect may warn "unknown developer"; choose **Install anyway**. That is normal for APKs outside the Play Store.
- Or by cable: `adb install -r dist\tutor_app.apk` (needs USB debugging, step 10).

## 6. Optional: signed release build

A release APK is smaller, not marked debuggable, and updates cleanly. Create a keystore **once** and back it up; losing it means users must uninstall to update.

```powershell
mkdir C:\Users\fchri\keys -Force | Out-Null
keytool -genkeypair -v -keystore C:\Users\fchri\keys\franklin.keystore -alias franklin -keyalg RSA -keysize 2048 -validity 10000
```

Then (keep these out of git):

```powershell
$env:KEYSTORE_PATH = "C:\Users\fchri\keys\franklin.keystore"
$env:KEYSTORE_PASSWORD = "the-store-password"
$env:KEY_ALIAS = "franklin"
$env:KEY_PASSWORD = "the-key-password"
cd C:\Users\fchri\Desktop\Project\tutor_app
npm run apk:release
```

Result: `dist\tutor_app_release.apk`. `scripts/prepare-android.mjs` already added a `signingConfigs` block to `android/app/build.gradle` that reads those four variables. Use the same keystore for both apps (or one each; both work).

## 7. One-command builds

| Where | Command |
|---|---|
| Inside an app folder | `npm run apk` (debug) / `npm run apk:release` |
| Project root, Windows | `build-tutor.bat`, `build-student.bat`, `build-all.bat` |

Each does: `vite build` → `prepare-android` → (`cap add android` if missing) → `cap sync` → `gradlew assembleDebug` → copy to `dist\`.

## 8. Zero-install path: GitHub Actions

The workflow is `.github/workflows/build-apk.yml`. It runs on GitHub's Ubuntu servers (JDK 17, Node 20, Android SDK 34) for both apps.

1. Edit `apiBaseUrl` in both `src/config.js` files (or, in GitHub, set a repository **variable** `API_BASE_URL`, Settings > Secrets and variables > Actions > Variables; the workflow substitutes it).
2. Create an **empty private** repo on github.com (no README), then:

```powershell
cd C:\Users\fchri\Desktop\Project
git init -b main
git add .
git status          # confirm no .env or *.keystore files are listed
git commit -m "Tutor review app"
git remote add origin https://github.com/<you>/<repo>.git
git push -u origin main
```

3. On GitHub: **Actions** tab > "Build APKs" (it also starts on every push to `main`; or press **Run workflow**).
4. When it is green, open the run, scroll to **Artifacts**, download `tutor_app-apk` and `student_app-apk` (zips containing the APK). Unzip and install as in step 5.

The debug APKs are signed with a throwaway debug key, which is fine for sideloading.

## 9. Backend: run, Atlas, deploy

**Local run**

```powershell
cd C:\Users\fchri\Desktop\Project\backend
copy .env.example .env      # then edit .env: MONGODB_URI password, JWT_SECRET
npm install
npm start
```

Expected: `API listening on :3000`. Check `http://localhost:3000/health` shows `{"ok":true}`. The generated JWT secret: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.

**MongoDB Atlas**

1. Database Access: create a user with read/write on database `Tutorial` (or Atlas admin for simplicity). Put the username/password in `MONGODB_URI` (URL-encode special characters like `@` → `%40`). Database and collection are created on first write.
2. Network Access > Add IP Address:
   - Your home/office computer (for the admin scripts): "Add current IP address". Home IPs change; re-add when scripts stop connecting.
   - The host running the backend: most free hosts have no fixed IP, so you will need `0.0.0.0/0` (allow from anywhere). This is acceptable **only because** access still requires the long database password; use a strong one and a user limited to this database.

**Deploy (example: Render free web service)**

1. Push the repo to GitHub (step 8). New > Web Service > connect repo.
2. Root directory `backend`, build command `npm install`, start command `npm start`, Node 20+.
3. Environment: `MONGODB_URI`, `MONGODB_DB=Tutorial`, `MONGODB_LOGIN_COLLECTION=login`, `MONGODB_STUDENT_COLLECTION=student`, `MONGODB_TUTOR_COLLECTION=tutor`, `JWT_SECRET`, `CORS_ORIGINS` (default list works for the apps), `TRUST_PROXY=1`.
4. Render gives an `https://<name>.onrender.com` URL: that is your `apiBaseUrl`. HTTPS is provided. Railway, Fly.io, Koyeb etc. work the same way (any Node host).

**Free-tier cold starts:** free instances sleep after ~15 minutes idle; the first request can take 30-60 s. The apps' 20 s normal timeout will show "taking too long, try again", and the second tap works. For the tutor on a Friday call, either open the `/health` URL in a browser a minute before, set `timeoutMs` to `60000` in the tutor `config.js`, or use a paid/always-on tier.

**Existing database migration** (run once from the admin machine if moving from the old single collection):

```powershell
cd C:\Users\fchri\Desktop\Project\admin
.\.venv\Scripts\Activate.ps1
python migrate_collections.py --dry-run
python migrate_collections.py --confirm
```

In `admin/.env`, set the same three collection names as the backend plus `MONGODB_LEGACY_COLLECTION=FranklinClasses`. The migration copies users to `login`, reviews to `student`, and photos to `tutor`; it does not change or delete anything in `FranklinClasses`. Re-running it skips records already copied.

**First logins** (admin machine):

```powershell
cd C:\Users\fchri\Desktop\Project\admin
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env     # edit
python manage_users.py create --role tutor --username asha --name "Mrs Asha"
python manage_users.py create --role student --username ravi01 --name "Ravi Kumar"
```

The student login username must match the username tutors write on review sheets. The sheet's class/grade (for example `8` or `12`) is saved with each review and is separate from the login username.

## 10. Android specifics

- **INTERNET** and **CAMERA** permissions are written into `AndroidManifest.xml` by `scripts/prepare-android.mjs` (CAMERA only for the tutor app, `usesCamera` in config). The camera is `required=false`, so tablets without one can still install it.
- **Camera permission:** Android asks the first time the tutor taps "Take a photo". If she says No, the app shows a plain message explaining how to allow it in Settings. "Choose from phone" uses the system photo picker and needs no permission on Android 13+.
- **HTTPS vs http:** the WebView page is served from `https://localhost`, so calling an `http://` API is blocked as mixed content and by Android's cleartext policy. Production: use HTTPS. For testing against your PC on Wi-Fi only, set in `config.js`: `apiBaseUrl: 'http://192.168.x.x:3000'`, `androidScheme: 'http'`, `allowCleartext: true`, and make sure Windows Firewall allows port 3000. Revert before giving the APK to anyone. CORS: the backend allows both `https://localhost` and `http://localhost`.
- **WebView behaviour:** it is a Chrome engine updated through the Play Store ("Android System WebView"); very old, never-updated phones can misbehave. Back button walks through the app's screens, then exits. Text size follows `baseFontPx`, not the phone's font setting.
- **Test in a browser first:** `cd tutor_app; npm run dev` and open the URL it prints (usually http://localhost:5173). In a browser, the camera buttons fall back to a normal file picker. The backend's default CORS list includes `http://localhost:5173`. Set `apiBaseUrl` to `http://localhost:3000` temporarily.
- **Real device over USB:** on the phone enable Developer options (tap *Build number* 7 times) > *USB debugging*. Plug in, accept the prompt, then:

```powershell
adb devices                       # phone listed as "device" (not "unauthorized")
adb install -r ..\dist\tutor_app.apk
adb logcat -s Capacitor Capacitor/Console   # app logs
```

  Chrome remote inspect: open `chrome://inspect/#devices` on the PC, the app's WebView appears under the phone; click **inspect** for the normal DevTools (Console, Network). Works for debug APKs.

## 11. Troubleshooting

| # | Symptom | Cause | Fix |
|---|---|---|---|
| 1 | `JAVA_HOME is not set` / `Unsupported class file major version` / `Android Gradle plugin requires Java 17` | JAVA_HOME missing or points at JDK 21/8 | Redo the JAVA_HOME step in 1; new PowerShell; `java -version` must show 17. |
| 2 | `You have not accepted the license agreements of the following SDK components` | Licences not accepted | `1..30 \| % { "y" } \| sdkmanager --licenses` |
| 3 | `SDK location not found. Define a valid SDK location with an ANDROID_HOME environment variable` | ANDROID_HOME unset in this shell | `setx ANDROID_HOME C:\Android`, open a new shell; or create `android\local.properties` containing `sdk.dir=C\:\\Android`. |
| 4 | `sdkmanager` not recognised / `Could not find or load main class` | Folder not `cmdline-tools\latest\bin`, or JDK missing | Re-extract per step 2 so `latest\bin\sdkmanager.bat` exists. |
| 5 | Gradle download hangs or `Could not GET https://services.gradle.org/...` / `Could not resolve com.android.tools.build` | Slow/blocked network, proxy, antivirus | Retry; try a phone hotspot; set proxy in `%USERPROFILE%\.gradle\gradle.properties` (`systemProp.https.proxyHost=...`); or use the GitHub Actions path. |
| 6 | `Failed to find Build Tools revision 34.0.0` / `Failed to find target with hash string 'android-34'` | Packages not installed | Re-run the `sdkmanager "platforms;android-34" "build-tools;34.0.0"` line. |
| 7 | `npm run apk` stops at "ANDROID_HOME is not set" or "apiBaseUrl is still the placeholder" | Guard rails in `build-apk.mjs` | Set the env var (step 2) / edit `src/config.js`. |
| 8 | Tapping "Take a photo" does nothing or says camera not allowed | Permission denied, or APK built without CAMERA permission | Phone Settings > Apps > app > Permissions > Camera: allow. Confirm `usesCamera: true` in tutor `config.js`, rebuild. |
| 9 | App shows "No internet" though Wi-Fi works; in Chrome inspect: `blocked by CORS policy` | Origin not in `CORS_ORIGINS`, or API URL wrong | Add the origin shown in the error to `CORS_ORIGINS` on the backend and redeploy; check `apiBaseUrl` has no trailing slash and opens `/health` in the phone's browser. |
| 10 | `net::ERR_CLEARTEXT_NOT_PERMITTED` or `Mixed Content ... requested an insecure XMLHttpRequest` | `apiBaseUrl` uses `http://` | Use HTTPS, or the test-only combination in step 10. |
| 11 | Login works in the browser but the backend logs `MongoServerSelectionError` / the API starts then dies | Atlas IP not allowed or wrong password | Atlas > Network Access: add the host's IP / `0.0.0.0/0`; re-check URL-encoded password. |
| 12 | "App not installed" on the phone | An older build signed with a different key is installed, or storage full | Uninstall the old app first (data is on the server, nothing is lost). |

(Twelve rows: the ten you asked for plus Atlas and install failures, which come up often.)
