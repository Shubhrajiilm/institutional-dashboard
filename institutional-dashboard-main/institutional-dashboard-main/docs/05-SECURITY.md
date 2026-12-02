# Security model and deployment access settings

## The deployment setting and what it means

| Setting | Value | Why | Implication |
| --- | --- | --- | --- |
| Execute as | **Me** (the deploying account) | The script reads/writes the spreadsheet with your permission, so users do not need Google accounts or access to the sheet | Anyone who can call the API acts through your account's access to *this* spreadsheet only (scope: spreadsheets). Protect the deploying account with 2-step verification |
| Who has access | **Anyone** | The browser calls the URL without a Google sign-in | The URL is reachable by anyone who has it. **Everything except `health` and `login` requires a valid session token**, checked on every request |

Alternatives: "Anyone with a Google account" or "Only users in your domain" add a Google sign-in wall but break calls from a static site on another domain (the response becomes a Google login page). Use them only if you serve the frontend from Apps Script `HtmlService` instead — not done here, to keep your existing frontend unchanged.

## What is protected, and how

| Risk | Control |
| --- | --- |
| Reading data without signing in | Token required for every data action; tokens are 256-bit random, held in CacheService, expire after 6 h idle |
| Password theft from the sheet | Salted, iterated SHA-256 hashes (100 rounds, versioned); plain passwords never stored or returned; `listUsers` omits hashes |
| Password guessing | 5 failed attempts lock that username for 10 minutes; failures are logged |
| A student seeing other students | Server sends a student only their own rows; class/department averages are sent as aggregates |
| HOD seeing other departments' students | Other departments' rows arrive without name or roll number; exam results only for own department |
| Director seeing names | Student names removed server-side (as the original README intended) |
| Non-admin writes | Every write action is admin-only, checked on the server |
| Public sign-up | A request creates no account: it waits in AccountRequests until an admin approves it in Settings (and can change the role). Visitors cannot ask for admin. The password is hashed before it is stored. Limits: 30 requests an hour across all visitors, 200 waiting at once, a hidden form field that bots fill in. Student requests are only approved if the roll number exists in Students |
| Import from a Sheet link | Admin-only. The Web App opens the link as the deploying account, so it can only read sheets that account can already open. Rows go through the same validation as CSV uploads; replacing needs the dataset name sent back |
| Accidental deletion | UI confirmation; API refuses delete without `confirm: true`; replace-import needs the dataset name typed back; full record snapshot kept in ActivityLog |
| Concurrent edits | LockService around every write; optimistic check (`expectedUpdatedAt`) rejects stale edits |
| Spreadsheet formula injection | Values starting with `= + - @` are written as text |
| Cross-site scripting | All user content is HTML-escaped before display (tested with an `<img onerror>` payload) |
| Leaking internals | Unexpected errors return a generic message; detail goes to the Apps Script execution log only |
| Secrets in frontend code | None. `config.js` holds only the public Web App URL; spreadsheet ID and student password hash live in Script Properties |

## Honest limits

- This is application-level authentication on Apps Script, not an identity provider. There is no MFA, no password reset by email, and CacheService sessions can be evicted early by Google (users simply sign in again).
- Iterated SHA-256 (100 rounds) is weaker than bcrypt/argon2, which Apps Script does not offer. Use strong, unique passwords.
- The session token lives in `sessionStorage`. A successful XSS would expose it; all output is escaped to prevent that.
- Whoever owns the spreadsheet can see all raw data, including hashes. Do not share the spreadsheet broadly.
- Demo passwords are seeded for evaluation. Change them before any real use (Admin → Users) and set `SHOW_DEMO_ACCOUNTS: false`.
- Apps Script quotas apply: 6 minutes per execution, and 30 simultaneous executions per user. Because the Web App executes as you, every visitor's request counts against *your* 30, and writes are serialised by the lock. Fine for a college or department dashboard; not for hundreds of people saving at the same moment.
