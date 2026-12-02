# Institutional Analytics & Executive Dashboard — v2 (Google Sheets backend)

B.Tech CSE major project, School of Computer Science and Engineering, IILM University, Greater Noida.
Team: Aman Kumar, Devesh Dwivedi, Uday Vishwakarma, Shubhraj. Guide: Dr. Pankaj Kapoor.

The original dashboard ran entirely in the browser on generated sample data. v2 keeps the same frontend (layout, colours, charts, roles) and adds a real backend:

- **Google Sheets** is the database (one spreadsheet, 11 tabs).
- **Google Apps Script** is the API (Web App, JSON over HTTPS).
- Sign-in, role checks and data scoping happen on the server.
- Every create, update, delete and CSV import is written to Sheets, validated, de-duplicated and logged. Dashboards recalculate from what the server returns.

## Folder layout

```
institutional-dashboard/
├── frontend/                 static site (host on GitHub Pages / Netlify, or open index.html)
│   ├── index.html            home page: animated study-hall hero, what each role sees, for students
│   ├── app.html              the dashboard (sign-in and all role views)
│   ├── css/style.css         original styles + loading / toast / form states
│   ├── css/refresh.css       visual refresh of the dashboard (depth, nav indicator, skeletons, welcome)
│   ├── css/scenes.css        illustration colours (light/dark) and motion rules
│   ├── css/landing.css       home page layout
│   ├── js/illustrations.js   hand-built SVG character kit and the 8 scenes
│   ├── js/landing.js         home page: scenes, sun/moon theme toggle, mobile menu
│   ├── js/config.js          ← the only file to edit when deploying (API_URL)
│   ├── js/api.js             API service layer (timeouts, retries, error mapping)
│   ├── js/app.js             app shell, state, analytics (data now from the API)
│   ├── js/roles/*.js         admin / director / hod / student views
│   └── data/*.csv            sample data, also the CSV import templates
├── backend/                  paste into the Apps Script editor
│   ├── Code.gs               doGet / doPost entry points, helpers
│   ├── Config.gs             sheet layout, dataset schema, limits
│   ├── Database.gs           batched Sheets reads/writes
│   ├── Validation.gs         record + settings validation
│   ├── Auth.gs               login, sessions, password hashing, users
│   ├── Analytics.gs          role scoping, dashboard statistics
│   ├── API.gs                action router, CRUD, import
│   ├── Setup.gs              one-time database creation
│   └── appsscript.json
├── tests/
│   ├── gas-emulator.js       runs the real .gs files in Node against fake Google services
│   ├── dev-server.js         local stand-in for the Web App (+ fault injection)
│   ├── backend.test.js       31 backend integration tests
│   ├── e2e_test.py           85 browser checks against the emulator (Playwright + Chrome)
│   ├── live_test.py          12 browser checks against the real Google deployment
│   └── results/              JSON results, TAP output, screenshots
├── docs/
│   ├── 01-ARCHITECTURE-AUDIT.md
│   ├── 02-DATABASE-SCHEMA.md
│   ├── 03-DEPLOYMENT.md      ← start here to go live
│   ├── 04-API-REFERENCE.md
│   ├── 05-SECURITY.md
│   ├── 06-TEST-REPORT.md
│   ├── 07-LIVE-DEPLOYMENT.md
│   └── ORIGINAL-README.md
└── original/Institutional_dashboard.zip   untouched backup of the uploaded project
```

There is no `.env` file: the frontend is a static site with no build step, so its one setting lives in `frontend/js/config.js`, and the backend's private values (spreadsheet ID, student password hash) live in Apps Script **Script Properties**, set by `setup()`.

## Live now

Deployed on 2 Dec 2026 — see **docs/07-LIVE-DEPLOYMENT.md** for the spreadsheet, Web App URL and owner account. `frontend/js/config.js` already points at it: open `frontend/index.html` (home page) and choose **Sign in**, or open `frontend/app.html` directly.

## Go live (fresh deployment)

Follow **docs/03-DEPLOYMENT.md** (about 15 minutes): create a sheet → paste `backend/` into Extensions → Apps Script → run `setup` → Deploy as Web App (Execute as: Me, Access: Anyone) → put the URL in `frontend/js/config.js` → host `frontend/` → import data from Admin → Upload data.

## Run locally (no Google account needed)

```bash
node tests/dev-server.js        # API http://127.0.0.1:8787/exec, site http://127.0.0.1:8080
```
Sign in as `admin` / `admin123`, open **Upload data** and click **Load sample data into Google Sheets** (here: the emulator).

Tests: `node --test tests/backend.test.js` and, with the dev server running on a fresh database, `python3 tests/e2e_test.py`.

## Sign-in (seeded demo accounts — change before real use)

| Username | Password | Role |
| --- | --- | --- |
| admin | admin123 | Administrator: data health, upload, **manage records**, users, settings, upload log |
| director | director123 | Executive view, all departments (no student names) |
| hod.cse … hod.mba | hod123 | One department |
| any roll number, e.g. 2610030001 | student123 | Own records only |

## What changed from v1

| Area | v1 | v2 |
| --- | --- | --- |
| Data | Generated in the browser; uploads in localStorage | Google Sheets via Apps Script API |
| Login | Passwords in JavaScript | Server-side, salted hashes, 6-hour sessions, lockout after 5 failures |
| Privacy | Every browser received every student's data | Server sends each role only what it may see |
| Records | No create/edit/delete | Admin → Manage records: add, edit, delete, search, filter, sort, paginate |
| CSV upload | Replaced the dataset in this browser | Validated import into Sheets: add + update, add-only, or replace (confirmed) |
| Settings, upload log | This browser only | Shared Settings and UploadLog sheets |
| Audit | Upload log only | ActivityLog sheet: logins, every change with before-values, delete snapshots |
| Feedback | – | Loading overlay, toasts, empty states, retry, honest errors (no fake success) |
| Accounts | Fixed list in JavaScript | Also **Create account** on the sign-in page: the request waits in Settings until an admin approves (role can be changed) or rejects it |
| Getting data in | CSV upload (this browser only) | Also **Settings → Import from a Google Sheet**: paste a link, pick the tab, headings are matched to fields, same validation and duplicate rules |
| Bugs fixed | Director Faculty/Placements pages showed HOD versions; student results chart errors | Fixed and covered by tests |

| Look and feel | Plain panels | Home page with animated, theme-aware illustrations; refreshed dashboard (depth, sliding nav indicator, KPI count-up, loading skeletons, illustrated sign-in, student welcome with progress rings and earned badges). Reduced-motion settings switch all animation off |

Everything else — KPIs, charts, colour bands, roles, page layout — is unchanged. The end-to-end suite checks that eight key pages show **identical figures** to the original frontend for the same data.
