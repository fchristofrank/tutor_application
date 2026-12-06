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
                      ▲   (Tutorial.login / student / tutor)
 Tutor app ◄─reviews──┘                         ▲
                                                │ direct (pymongo)
                                  Admin scripts on a local PC (Fri)
                                  ├─ OCR via Ollama (local) or Gemini
                                  └─ create/reset logins
```

The backend and admin scripts use separate MongoDB collections:

| Collection | Contents |
|---|---|
| `login` | Login accounts only: `username`, `passwordHash` (bcrypt), `role` (tutor/student), `displayName`, `tokenVersion` |
| `student` | Reviews only: `studentUsername`, `studentUserId` (login account ID), `className` (grade, e.g. `8` or `12`), `text`, week, tutor, status and OCR/manual source |
| `tutor` | Tutor-uploaded photos: week, `tutorId`, retry-safe `clientId`, JPEG bytes and processing status |

On paper, tutors write the student's login username, class/grade and review. OCR matches the username (case-insensitive) to `login.username`, stores that account's ID in the review, and keeps the class/grade with the review. Unmatched usernames remain drafts for the tutor to assign in the tutor app. OCR output is not kept as a separate record; review source-image/index fields make retries idempotent. Existing single-collection data can be copied with `admin/migrate_collections.py`; that migration leaves the legacy collection unchanged.

A **week** is the Monday's date (`2026-11-30`).

API summary: `POST /api/auth/login`; tutor: `POST /api/tutor/images`, `GET /summary`, `GET /students`, `GET|POST /reviews`, `PUT|DELETE /reviews/:id`, `POST /weeks/:week/publish`; student: `GET /api/student/reviews?before=|after=`. Login is rate limited (10 per 15 min per IP). Resetting a password bumps `tokenVersion`, which logs old phones out.

## Setup order

1. **Toolchain** (only needed to build APKs locally): [SETUP_ENVIRONMENT.md](SETUP_ENVIRONMENT.md) steps 1-3. Or skip it and use GitHub Actions (step 8).
2. **MongoDB Atlas** user + network access, then configure the backend `.env` with the three collection names from `backend/.env.example`, install dependencies and deploy over HTTPS (step 9).
3. **Admin**: set up the Python environment and configure `admin/.env` from `.env.example` with the same database and collection names; pick an OCR model ([admin/OCR_SETUP.md](admin/OCR_SETUP.md)).
4. **Migrate existing data**, if upgrading from the old `FranklinClasses` collection: run `python migrate_collections.py --dry-run`, review the counts, then `python migrate_collections.py --confirm`. The old collection is not modified.
5. **Create logins**: `python manage_users.py create --role tutor ...` and one per student. The student's login `--username` must be exactly the username tutors will write on the sheets; account matching uses that username, not the display name.
6. **Configure apps**: set `apiBaseUrl` in `tutor_app/src/config.js` and `student_app/src/config.js`.
7. **Build APKs**: `build-all.bat` (or `npm run apk` in each app, or GitHub Actions). Install them on phones.

## Demo data

To create just the three requested test logins and ensure the `login`, `student`, and `tutor`
collections exist:

```powershell
cd admin
.\.venv\Scripts\Activate.ps1
python create_demo_accounts.py --confirm
```

The script is safe to rerun and will not replace an unrelated account with the same username.
All three test accounts use `test123!`:

| Role | Username | Display name |
|---|---|---|
| Tutor | `demo_tutor` | Demo Tutor |
| Student | `karthik_8` | Karthik (Standard 8) |
| Student | `christo_12` | Christo (Standard 12) |

This password is for testing only; change it before using these accounts outside a private test database.

To create demo tutor and student accounts plus test reviews in the configured MongoDB database:

```powershell
cd admin
.\.venv\Scripts\Activate.ps1
python seed_mock_data.py --confirm
```

The script is safe to rerun: it refreshes only its marked demo records and refuses to replace an existing non-demo account with one of its demo usernames. All demo accounts use password `test123!`:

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
   python process_week.py               # saves draft reviews, then deletes each photo
   ```
   Flags: `--week 2026-11-30`, `--dry-run`, `--keep-images`. A photo is deleted only after all reviews are read back from the student collection; failures keep the photo, so just re-run safely.
3. The tutor opens button 2, picks the week, fixes usernames/classes/review text, chooses the student account where it was not auto-matched, adds missed reviews, deletes wrong ones, then taps **Send to students**. Publishing is blocked while any draft has no student account or class/grade.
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
| Backend `npm run check` | passed after collection split |
| `vite build` for tutor_app and student_app | passed |
| Admin Python compilation and CLI help | passed |
| OCR parser username/class cases | passed |
| `build-all.bat` | both debug APKs built successfully |

## Assumptions and things I could not verify

- **MongoDB workflows were not run against Atlas.** Index creation, login, upload, migration, publish and feed queries still need a live integration check after configuring the new collection names.
- **App UI was not run on a device against the API.** Camera, photo picker, permission prompts, pull-to-refresh and WebView CORS on a real phone remain unverified.
- **OCR accuracy unknown.** I did not run Qwen2.5-VL or Gemini on real handwriting. The model comparison in `OCR_SETUP.md` is my general assessment, not a measurement. Test 5-10 real sheets with `--dry-run`.
- Package versions are pinned at releases I verified exist on npm / pip (Capacitor 6.2.4, Vite 5.4.21, Express 4.21.2, Mongo driver 6.12.0, multer 2.0.2...). I did not run `npm audit`; newer majors exist for some.
- `cmdline-tools` download file name changes over time; the guide tells you to take the current link from Google's page.
- Capacitor 6 chosen over 7 because 7 needs JDK 21; these APKs were built with JDK 17.
- Tutor photos are stored as binary in the dedicated `tutor` collection until OCR succeeds; photos are deleted after review read-back, so storage use stays limited.
- One tutor account is assumed (reviews and photos are scoped per tutor, so several would not see each other's, but there is no shared view).
- Student review matching uses the username written on the sheet (case-insensitive); unmatched usernames are assigned by the tutor before publishing.
- Android back-button exit and app-resume behaviour use Capacitor defaults.
- `Project\Project` (an empty folder that already existed) was left alone.
#   t u t o r _ a p p l i c a t i o n  
 