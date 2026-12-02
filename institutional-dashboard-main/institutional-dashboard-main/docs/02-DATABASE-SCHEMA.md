# Google Sheets database structure

One spreadsheet, 11 tabs. `setup()` creates all of them; it never deletes data and is safe to re-run.
Header row is frozen. Text columns are formatted as plain text (`@`) so IDs such as `0123` and ISO timestamps are not converted by Sheets.

## Data tabs

Every data tab starts with `_id` and ends with `created_at`, `updated_at`, `updated_by`.

| Tab | Columns (between `_id` and the timestamps) | Unique key (duplicate prevention) | ID prefix |
| --- | --- | --- | --- |
| Students | student_id, name, department, program, year, semester, gender, admission_year, attendance_pct, avg_marks, result, placement_status, company, package_lpa | student_id | STU- |
| Results | student_id, department, semester, subject_code, subject, marks | student_id + semester + (subject_code, else subject) | RES- |
| Faculty | faculty_id, name, department, designation, qualification, experience_years | faculty_id | FAC- |
| Admissions | year, department, applications, admitted | year + department | ADM- |
| Placements | batch, department, eligible, placed, avg_package_lpa, highest_package_lpa | batch + department | PLC- |
| AttendanceHistory | term, department, attendance_pct | term + department | ATT- |

- `_id`: `PREFIX-<base36 time>-<random>`, e.g. `STU-mx6092h5-9402e7`. Never reused.
- `created_at` / `updated_at`: ISO 8601 UTC. `updated_by`: username of the last writer.
- Key matching is case-insensitive and trims spaces.

## Validation rules (enforced on the server, mirrored in the form)

| Field | Rule |
| --- | --- |
| student_id, faculty_id | 3–30 chars, letters/digits/`-_/`, must start with a letter or digit |
| department | Short code (`CSE`). Forms require an existing department; CSV imports register new codes automatically |
| attendance_pct, marks, avg_marks | 0–100 |
| semester | Whole number 1–12; year 1–6 |
| admission_year, year, batch | 1990–2100 |
| result | Pass, Backlog, Awaited (blank → Awaited; "fail", "ATKT" → Backlog) |
| placement_status | blank, Placed, Unplaced, Not eligible, Opted out |
| gender | blank, M, F, Other |
| term | `Odd 2025` / `Even 2026` |
| Cross-field | placed ≤ eligible; highest package ≥ average; admitted ≤ applications; company/package only when Placed |
| All text | Control characters stripped, length-capped; values starting with `= + - @` are stored as text, never as formulas |

## System tabs

| Tab | Columns | Purpose |
| --- | --- | --- |
| Departments | code, name, program, display_order, created_at, updated_at | Department names and display order used across the dashboard |
| Users | username, display_name, role, department, student_id, password_hash, salt, active, last_login, created_at, updated_at | Staff accounts (and students who set a personal password). Hashes only; plain passwords are never stored |
| Settings | key, value, updated_at, updated_by | `minAttendance`, `passMark`, `bands` (JSON) — shared by all users |
| UploadLog | _id, time, user, file, dataset, mode, received, inserted, updated, skipped, duplicates | One row per CSV import (keeps the latest 500) |
| AccountRequests | _id, requested_at, username, display_name, email, role, department, student_id, note, password_hash, salt, status, decided_at, decided_by, decision_note | Requests from **Create account** on the sign-in page. `status` is pending, approved or rejected. Created automatically the first time someone sends a request. Approving copies the hash into Users |
| ActivityLog | _id, timestamp, user, role, action, dataset, record_id, details | Every login, create, update (with before-values), delete (with full snapshot), import and settings change (keeps the latest 5,000) |

## Script Properties (not in the sheet)

| Key | Set by | Meaning |
| --- | --- | --- |
| SPREADSHEET_ID | setup() | Which spreadsheet the API uses |
| STUDENT_DEFAULT_PASSWORD_HASH / _SALT | setup(), Admin → Users | Shared student password (hash only) |

## Editing the sheet by hand

Allowed, but: keep the header row unchanged, leave `_id` filled (the API finds rows by it), and do not type formulas in data columns. New rows typed by hand without an `_id` are read by dashboards but cannot be edited or deleted from the app until they have one; importing the same rows through Upload data assigns IDs.
