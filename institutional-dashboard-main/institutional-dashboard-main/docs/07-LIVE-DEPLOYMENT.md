# Live deployment record (2 Dec 2026)

| Item | Value |
| --- | --- |
| Google account (owner) | akhand@suraasa.com (Suraasa Google Workspace) |
| Spreadsheet | Institutional Dashboard DB — https://docs.google.com/spreadsheets/d/1QQWVSCXOUviwSE5MTkvqQjrAltNLkWtENLEV5B1MBBE/edit |
| Apps Script project | Institutional Dashboard API (bound to the spreadsheet: Extensions → Apps Script) |
| Web App URL (API_URL) | https://script.google.com/macros/s/AKfycbx4Oi5NeEZ8Y2FSrTDybmj7jOwfHG9ICNhMOp2_MQh9PNJVsMm_5McNsZT07x99jZjL/exec |
| Health check | Web App URL + `?action=health` |
| Deployment settings | Execute as: Me · Who has access: Anyone · Version 4 (2 Dec 2026, 17:57 — account requests and import from a Google Sheet link) |
| Data loaded | Sample data, 9,890 rows (students 2,177 · results 7,480 · faculty 113 · admissions 42 · placements 36 · attendance history 42) |
| Frontend | `frontend/js/config.js` already points at the URL above. Hosted on Vercel: https://institutional-dashboard-coral.vercel.app (repo `akha25/institutional-dashboard`; `vercel.json` serves `frontend/`, `.vercelignore` keeps the other folders off the site) |
| AccountRequests sheet | Created automatically by the first **Create account** request; no need to run setup() again |
| Import from a Sheet link | The linked sheet must be shared with akhand@suraasa.com (Viewer is enough) |

All 9 backend files in the Apps Script project were verified byte-for-byte (SHA-256) against `backend/` in this package after the version 4 update.

## Still to do before real use

1. Change all demo passwords (Admin → Users) and the shared student password; set `SHOW_DEMO_ACCOUNTS: false`.
2. Decide on the owning account. It currently lives in Suraasa's Workspace. To move it: make a copy of the spreadsheet in the target account (File → Make a copy copies the bound script), run `setup` there, deploy, and update `API_URL`.
3. The site is public on Vercel, and the sign-in page lists the demo accounts until step 1 is done.
