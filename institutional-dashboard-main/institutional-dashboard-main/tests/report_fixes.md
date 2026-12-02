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
