# Phase 1 — Project architecture audit

Source: `Institutional_dashboard.zip` (17 files, 752 KB). Original kept untouched in `original/Institutional_dashboard.zip`.

## 1. Stack

| Item | Finding |
| --- | --- |
| Framework | None. Vanilla ES5 JavaScript, IIFE modules on `window`, no build step, no npm |
| Entry | `index.html` loads 8 scripts in order: `sample-data.js → csv.js → charts.js → app.js → roles/admin.js → director.js → hod.js → student.js` |
| Rendering | String-built HTML into `#view`; hash routing (`#executive_summary`, …); full re-render on every state change |
| Charts | Hand-written SVG (`charts.js`: hbar, vbar, line, scatter, sparkline). No chart library |
| Styling | One CSS file, CSS variables, light/dark themes, responsive (sidebar folds into top strip under 900 px) |
| Backend / API | None |
| Persistence | `localStorage` (uploads, settings, upload log, theme) and `sessionStorage` (session) |

## 2. Data model (six datasets, defined in `App.SPEC`)

| Dataset | Rows (sample) | Required columns | Natural key (used for duplicate prevention) |
| --- | --- | --- | --- |
| students | 2,177 | student_id, department, semester, attendance_pct | student_id |
| results | 7,480 | student_id, department, subject, marks | student_id + semester + subject_code (or subject) |
| faculty | 113 | faculty_id, department, designation | faculty_id |
| admissions | 42 | year, department, admitted | year + department |
| placements | 36 | batch, department, eligible, placed | batch + department |
| attendance_history | 42 | term, department, attendance_pct | term + department |

Department names and display order are hard-coded in `sample-data.js` (`DEPT_NAMES`, `DEPT_ORDER`).

## 3. Roles and pages

| Role | Login (hard-coded in browser) | Pages |
| --- | --- | --- |
| Admin | admin / admin123 | Data health, Upload data, Users, Settings, Upload log |
| Director | director / director123 | Executive summary, Department comparison, Academics, Admissions, Placements, Faculty, Summary report |
| HOD | hod.<dept> / hod123 | My department, Students at risk, Subjects, Faculty, Placements |
| Student | roll number / student123 | My profile, My attendance, My results, Placement |

## 4. Forms and inputs

| Form | Today | Needs backend |
| --- | --- | --- |
| Login | Checked in browser against hard-coded passwords | Yes — server-side check, hashed passwords, session token |
| CSV upload (per dataset + drag-drop) | Replaces whole dataset in memory + localStorage | Yes — import into Sheets with upsert/dedupe |
| Restore sample data | Regenerates seeded data | Replace with "reset" guarded by confirmation (admin) |
| Settings (thresholds) | localStorage | Yes — Settings sheet, shared by all users |
| Upload log | localStorage, last 50 | Yes — UploadLog sheet |
| Search / filter / sort / pagination | Client-side over in-memory arrays | Kept client-side on server data; server SEARCH action added |
| Record create / edit / delete | **Does not exist** | Added as one Admin page ("Manage records") using existing styles |

## 5. Analytics (all computed client-side in `app.js`)

`metrics(dept)` → students, faculty, ratio, attendance avg, shortage count, pass %, backlog count, avg marks, female %, latest placement batch %, avg package, latest admissions and YoY change. `subjectStats(dept)` → per-subject pass % and average. `attentionItems(dept)` → alert list. None of these are hard-coded numbers; they are derived from whatever rows are loaded, so they become "real" as soon as rows come from Sheets.

## 6. Dummy / hard-coded data

- All six datasets generated from a fixed seed at startup (`SampleData.generate()`).
- Demo credentials hard-coded in `findUser()` and shown on login page and Users page.
- "Passing batch: 2026" hard-coded on the student Placement page.
- Department names hard-coded in `sample-data.js`.

## 7. Defects found in the original

| # | Defect | Evidence |
| --- | --- | --- |
| D1 | Director's Faculty and Placements pages are overwritten by the HOD versions because `hod.js` reassigns `App.VIEWS.faculty` / `App.VIEWS.placements` after `app.js`. Director loses department comparison charts and sees "Teaching staff for the ALL (ALL) department." | Baseline screenshot `director_faculty.png` |
| D2 | Student "My results" chart throws 31 SVG NaN errors: `fmt` returns a number and `charts.js` calls `.length` on it | Browser console on `#my_results` |
| D3 | Every student's and every department's personal data (names, marks) is shipped to every browser, including students | `DATA` is global; README says names are hidden from Director but only by convention |
| D4 | Passwords visible in client source | `findUser()` |

## 8. Features that need persistent backend storage

1. All six datasets (read for every role; write for admin).
2. Department master (names, order).
3. Settings (thresholds).
4. Upload/import log.
5. User accounts and sessions.
6. Activity log (every create/update/delete/import/login) — new, required for audit.

## 9. Integration plan (no redesign)

- Keep every existing view, chart, style and layout. Data still lands in `App.DATA`; views do not change their maths.
- Replace `loadSample()` at startup with one `bootstrap` API call that returns role-scoped data.
- Server enforces scope: Student gets only own rows plus aggregate benchmarks; HOD gets own department in full and anonymised rows elsewhere; Director gets all rows with student names removed; Admin gets everything.
- Add one Admin page, "Manage records", for create / edit / delete / search on any dataset.
- Add loading, error-with-retry, and toast states using existing CSS tokens.
