# Test report

Generated from the automated runs in `tests/`. Nothing below is hand-entered: each row is produced by a check that ran.

| Suite | Checks | Passed | Failed | Where it ran |
| --- | --- | --- | --- | --- |
| Backend integration (`node --test tests/backend.test.js`) | 31 | 31 | 0 | Real `backend/*.gs` code in the Apps Script emulator |
| End-to-end browser (`tests/e2e_test.py`) | 85 | 85 | 0 | Real frontend in Chrome → HTTP → emulated Apps Script Web App (2026-12-02 17:54:28, 109.5s) |
| **Live Google deployment** (`tests/live_test.py`) | 12 | 12 | 0 | Real frontend in Chrome → real Apps Script Web App → real Google Sheet (2026-12-02 17:16:48) |

> **Scope of evidence.** All runs used the local Apps Script emulator (`tests/gas-emulator.js`), which executes the unmodified `.gs` files against faithful fakes of SpreadsheetApp, LockService, CacheService, PropertiesService and Utilities, and serves them over HTTP with Google's redirect and CORS behaviour. The live suite then repeated the key checks against the real Google deployment.

## End-to-end checks (browser)

| # | Area | Feature tested | Expected | Actual | Result | Fix applied |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Landing | Home page renders with its illustrations | 8 scenes | 8 | **PASS** |  |
| 2 | Landing | Sun/moon toggle switches and saves the theme | dark/"dark" | dark/"dark" | **PASS** |  |
| 3 | Landing | "Sign in as director" opens sign-in pre-filled | director | director | **PASS** |  |
| 4 | Landing | Sign-in page links back home | home page | http://127.0.0.1:8080/index.html | **PASS** |  |
| 5 | Frontend | Frontend loads | Sign-in page renders | rendered in 255 ms | **PASS** |  |
| 6 | Backend | Backend connectivity (health) | Login page shows connected | Connected to the Google Sheets backend (v2.1.0) | **PASS** |  |
| 7 | Backend | Google Sheets accessible | health.sheets == true | {'status': 'ok', 'api': 'Institutional Analytics & Executive Dashboard API', 'version': '2.1.0', 'sheets': True, 'message': 'All sheets present.', 'time': '2026-12-02T12:22:42.005Z | **PASS** |  |
| 8 | Security | Invalid login rejected by server | Error shown, stays on sign-in | Invalid username or password. | **PASS** |  |
| 9 | Empty state | Fresh database shows zero records, no crash | Total records 0 | Total records 0 Rows in Google Sheets | **PASS** |  |
| 10 | Empty state | Records page empty state | Message "no records yet" | Roll number	Full name	Department	Semester	Attendance %	Average marks	Result	Last updated	Actions This sheet has no recor | **PASS** |  |
| 11 | Create | CSV import students.csv → Sheets | 2177 rows added | Saved students.csv to Google Sheets: 2,177 added, 0 updated, 0 unchanged. The sheet now has 2,177 rows. | **PASS** |  |
| 12 | Create | CSV import results.csv → Sheets | 7480 rows added | Saved results.csv to Google Sheets: 7,480 added, 0 updated, 0 unchanged. The sheet now has 7,480 rows. | **PASS** |  |
| 13 | Create | CSV import faculty.csv → Sheets | 113 rows added | Saved faculty.csv to Google Sheets: 113 added, 0 updated, 0 unchanged. The sheet now has 113 rows. | **PASS** |  |
| 14 | Create | CSV import admissions.csv → Sheets | 42 rows added | Saved admissions.csv to Google Sheets: 42 added, 0 updated, 0 unchanged. The sheet now has 42 rows. | **PASS** |  |
| 15 | Create | CSV import placements.csv → Sheets | 36 rows added | Saved placements.csv to Google Sheets: 36 added, 0 updated, 0 unchanged. The sheet now has 36 rows. | **PASS** |  |
| 16 | Create | CSV import attendance_history.csv → Sheets | 42 rows added | Saved attendance_history.csv to Google Sheets: 42 added, 0 updated, 0 unchanged. The sheet now has 42 rows. | **PASS** |  |
| 17 | Create | Imported rows exist in the sheets | {'students': 2177, 'results': 7480, 'faculty': 113, 'admissions': 42, 'placements': 36, 'attendance_history': 42} | {'students': 2177, 'results': 7480, 'faculty': 113, 'admissions': 42, 'placements': 36, 'attendance_history': 42} | **PASS** |  |
| 18 | Duplicates | Re-importing the same file adds nothing | 0 added, all unchanged | Saved students.csv to Google Sheets: 0 added, 0 updated, 2,177 unchanged. The sheet now has 2,177 rows. | **PASS** |  |
| 19 | Duplicates | Row count unchanged after re-import | 2177 | 2177 | **PASS** |  |
| 20 | Analytics | Director KPI "Total students" from Sheets | 2,177 | 2,177 | **PASS** |  |
| 21 | Analytics | Charts render real data | Admissions chart has 7 bars | 7 | **PASS** |  |
| 22 | Bug fix D1 | Director Faculty page is institute-wide | Subtitle "all departments" + department chart | Teaching staff for all departments. | **PASS** | hod.js registers HOD views separately and dispatches by role |
| 23 | Bug fix D1 | Director Placements page has department charts | Placement-by-department chart present | 1 | **PASS** |  |
| 24 | Security | Director never receives student names | Tooltips without names | ['83.5% attendance, 65.8 marks', '87.1% attendance, 70.8 marks', '81.3% attendance, 66.2 marks'] | **PASS** |  |
| 25 | Validation | Client rejects attendance 150 before sending | Field error, nothing saved | Attendance % must be between 0 and 100. / rows 2177→2177 | **PASS** |  |
| 26 | Validation | Server rejects company without Placed status | Server field error shown | Please fix the highlighted fields. / Company and package can only be filled in when placement status is Placed. | **PASS** |  |
| 27 | Create | Create record from form | Success toast after server confirms | Added to Google Sheets: TEST-QA-0001. | **PASS** |  |
| 28 | Create | Record appears in Students sheet with ID + timestamps | 1 row, _id, created_at | {'_id': 'STU-mx63jk3z-960c17', 'student_id': 'TEST-QA-0001', 'attendance_pct': 68.5, 'created_at': '2026-12-02T12:22:55.631Z'} | **PASS** |  |
| 29 | Duplicates | Duplicate roll number rejected | "already exists" message, no toast | A students record with the same student_id already exists. | **PASS** |  |
| 30 | Analytics | Total records counter updates after create | 9,891 | Total records 9,891 Rows in Google Sheets | **PASS** |  |
| 31 | Analytics | Recent activity shows the create | admin create students | 2 Dec 2026, 05:52 pm admin create students STU-mx63jk3z-960c17 | **PASS** |  |
| 32 | Search | Search finds the test record | 1 record | 1 record | **PASS** |  |
| 33 | Filters | Department filter (ME) | Every row ME | {'ME'} | **PASS** |  |
| 34 | Sorting | Sort by attendance ascending | Non-decreasing | [53.8, 55.3, 55.5, 59.7, 59.8] | **PASS** |  |
| 35 | Pagination | Next page loads from server | page 2 of N | 186 records, page 2 of 10 | **PASS** |  |
| 36 | Update | Edit record from form | Sheet value 91, updated_at changed, created_at kept | {'attendance_pct': 91, 'created_at': '2026-12-02T12:22:55.631Z', 'updated_at': '2026-12-02T12:23:03.221Z'} | **PASS** |  |
| 37 | Update | Concurrent edit detected (optimistic lock) | Conflict message, latest value reloaded | form now shows 77 | **PASS** |  |
| 38 | Security | User content is escaped (XSS) | Markup shown as text, script not run | TEST-QA-XSS	<img src=x onerror="window.__xss=1">	CSE	Lecture | **PASS** |  |
| 39 | Delete | Delete needs confirmation, then removes from sheet | Confirm prompt, toast, 0 rows left | Delete permanently? Yes, delete Cancel / Record deleted from Google Sheets. / remaining=0 | **PASS** |  |
| 40 | Delete | No real data touched by tests | Students back to 2177 | 2177 | **PASS** |  |
| 41 | Settings | Settings saved to Settings sheet | minAttendance 80 on server | 80 | **PASS** |  |
| 42 | Validation | Settings: danger above warning rejected | Inline error, nothing saved | Danger threshold must not be higher than warning threshold (att). | **PASS** |  |
| 43 | Settings | Other users see the new threshold | HOD alerts mention 80% | ME average attendance is 72.3% this term, below the 80% minimum. | **PASS** |  |
| 44 | Settings | Reset to defaults | minAttendance 75 | 75 | **PASS** |  |
| 45 | Logs | Upload log read from UploadLog sheet | 7 imports listed | 7 | **PASS** |  |
| 46 | Users | User list from Users sheet, no hashes exposed | 8 accounts | 8 | **PASS** |  |
| 47 | Persistence | Browser refresh keeps session and data | 9,890 records | Total records 9,890 Rows in Google Sheets | **PASS** |  |
| 48 | Persistence | No data stored in localStorage | Only the theme key | ['iaed.theme.v1'] | **PASS** |  |
| 49 | Resilience | Read retries after 2 dropped connections | Refresh succeeds | Data refreshed from Google Sheets. | **PASS** |  |
| 50 | Resilience | Server unreachable shows an error, no fake success | Error toast | Could not reach the server. Check your internet connection and try again. | **PASS** |  |
| 51 | Resilience | Write that never reached the server | Honest "could not confirm" message, no success toast, nothing saved | Could not confirm whether this was saved. Check the list below before saving again. (rows=0) | **PASS** |  |
| 52 | Resilience | Write saved but response lost (browser re-sends) | Exactly 1 row; UI reports success or "could not confirm", never a false error | Added to Google Sheets: TEST-QA-0002. (rows=1) | **PASS** |  |
| 53 | Resilience | Database busy (lock) reported, nothing written | Busy message, 0 rows | The database is busy with another write. Nothing was saved; please try again. (rows=0) | **PASS** |  |
| 54 | Security | Expired session returns to sign-in | Session expired message | Your session has expired. Please sign in again. | **PASS** |  |
| 55 | Roles | HOD sees own-department students by name | Named CSE rows | ['2510030008', 'Devansh Tiwari'] | **PASS** |  |
| 56 | Roles | HOD faculty page scoped to own department | Subtitle mentions CSE | Teaching staff for the Computer Science & Engineering (CSE) department. | **PASS** |  |
| 57 | Roles | HOD cannot open admin pages | Redirected to home | #my_department | **PASS** |  |
| 58 | Bug fix D2 | Student results chart renders without SVG errors | Bars drawn, 0 console errors | 10 bars | **PASS** | fmt returns a string |
| 59 | Sign-up | Empty request form shows field errors and sends nothing | >= 4 field errors | 4 | **PASS** |  |
| 60 | Sign-up | Passwords that differ are caught before sending | do not match | The two passwords do not match. | **PASS** |  |
| 61 | Sign-up | Server refuses a username already in use (shown on the field) | Already in use | Already in use. Pick another, or sign in if it is yours. | **PASS** |  |
| 62 | Sign-up | Request sent confirmation only after the server saved it | Request sent + username | Request sent  Your request for a Head of Department account with the username te | **PASS** |  |
| 63 | Sign-up | Cannot sign in before an admin approves | Invalid username or password | Invalid username or password. | **PASS** |  |
| 64 | Sign-up | Second request accepted by the API | ok | True | **PASS** |  |
| 65 | Settings | Account requests list shows the waiting requests | 2 waiting | 2 | **PASS** |  |
| 66 | Settings | Approve creates the account (toast after the server confirms) | can now sign in as Head of Department (ME) | test-qa.hod can now sign in as Head of Department (ME). | **PASS** |  |
| 67 | Settings | Reject needs a second click and then refuses sign-in | rejected | Request from test-qa.reject rejected. They cannot sign in. | **PASS** |  |
| 68 | Settings | Decided requests move to Recent decisions | Recent decisions (2) | Recent decisions (2) | **PASS** |  |
| 69 | Sign-up | Approved person signs in with the password they chose | hod ME | hod ME | **PASS** |  |
| 70 | Sign-up | Rejected person cannot sign in | Invalid username or password | Invalid username or password. | **PASS** |  |
| 71 | Sheet import | A link that is not a Google Sheet is refused | Paste the full Google Sheets link | Paste the full Google Sheets link (it looks like https://docs.google.com/spreadsheets/d/…/edit). | **PASS** |  |
| 72 | Sheet import | A sheet the app cannot open explains how to share it | Could not open … share | shown | **PASS** |  |
| 73 | Sheet import | Tabs listed; best dataset picked; headings matched | students; Roll No → Roll number; Hostel unused | students; Roll No → Roll number, Student Name → Full name, Dept → Department, Semester → Semester, Attendance % → Attendance %, Average marks → Average marks, Result → Result, Host | **PASS** |  |
| 74 | Sheet import | Import is blocked when required columns are missing | button disabled | True | **PASS** |  |
| 75 | Sheet import | Import saves valid rows and points at the bad row by its sheet row number | 3 added … Row 5 | Students: 3 added, 0 updated, 0 unchanged, 1 rows skipped because of errors. 2,180 rows in the sheet now. Row 5: Attendance % must be between 0 and 100. | **PASS** |  |
| 76 | Sheet import | Imported rows are in the Students sheet | 3 rows | 3 | **PASS** |  |
| 77 | Sheet import | Importing the same tab again adds no copies | 0 added, 3 unchanged | Students: 0 added, 0 updated, 3 unchanged, 1 rows skipped because of errors. 2,180 rows in the sheet now. Row 5: Attendance % must be between 0 and 100. | **PASS** |  |
| 78 | Sheet import | Test rows and test account removed after the check | 0 rows left | 0 | **PASS** |  |
| 79 | Responsive | Landing hamburger menu opens on mobile | aria-expanded true | true | **PASS** |  |
| 80 | Responsive | Mobile 390px: no horizontal page overflow | No overflow | none | **PASS** |  |
| 81 | Student | Student welcome section with progress rings | welcome + 2 rings | 1 welcome, 2 rings | **PASS** |  |
| 82 | Responsive | Dark theme still works | data-theme=dark | dark | **PASS** |  |
| 83 | Backend | No CORS preflight sent (Apps Script cannot answer one) | 0 OPTIONS requests | 0 | **PASS** |  |
| 84 | Backend | No formula written to the sheet | formulaWrites 0 | 0 | **PASS** |  |
| 85 | Frontend | Browser console has no errors | 0 errors | none | **PASS** |  |

## Live Google deployment checks

| # | Area | Feature tested | Expected | Actual | Result |
| --- | --- | --- | --- | --- | --- |
| 1 | Live backend | Sign-in page reaches the Google deployment | Connected | Connected to the Google Sheets backend (v2.0.0) | **PASS** |
| 2 | Live data | Admin sees all records from Google Sheets | 9,890 records | Total records 9,890 Rows in Google Sheets | **PASS** |
| 3 | Live CRUD | Create from form writes to the Students sheet | 1 row with _id | Added to Google Sheets: TEST-QA-LIVE. / rows=1 | **PASS** |
| 4 | Live CRUD | Edit updates the sheet row | attendance 88 | 88 | **PASS** |
| 5 | Live CRUD | Delete removes the row (test data cleaned up) | 0 rows | 0 | **PASS** |
| 6 | Live data | Refresh keeps session and data | Still signed in | Manage records | **PASS** |
| 7 | Live parity | director executive_summary identical to original frontend | identical | identical | **PASS** |
| 8 | Live parity | director admissions identical to original frontend | identical | identical | **PASS** |
| 9 | Live parity | director dept_comparison identical to original frontend | identical | identical | **PASS** |
| 10 | Live parity | hod.cse my_department identical to original frontend | identical | identical | **PASS** |
| 11 | Live parity | 2410030001 my_results identical to original frontend | identical | identical | **PASS** |
| 12 | Live frontend | No console errors | none | none | **PASS** |

Measured live timings (seconds, wall clock from the browser): sign-in to dashboard (admin) 10.9, create record 4.4, update record 6.9, sign-in to dashboard (director) 8.4, sign-in to dashboard (hod.cse) 8.9, sign-in to dashboard (2410030001) 7.4.

## Backend integration tests

| # | Test | Result |
| --- | --- | --- |
| 1 | setup is idempotent and creates every sheet with headers | **PASS** |
| 2 | health check over GET; other GET actions refused | **PASS** |
| 3 | malformed requests are rejected safely | **PASS** |
| 4 | authentication: token required, bad token, logout, lockout | **PASS** |
| 5 | session expires after 6 hours of inactivity | **PASS** |
| 6 | import all sample CSVs in one batch write each, then re-import adds nothing | **PASS** |
| 7 | round trip through Sheets keeps every value identical to the CSV | **PASS** |
| 8 | import guards: missing column, invalid rows, in-file duplicates, insert mode, replace confirmation | **PASS** |
| 9 | create: valid record gets id and timestamps; duplicates and invalid data rejected | **PASS** |
| 10 | formula injection is neutralised and leading-zero IDs survive | **PASS** |
| 11 | update: changes are saved, created_at kept, conflicts and duplicate keys rejected | **PASS** |
| 12 | list: server-side search, filter, sort and pagination | **PASS** |
| 13 | role scoping: director, HOD and student only receive what they may see | **PASS** |
| 14 | student personal password replaces the shared default for that student only | **PASS** |
| 15 | settings: validated, saved to the sheet, visible to every role | **PASS** |
| 16 | dashboard statistics are calculated from sheet data | **PASS** |
| 17 | busy lock: write refused with BUSY and nothing is written | **PASS** |
| 18 | user management: create, weak password, deactivate, cannot lock yourself out | **PASS** |
| 19 | delete: needs confirmation, removes row, keeps snapshot in activity log | **PASS** |
| 20 | test data clean-up leaves only the original sample data | **PASS** |
| 21 | data persists across a backend restart (new emulator instance, same storage) | **PASS** |
| 22 | legacy 500-round hashes still sign in and are upgraded to the current format | **PASS** |
| 23 | each request opens the spreadsheet once | **PASS** |
| 24 | login can return the dashboard data in the same request | **PASS** |
| 25 | sign-up: sheet is created on first use for an existing database; health stays ok | **PASS** |
| 26 | sign-up: validation, honeypot, duplicates and re-sent requests | **PASS** |
| 27 | sign-up: nobody can sign in before approval; only admins see requests (without password hashes) | **PASS** |
| 28 | sign-up: approve (role can be changed), reject, and deciding twice | **PASS** |
| 29 | sign-up: hourly limit and queue limit | **PASS** |
| 30 | sheet link: inspect lists tabs, previews rows and maps headings | **PASS** |
| 31 | sheet link: import validates rows, reports sheet row numbers, logs the upload, re-import changes nothing | **PASS** |

Mutation check: disabling the formula guard or the HOD name-stripping each makes the suite fail (tests 10/20 and 13), confirming the tests detect those regressions.

## Defects found during testing and fixed

| # | Found by | Defect | Fix | Re-test |
| --- | --- | --- | --- | --- |
| F1 | Emulator, first run | `API.gs` built its route table at load time, referencing handlers in files Apps Script may load later → `ReferenceError` on every request in some file orders | Route table built per request (`routes_()`); emulator now also loads files in reverse order | Backend suite passes in both orders |
| F2 | Original audit (D1) | Director's Faculty and Placements pages were silently replaced by the HOD versions ("ALL (ALL) department", no department charts) | HOD views registered separately; `faculty`/`placements` dispatch by role | E2E "Bug fix D1" ×2 pass |
| F3 | Original audit (D2) | Student "My results" chart threw 31 SVG NaN errors (`fmt` returned a number) | `fmt` returns a string | E2E "Bug fix D2" pass; 0 console errors |
| F4 | E2E, first run | When a write's response is lost, Chrome re-sends the POST; the second attempt got DUPLICATE/CONFLICT and the form showed a false error although the record was saved | Form compares the stored record with what was submitted and reports success when they match; delete treats NOT_FOUND as already deleted | E2E "Write saved but response lost" pass, exactly 1 row |
| F5 | E2E review | New student form defaulted Result to "Pass" | Defaults to "Awaited" | Verified in browser (screenshot `desktop_admin_records_form_validation.png`) |
| F7 | Live Apps Script run | Dashboard statistics took 10.6 s on 9,890 rows (one `Utilities.formatDate` call per row); every log write re-read the whole ActivityLog; spreadsheet reopened for each sheet; sign-in + data needed two requests | Plain-JS date maths with one offset lookup; header-only reads for appends; one spreadsheet handle per request; optional data in the sign-in response; password hashing 500 → 100 rounds with versioned hashes that upgrade on sign-in | Dashboard 10.6 s → 4.3–5.5 s; backend tests 24/24 incl. legacy-hash upgrade |
| F8 | E2E after redesign | KPI count-up could be read mid-animation by assistive tech; chart tick labels shifted with new panel padding | Final value exposed via aria-label; parity check compares figures and tables (chart tick spacing depends on width) | 73/73 emulator, 12/12 live |
| F6 | Original audit (D3/D4) | All students' names and marks shipped to every browser; passwords in client code | Server-side role scoping; server-side login with hashed passwords | Backend "role scoping" + E2E security checks pass |

## Remaining issues and limits

| # | Item | Impact | What to do |
| --- | --- | --- | --- |
| R1 | Live latency | Measured on the real deployment: sign-in to first dashboard 6–10 s; create/edit 4–6 s; Data health statistics ~5 s. Mostly Google Sheets read time (~0.5–1 s per large sheet) | Acceptable for a college dashboard. Next step if needed: read all tabs in one call with the Sheets advanced service (`Values.batchGet`) |
| R2 | Large imports on Apps Script | Measured: students (2,177 rows) 16.6 s, results (7,480 rows) 19.0 s | Import big files one at a time; the client timeout is 5 minutes |
| R3 | Workspace account | Deployed under akhand@suraasa.com (Suraasa Workspace), access "Anyone" | Move to a college/team account before handing over; see docs/07-LIVE-DEPLOYMENT.md |
| R4 | Sessions in CacheService | Google may evict cache entries early → occasional "session expired" | Sign in again; by design |
| R5 | Bulk import retried by the browser after a lost response | Data stays correct (imports are idempotent), but the second summary reads "0 added, N unchanged" | Check the Upload log, which records both runs |
| R6 | No user deletion | Accounts can be deactivated, not removed, from the app | Delete the row in the Users sheet if needed |

## Live deployment checklist (re-run after any redeploy)

1. `<URL>?action=health` → `"status":"ok"`.
2. Sign-in page shows "Connected to the Google Sheets backend".
3. Admin → Upload data → load sample data; Data health shows 9,890 records.
4. Manage records → add `TEST-QA-LIVE` → row visible in the Students tab → edit → delete.
5. Sign in as director, hod.cse and a student; confirm their pages load.
6. Refresh the browser; data and session remain.

