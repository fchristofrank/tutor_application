# Tutor Review

Tutors photograph weekly feedback sheets → an admin script turns the photos into text drafts → the tutor corrects and publishes → students read their reviews in an Instagram-style feed.

```
Project/
  backend/        Node + Express API (JWT, bcrypt, multer, MongoDB driver)
  tutor_app/      Capacitor Android app for the tutor (Vite + plain JS)
  student_app/    Capacitor Android app for students (Vite + plain JS)
  admin/          Python scripts (weekly OCR job, user management) + OCR_SETUP.md
  dist/           APKs land here after a build
  .github/workflows/build-apk.yml   zero-install APK build on GitHub
  SETUP_ENVIRONMENT.md              Windows toolchain, builds, deploy, troubleshooting
  build-tutor.bat / build-student.bat / build-all.bat
```

## Architecture

```
 Tutor app ──photos──►┐                         ┌──► Student app (feed)
                      ▼                         │
                  Backend API  ◄──────────────► MongoDB Atlas
                      ▲   (Tutorial.FranklinClasses, one collection)
 Tutor app ◄─reviews──┘                         ▲
                                                │ direct (pymongo)
                                  Admin scripts on a local PC (Fri)
                                  ├─ OCR via Ollama (local) or Gemini
                                  └─ create/reset logins
```

One collection, `kind` field:

| kind | Key fields |
|---|---|
| `user` | `username`, `passwordHash` (bcrypt), `role` (tutor/student), `displayName`, `tokenVersion` |
| `image` | `week`, `tutorId`, `clientId` (retry-safe), `data` (JPEG bytes), `status: pending` |
| `rawtext` | `imageId`, `week`, `provider`, `text` (raw model output) |
| `review` | `week`, `studentName`, `className`, `text`, `studentUserId`, `status` draft/published, `rawtextId`, `source` ocr/manual |

A **week** is the Monday's date (`2026-11-30`).

API summary: `POST /api/auth/login`; tutor: `POST /api/tutor/images`, `GET /summary`, `GET /students`, `GET|POST /reviews`, `PUT|DELETE /reviews/:id`, `POST /weeks/:week/publish`; student: `GET /api/student/reviews?before=|after=`. Login is rate limited (10 per 15 min per IP). Resetting a password bumps `tokenVersion`, which logs old phones out.

## Setup order

1. **Toolchain** (only needed to build APKs locally): [SETUP_ENVIRONMENT.md](SETUP_ENVIRONMENT.md) steps 1-3. Or skip it and use GitHub Actions (step 8).
2. **MongoDB Atlas** user + network access, then **backend**: `backend/.env` from `.env.example`, `npm install`, `npm start`; deploy over HTTPS (step 9).
3. **Admin**: `cd admin; python -m venv .venv; .\.venv\Scripts\Activate.ps1; pip install -r requirements.txt`; `.env` from `.env.example`; pick an OCR model ([admin/OCR_SETUP.md](admin/OCR_SETUP.md)).
4. **Create logins**: `python manage_users.py create --role tutor ...` and one per student. *Display name of a student account = the name as written on the sheets*, so drafts link to accounts automatically.
5. **Configure apps**: set `apiBaseUrl` in `tutor_app/src/config.js` and `student_app/src/config.js`.
6. **Build APKs**: `build-all.bat` (or `npm run apk` in each app, or GitHub Actions). Install them on phones.

## Demo data

To create demo tutor and student accounts plus test reviews in the configured MongoDB database:

```powershell
cd admin
.\.venv\Scripts\Activate.ps1
python seed_mock_data.py --confirm
```

The script is safe to rerun: it refreshes only its marked demo records and refuses to replace an existing non-demo account with one of its demo usernames. All demo accounts use password `DemoPass123!`:

| Role | Username |
|---|---|
| Tutor | `demo_tutor` |
| Student | `demo_ravi` |
| Student | `demo_asha` |
| Student | `demo_leo` |

It creates current-week tutor drafts (one intentionally unassigned, so assigning it is required before publishing) and published reviews in the previous three weeks for students to browse. These are sample/manual reviews, not OCR output.

## Weekly workflow

1. During the week the tutor sends photos (home screen button 1), choosing the week.
2. **Friday**, after the tutor calls, the admin runs:
   ```powershell
   cd admin; .\.venv\Scripts\Activate.ps1
   python process_week.py --dry-run     # optional preview, saves nothing
   python process_week.py               # saves raw text + draft reviews, then deletes each photo
   ```
   Flags: `--week 2026-11-30`, `--dry-run`, `--keep-images`. A photo is deleted only after its text is read back from the database; failures keep the photo, so just re-run.
3. The tutor opens button 2, picks the week, fixes names/classes/text, chooses the student account where it was not auto-matched, adds missed reviews, deletes wrong ones, then taps **Send to students**. Publishing is blocked (with a plain explanation) while any draft has no student account.
4. Students open their app and see the new review. Pull down to refresh; scroll down for earlier weeks.

