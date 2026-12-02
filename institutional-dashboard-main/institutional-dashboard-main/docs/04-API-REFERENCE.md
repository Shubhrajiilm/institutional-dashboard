# API reference

Base URL: the Web App URL ending in `/exec`.

## Transport

```
GET  <URL>?action=health                         public health check
POST <URL>   Content-Type: text/plain;charset=utf-8
     body: {"action": "<name>", "token": "<session token>", "payload": {...}}
```

`text/plain` avoids a CORS preflight, which Apps Script cannot answer. Tokens are sent in the body, never in the URL. Apps Script cannot set HTTP status codes, so always check `ok`:

```json
{ "ok": true,  "data": { ... }, "meta": { "requestId": "a1b2c3d4", "ms": 412, "version": "2.0.0" } }
{ "ok": false, "error": { "code": "VALIDATION", "message": "Please fix the highlighted fields.", "details": [{ "field": "attendance_pct", "message": "Attendance % must be between 0 and 100." }] }, "meta": { ... } }
```

The browser client is `frontend/js/api.js` (`API.request(action, payload)`).

## Actions

| Action | Roles | Payload | Returns |
| --- | --- | --- | --- |
| health | public | – | status, version, sheets present |
| login | public | username, password | token, user, expiresIn (s) |
| logout | any | – | – |
| me | any | – | user |
| bootstrap | any | – | user, settings, departments, schema, data (role-scoped), benchmarks (student), meta + spreadsheet (admin) |
| dataset | any | dataset | one role-scoped dataset |
| list | admin, director, hod | dataset, q, filters {field: value}, sort, dir (asc/desc), page, pageSize (≤500) | rows, total, page, pages |
| get | admin | dataset, id | record |
| search | admin, director, hod | q (≥2 chars), datasets[], limit | per-dataset hits |
| create | admin | dataset, record | saved record with _id, timestamps |
| update | admin | dataset, id, record (partial ok), expectedUpdatedAt | saved record |
| delete | admin | dataset, id, confirm: true | deleted id |
| import | admin | dataset, rows[], mode (upsert/insert/replace), fileName, confirm (= dataset name for replace) | received, inserted, updated, unchanged, skipped, duplicates, rowErrors, total |
| dashboard | admin, director, hod | – | totals (records, added today/this month, updated today), per-dataset counts, students by department/result/placement, users + recent activity (admin) |
| getSettings | any | – | settings |
| saveSettings | admin | settings | saved settings |
| departments | any | – | departments |
| saveDepartment | admin | code, name, program | departments |
| uploadLog | admin | limit | import history |
| clearUploadLog | admin | confirm: true | count cleared |
| activity | admin | limit | activity log entries |
| listUsers | admin | – | accounts (no hashes) |
| saveUser | admin | username, display_name, role, department, password, active | account |
| changePassword | any | current, next | – |
| setStudentDefaultPassword | admin | password | – |
| signupOptions | public | – | roles a visitor may ask for, departments (code, name) |
| signup | public | role (student/hod/director), display_name, username (roll number for students), department (HOD), email, note, password | requested, id, username, role, status `pending` (re-sending the same request returns it with `alreadyPending`) |
| listAccountRequests | admin | – | pending (oldest first), recent (last 20 decisions); no hashes |
| decideAccountRequest | admin | id, decision (approve/reject), role, department, note | id, status, username, role, department |
| inspectSheet | admin | url (Google Sheets link) | title, tabs [{name, rows, header, sample (3 rows), suggested dataset, mappings per dataset: matched / ignored / missingRequired}] |
| importSheet | admin | url, tab, dataset, mode, confirm (= dataset name for replace) | same summary as `import`; row numbers in rowErrors are the source sheet's rows |

`dataset` is one of `students, results, faculty, admissions, placements, attendance_history`.

## Error codes

| Code | Meaning | Client behaviour |
| --- | --- | --- |
| BAD_REQUEST, UNKNOWN_ACTION, METHOD_NOT_ALLOWED, PAYLOAD_TOO_LARGE | Malformed request | Show message |
| AUTH_REQUIRED, SESSION_EXPIRED | No/expired token | Return to sign-in |
| INVALID_CREDENTIALS, LOCKED | Wrong password / 5 failures in 10 min | Show message |
| FORBIDDEN | Role not allowed | Show message |
| VALIDATION | Field errors in `details` | Highlight fields |
| MISSING_COLUMNS | CSV lacks required columns | Nothing changed |
| DUPLICATE | Same unique key exists (`details.existingId`) | Show message |
| CONFLICT | Record changed since it was opened (`details.current`) | Reload values |
| NOT_FOUND | Record gone | Reload list |
| CONFIRMATION_REQUIRED | Destructive call without confirm | – |
| RATE_LIMITED | Too many account requests this hour, or the approval queue is full | Show message |
| SHEET_NO_ACCESS | The deploying account cannot open the linked Google Sheet | Share the sheet with that account |
| BUSY | Script lock not acquired; nothing written | Retried once automatically |
| NOT_CONFIGURED | setup() not run | Run setup() |
| SERVER_ERROR | Unexpected; details only in the Apps Script log | Show generic message |

## Examples

```bash
URL='https://script.google.com/macros/s/XXX/exec'
curl -sL "$URL?action=health"
TOKEN=$(curl -sL -H 'Content-Type: text/plain' -d '{"action":"login","payload":{"username":"admin","password":"admin123"}}' "$URL" | jq -r .data.token)
curl -sL -H 'Content-Type: text/plain' -d "{\"action\":\"list\",\"token\":\"$TOKEN\",\"payload\":{\"dataset\":\"students\",\"filters\":{\"department\":\"ME\"},\"pageSize\":5}}" "$URL"
```
(`-L` follows Google's redirect.)