## Configuration

Each app has **one** config file: `src/config.js` (API URL, app name, colours, text size, timeouts, image size/quality). `scripts/prepare-android.mjs` reads it to generate `capacitor.config.json` and to set the Android label, permissions and network policy, so **`appId` and `appName` live next to everything else**. (Changing `appId` later: delete `android/` and rebuild.) Backend and admin use `.env` files (`.env.example` templates provided; never commit `.env`).

## UX decisions for the tutor app (why)

- **Two numbered buttons** on the home screen ("1 Send photos", "2 Check and send reviews"), nothing else but Log out. Numbers give an order without needing to read or guess; fewer choices means fewer wrong turns.
- **22 px base text, 4+ rem-high buttons, 3 px borders**: readable without glasses and easy to hit with a shaky or inexperienced thumb. Everything scales from `baseFontPx`.
- **Plain words**: "Send photos", "Check", "Not sent yet" rather than "upload", "draft", "publish". Errors say what happened and what to do ("No internet. Check Wi-Fi or mobile data, then try again.").
- **Confirm before send, delete, log out**, with the consequence in the sentence and the safe answer ("No") always one big tap away. Delete is red.
- **Photos upload one at a time** with a progress bar per photo; on failure the app stops, says how many are sent and how many remain, and "Send" only sends the rest. Photos are shrunk (1600 px, JPEG 72%) to ~200-400 KB first, and each carries an ID so a retry can never create duplicates.
- **Week choice is three big buttons** (This week / Last week / the week before) instead of a date picker.
- **Back buttons are explicit** (and the Android back button works) so she is never stuck.
- **Stays logged in** (token in Capacitor Preferences) so she is not retyping a password each week; "Show password" helps with typos.

## Student feed

Instagram-inspired: gradient logo, avatar ring with initials, class and week as the post header, review text as the post body. Infinite scroll loads older weeks as you near the bottom; pull-to-refresh pulls anything newer. I interpreted "scroll up/down for previous weeks" as: scrolling *down* reaches earlier weeks, and *pulling down at the top* fetches newer ones.

## Checks I ran

| Check | Result |
|---|---|
| `node --check` on backend, apps' JS | passed |
| `npm install` backend; `bcrypt` loads and hashes on Node 24 | passed |
| `vite build` for tutor_app and student_app | passed |
| `npx cap add android` + `cap sync android` for both | passed (Android projects generated; plugins found: camera + preferences for tutor, preferences for student) |
| `prepare-android.mjs` result | app id, label, INTERNET/CAMERA permissions and release-signing hook verified by reading generated files |
| `python -m py_compile` on admin scripts; `pip install -r requirements.txt`; imports | passed |
| OCR JSON parser on sample model outputs (fenced JSON, chatty prefix) | passed |

## Assumptions and things I could not verify

- **No APK was built.** This machine has no JDK or Android SDK, and I did not install them. `dist/` is empty. The Gradle path (`npm run apk`, the `.bat` files, the GitHub Actions workflow) is written to Capacitor 6's documented requirements (JDK 17, Gradle 8.2.1, android-34) but has **never been run**. Expect to possibly fix a small thing on the first build; the troubleshooting table covers the likely ones.
- **Backend never ran against MongoDB.** Only syntax and dependency loading were checked. No Atlas credentials were available. Index creation, login, upload, publish and feed queries are untested end to end; I read them carefully but a first-run bug is plausible.
- **App UI never ran on a device or against the API.** It compiles and bundles; behaviour of the camera, photo picker, permission prompts, pull-to-refresh and WebView CORS on a real phone is unverified.
- **OCR accuracy unknown.** I did not run Qwen2.5-VL or Gemini on real handwriting. The model comparison in `OCR_SETUP.md` is my general assessment, not a measurement. Test 5-10 real sheets with `--dry-run`.
- Package versions are pinned at releases I verified exist on npm / pip (Capacitor 6.2.4, Vite 5.4.21, Express 4.21.2, Mongo driver 6.12.0, multer 2.0.2...). I did not run `npm audit`; newer majors exist for some.
- `cmdline-tools` download file name changes over time; the guide tells you to take the current link from Google's page.
- Capacitor 6 chosen over 7 only because 7 needs JDK 21 and you asked for JDK 17.
- Single-collection design stores photos as binary in MongoDB: Atlas free tier is 512 MB, so ~1000+ shrunk photos; photos are deleted after OCR, so this is fine for weekly use.
- One tutor account is assumed (reviews and photos are scoped per tutor, so several would not see each other's, but there is no shared view).
- Student names are matched to accounts only by exact (case/space-insensitive) name; everything else the tutor assigns by hand.
- Android back-button exit and app-resume behaviour use Capacitor defaults.
- `Project\Project` (an empty folder that already existed) was left alone.
#   t u t o r _ a p p l i c a t i o n  
 