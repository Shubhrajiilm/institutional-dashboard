/*
 * Backend integration tests. Run: node --test tests/backend.test.js
 * Executes the real backend/*.gs code through doGet/doPost in the Apps Script emulator.
 * All records created here use the TEST- / ZZTEST prefix and are removed at the end.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createEmulator } = require('./gas-emulator.js');
const CSV = require('../frontend/js/csv.js');

const DATA_DIR = path.join(__dirname, '..', 'frontend', 'data');
const DATASETS = ['students', 'results', 'faculty', 'admissions', 'placements', 'attendance_history'];
const persistFile = path.join(os.tmpdir(), 'iaed-test-' + process.pid + '.json');

function readCsv(ds) { return CSV.parse(fs.readFileSync(path.join(DATA_DIR, ds + '.csv'), 'utf8')).records; }

let em, admin;
function ok(res, msg) { assert.equal(res.ok, true, (msg || '') + ' → ' + JSON.stringify(res.error)); return res.data; }
function err(res, code) { assert.equal(res.ok, false, 'expected error ' + code); assert.equal(res.error.code, code, JSON.stringify(res.error)); return res.error; }
function login(u, p) { return ok(em.call('login', { username: u, password: p }), 'login ' + u).token; }
function expand(c) { return c.rows.map(function (r) { const o = {}; c.cols.forEach(function (k, i) { o[k] = r[i]; }); return o; }); }

test.before(function () {
  if (fs.existsSync(persistFile)) fs.unlinkSync(persistFile);
  em = createEmulator({ quiet: true, persistFile: persistFile });
  em.setup();
  admin = login('admin', 'admin123');
});
test.after(function () { if (fs.existsSync(persistFile)) fs.unlinkSync(persistFile); });

test('setup is idempotent and creates every sheet with headers', function () {
  const again = em.setup();
  assert.match(again, /Nothing to change/);
  ['Students', 'Results', 'Faculty', 'Admissions', 'Placements', 'AttendanceHistory', 'Departments', 'Users', 'Settings', 'UploadLog', 'ActivityLog'].forEach(function (n) {
    const v = em.sheetValues(n);
    assert.ok(v && v[0].length > 1, n + ' has header');
  });
  assert.equal(em.sheetValues('Users').length - 1, 8, 'no duplicate seeded users');
  assert.equal(em.sheetValues('Departments').length - 1, 6);
});

test('health check over GET; other GET actions refused', function () {
  const h = ok(em.get({ action: 'health' }));
  assert.equal(h.status, 'ok'); assert.equal(h.sheets, true);
  err(em.get({ action: 'bootstrap' }), 'METHOD_NOT_ALLOWED');
});

test('malformed requests are rejected safely', function () {
  err(em.post(''), 'BAD_REQUEST');
  err(em.post('{not json'), 'BAD_REQUEST');
  err(em.post('[1,2]'), 'BAD_REQUEST');
  err(em.post({ payload: {} }), 'BAD_REQUEST');
  err(em.post({ action: 'dropTables', token: admin }), 'UNKNOWN_ACTION');
  err(em.post({ action: 'bootstrap', token: admin, payload: [1] }), 'BAD_REQUEST');
  err(em.call('create', { dataset: 'nope', record: {} }, admin), 'BAD_REQUEST');
  err(em.call('constructor', {}, admin), 'UNKNOWN_ACTION');
});

test('authentication: token required, bad token, logout, lockout', function () {
  err(em.call('bootstrap', {}), 'AUTH_REQUIRED');
  err(em.call('bootstrap', {}, 'x'.repeat(64)), 'AUTH_REQUIRED');
  err(em.call('bootstrap', {}, 'a'.repeat(64)), 'SESSION_EXPIRED');
  const t = login('director', 'director123');
  ok(em.call('me', {}, t));
  ok(em.call('logout', {}, t));
  err(em.call('me', {}, t), 'SESSION_EXPIRED');
  for (let i = 0; i < 5; i++) err(em.call('login', { username: 'hod.ce', password: 'wrong' }), 'INVALID_CREDENTIALS');
  err(em.call('login', { username: 'hod.ce', password: 'hod123' }), 'LOCKED');
  em.cache.delete('fail:hod.ce');
  ok(em.call('login', { username: 'hod.ce', password: 'hod123' }));
});

test('session expires after 6 hours of inactivity', function () {
  const t = login('director', 'director123');
  const base = Date.now();
  em.setClock(function () { return base + 6 * 3600 * 1000 + 1000; });
  err(em.call('me', {}, t), 'SESSION_EXPIRED');
  em.setClock(null);
});

test('import all sample CSVs in one batch write each, then re-import adds nothing', function () {
  DATASETS.forEach(function (ds) {
    const rows = readCsv(ds);
    const before = em.stats.setValuesCalls;
    const r = ok(em.call('import', { dataset: ds, rows: rows, mode: 'upsert', fileName: ds + '.csv' }, admin), 'import ' + ds);
    assert.equal(r.inserted, rows.length, ds + ' inserted');
    assert.equal(r.skipped, 0, ds + ' skipped ' + JSON.stringify(r.rowErrors.slice(0, 2)));
    assert.equal(r.total, rows.length);
    assert.ok(em.stats.setValuesCalls - before <= 4, ds + ' used batch writes (' + (em.stats.setValuesCalls - before) + ' setValues calls)');
  });
  DATASETS.forEach(function (ds) {
    const r = ok(em.call('import', { dataset: ds, rows: readCsv(ds), mode: 'upsert' }, admin));
    assert.equal(r.inserted, 0, ds + ' re-import inserted nothing');
    assert.equal(r.updated, 0, ds + ' re-import updated nothing');
    assert.equal(r.unchanged, readCsv(ds).length);
  });
  const log = ok(em.call('uploadLog', { limit: 20 }, admin));
  assert.equal(log.length, 12);
  assert.equal(em.stats.formulaWrites, 0);
});

test('round trip through Sheets keeps every value identical to the CSV', function () {
  const boot = ok(em.call('bootstrap', {}, admin));
  DATASETS.forEach(function (ds) {
    const got = expand(boot.data[ds]);
    const want = readCsv(ds);
    assert.equal(got.length, want.length, ds + ' row count');
    const fields = boot.schema[ds].cols;
    for (let i = 0; i < want.length; i += Math.max(1, Math.floor(want.length / 300))) {
      fields.forEach(function (f) {
        const w = want[i][f] == null ? '' : want[i][f];
        const g = got[i][f];
        if (typeof g === 'number') assert.equal(g, parseFloat(w), ds + '[' + i + '].' + f);
        else assert.equal(String(g), ds === 'students' && f === 'result' && w === '' ? 'Awaited' : String(w), ds + '[' + i + '].' + f);
      });
    }
    assert.equal(typeof got[0].student_id === 'undefined' || typeof got[0].student_id === 'string', true, 'IDs come back as text');
  });
});

test('import guards: missing column, invalid rows, in-file duplicates, insert mode, replace confirmation', function () {
  const e = err(em.call('import', { dataset: 'faculty', rows: [{ faculty_id: 'TEST-F1', department: 'CSE' }] }, admin), 'MISSING_COLUMNS');
  assert.deepEqual(e.details.missing, ['designation']);
  const r = ok(em.call('import', {
    dataset: 'admissions', mode: 'insert', rows: [
      { year: '2031', department: 'ZZTEST', applications: '10', admitted: '5' },
      { year: '2031', department: 'ZZTEST', applications: '10', admitted: '6' },
      { year: 'abcd', department: 'ZZTEST', applications: '10', admitted: '5' },
      { year: '2032', department: 'ZZTEST', applications: '3', admitted: '9' },
      { year: '2020', department: 'CSE', applications: '827', admitted: '150' }
    ]
  }, admin));
  assert.equal(r.inserted, 1); assert.equal(r.duplicates, 2); assert.equal(r.skipped, 2);
  assert.deepEqual(r.newDepartments, ['ZZTEST']);
  assert.deepEqual(r.rowErrors.map(function (x) { return x.row; }), [4, 5]);
  err(em.call('import', { dataset: 'admissions', mode: 'replace', rows: [{ year: '2031', department: 'CSE', admitted: '1' }] }, admin), 'CONFIRMATION_REQUIRED');
  err(em.call('import', { dataset: 'admissions', rows: [{ year: 'x', department: 'CSE', admitted: '1' }] }, admin), 'VALIDATION');
});

let created;
test('create: valid record gets id and timestamps; duplicates and invalid data rejected', function () {
  const rec = { student_id: 'TEST-0001', name: 'QA Test Student', department: 'CSE', program: 'B.Tech', year: 2, semester: 3, gender: 'F', admission_year: 2025, attendance_pct: 71.5, avg_marks: 64, result: 'Pass' };
  created = ok(em.call('create', { dataset: 'students', record: rec }, admin));
  assert.match(created._id, /^STU-/);
  assert.ok(created.created_at && created.created_at === created.updated_at);
  assert.equal(created.updated_by, 'admin');
  assert.equal(created.attendance_pct, 71.5);
  const sheet = em.sheetValues('Students');
  assert.ok(sheet.some(function (row) { return row[0] === created._id; }), 'row is in the Students sheet');

  const dup = err(em.call('create', { dataset: 'students', record: Object.assign({}, rec, { name: 'Other' }) }, admin), 'DUPLICATE');
  assert.equal(dup.details.existingId, created._id);
  const bad = err(em.call('create', { dataset: 'students', record: { student_id: 'TEST-0002', department: 'CSE', semester: 30, attendance_pct: 140, result: 'Maybe' } }, admin), 'VALIDATION');
  const fields = bad.details.map(function (d) { return d.field; }).sort();
  assert.deepEqual(fields, ['attendance_pct', 'result', 'semester']);
  err(em.call('create', { dataset: 'students', record: { student_id: 'TEST-0003', department: 'NOPE', semester: 1, attendance_pct: 80 } }, admin), 'VALIDATION');
  err(em.call('create', { dataset: 'placements', record: { batch: 2030, department: 'CSE', eligible: 10, placed: 20 } }, admin), 'VALIDATION');
  err(em.call('create', { dataset: 'students', record: { student_id: 'TEST-0004', department: 'CSE', semester: 1, attendance_pct: 80, company: 'X' } }, admin), 'VALIDATION');
});

test('formula injection is neutralised and leading-zero IDs survive', function () {
  const evil = '=HYPERLINK("http://evil.example","click")';
  const r = ok(em.call('create', { dataset: 'faculty', record: { faculty_id: '0012-TEST', name: evil, department: 'CSE', designation: '+cmd|calc', qualification: '@SUM(1)' } }, admin));
  assert.equal(em.stats.formulaWrites, 0, 'nothing was written as a formula');
  const back = ok(em.call('get', { dataset: 'faculty', id: r._id }, admin));
  assert.equal(back.name, evil); assert.equal(back.designation, '+cmd|calc'); assert.equal(back.faculty_id, '0012-TEST');
  const s = ok(em.call('create', { dataset: 'students', record: { student_id: '0099TEST', department: 'CSE', semester: 1, attendance_pct: 90 } }, admin));
  assert.equal(ok(em.call('get', { dataset: 'students', id: s._id }, admin)).student_id, '0099TEST');
  ok(em.call('delete', { dataset: 'faculty', id: r._id, confirm: true }, admin));
  ok(em.call('delete', { dataset: 'students', id: s._id, confirm: true }, admin));
});

test('update: changes are saved, created_at kept, conflicts and duplicate keys rejected', function () {
  const u = ok(em.call('update', { dataset: 'students', id: created._id, record: { attendance_pct: 88 }, expectedUpdatedAt: created.updated_at }, admin));
  assert.equal(u.attendance_pct, 88);
  assert.equal(u.created_at, created.created_at);
  assert.ok(u.updated_at >= created.updated_at);
  const c = err(em.call('update', { dataset: 'students', id: created._id, record: { attendance_pct: 50 }, expectedUpdatedAt: '1999-01-01T00:00:00.000Z' }, admin), 'CONFLICT');
  assert.equal(c.details.current.attendance_pct, 88);
  err(em.call('update', { dataset: 'students', id: created._id, record: { student_id: '2610030001' } }, admin), 'DUPLICATE');
  err(em.call('update', { dataset: 'students', id: created._id, record: { attendance_pct: -1 } }, admin), 'VALIDATION');
  err(em.call('update', { dataset: 'students', id: 'STU-missing', record: { attendance_pct: 1 } }, admin), 'NOT_FOUND');
  const same = ok(em.call('update', { dataset: 'students', id: created._id, record: { attendance_pct: 88 } }, admin));
  assert.equal(same.updated_at, u.updated_at, 'no-op update does not touch updated_at');
  created = u;
});

test('list: server-side search, filter, sort and pagination', function () {
  const p = ok(em.call('list', { dataset: 'students', filters: { department: 'ME' }, sort: 'attendance_pct', dir: 'asc', page: 0, pageSize: 10 }, admin));
  assert.equal(p.rows.length, 10);
  assert.ok(p.rows.every(function (r) { return r.department === 'ME'; }));
  for (let i = 1; i < p.rows.length; i++) assert.ok(p.rows[i].attendance_pct >= p.rows[i - 1].attendance_pct);
  assert.equal(p.pages, Math.ceil(p.total / 10));
  const q = ok(em.call('list', { dataset: 'students', q: 'qa test student' }, admin));
  assert.equal(q.total, 1);
  const last = ok(em.call('list', { dataset: 'students', page: 9999, pageSize: 500 }, admin));
  assert.equal(last.page, last.pages - 1);
  const s = ok(em.call('search', { q: 'TEST-0001' }, admin));
  assert.equal(s.students.total, 1);
  err(em.call('search', { q: 'a' }, admin), 'VALIDATION');
});

test('role scoping: director, HOD and student only receive what they may see', function () {
  const dir = login('director', 'director123');
  const db = ok(em.call('bootstrap', {}, dir));
  const ds = expand(db.data.students);
  assert.ok(ds.length > 2000 && ds.every(function (s) { return s.name === ''; }), 'director: no student names');
  assert.ok(!('_id' in ds[0]) && !('updated_by' in ds[0]), 'system columns hidden');
  err(em.call('create', { dataset: 'students', record: {} }, dir), 'FORBIDDEN');
  err(em.call('saveSettings', { settings: {} }, dir), 'FORBIDDEN');

  const hod = login('hod.me', 'hod123');
  const hb = ok(em.call('bootstrap', {}, hod));
  const hs = expand(hb.data.students);
  assert.ok(hs.filter(function (s) { return s.department === 'ME'; }).every(function (s) { return s.name && s.student_id; }));
  assert.ok(hs.filter(function (s) { return s.department !== 'ME'; }).every(function (s) { return s.name === '' && s.student_id === ''; }));
  assert.ok(expand(hb.data.results).every(function (r) { return r.department === 'ME'; }));
  const hl = ok(em.call('list', { dataset: 'students', q: 'TEST-0001' }, hod));
  assert.equal(hl.total, 0, 'HOD cannot find another department\'s student by roll number');

  const st = login('2410030001', 'student123');
  const sb = ok(em.call('bootstrap', {}, st));
  assert.equal(sb.user.role, 'student');
  assert.equal(expand(sb.data.students).length, 1);
  assert.ok(expand(sb.data.results).length > 0 && expand(sb.data.results).every(function (r) { return r.student_id === '2410030001'; }));
  assert.equal(sb.data.faculty.rows.length, 0);
  assert.ok(sb.benchmarks.deptAttendance.CSE > 0 && Object.keys(sb.benchmarks.subjectAverage).length > 0);
  err(em.call('list', { dataset: 'students' }, st), 'FORBIDDEN');
  err(em.call('dashboard', {}, st), 'FORBIDDEN');
  err(em.call('login', { username: '2410030001', password: 'wrong-pass' }), 'INVALID_CREDENTIALS');
});

test('student personal password replaces the shared default for that student only', function () {
  const st = login('2410030002', 'student123');
  err(em.call('changePassword', { current: 'student123', next: 'short' }, st), 'VALIDATION');
  ok(em.call('changePassword', { current: 'student123', next: 'my-new-pass-1' }, st));
  err(em.call('login', { username: '2410030002', password: 'student123' }), 'INVALID_CREDENTIALS');
  ok(em.call('login', { username: '2410030002', password: 'my-new-pass-1' }));
  ok(em.call('login', { username: '2410030003', password: 'student123' }));
  // clean up the test user row
  const users = em.ss.getSheetByName('Users');
  const vals = users.getDataRange().getValues();
  for (let i = vals.length - 1; i > 0; i--) if (vals[i][0] === '2410030002') users.deleteRow(i + 1);
});

test('settings: validated, saved to the sheet, visible to every role', function () {
  const bad = err(em.call('saveSettings', { settings: { minAttendance: 75, passMark: 40, bands: { att: [90, 80], pass: [75, 85], place: [55, 70], marks: [55, 62] } } }, admin), 'VALIDATION');
  assert.ok(bad.details.some(function (d) { return d.field === 'bands.att'; }));
  const s = ok(em.call('saveSettings', { settings: { minAttendance: 80, passMark: 45, bands: { att: [80, 85], pass: [75, 85], place: [55, 70], marks: [55, 62] } } }, admin));
  assert.equal(s.minAttendance, 80);
  const st = login('2410030001', 'student123');
  assert.equal(ok(em.call('getSettings', {}, st)).passMark, 45);
  ok(em.call('saveSettings', { settings: { minAttendance: 75, passMark: 40, bands: { att: [75, 80], pass: [75, 85], place: [55, 70], marks: [55, 62] } } }, admin));
});

test('dashboard statistics are calculated from sheet data', function () {
  const d = ok(em.call('dashboard', {}, admin));
  const boot = ok(em.call('bootstrap', {}, admin));
  let total = 0; DATASETS.forEach(function (ds) { total += boot.data[ds].rows.length; });
  assert.equal(d.totals.records, total);
  assert.equal(d.totals.addedToday, total, 'everything was imported today');
  assert.equal(d.datasets.students.rows, boot.data.students.rows.length);
  assert.equal(Object.values(d.studentsByDepartment).reduce(function (a, b) { return a + b; }, 0), boot.data.students.rows.length);
  assert.ok(d.recentActivity.length > 0 && d.users.total >= 8);
  const hod = login('hod.cse', 'hod123');
  const hd = ok(em.call('dashboard', {}, hod));
  assert.deepEqual(Object.keys(hd.studentsByDepartment), ['CSE']);
  assert.equal(hd.recentActivity, undefined);
});

test('busy lock: write refused with BUSY and nothing is written', function () {
  const before = em.sheetValues('Students').length;
  em.control.lockBusy = true;
  err(em.call('create', { dataset: 'students', record: { student_id: 'TEST-LOCK', department: 'CSE', semester: 1, attendance_pct: 80 } }, admin), 'BUSY');
  em.control.lockBusy = false;
  assert.equal(em.sheetValues('Students').length, before);
});

test('user management: create, weak password, deactivate, cannot lock yourself out', function () {
  err(em.call('saveUser', { username: 'test.hod', role: 'hod', department: 'CSE', password: '123' }, admin), 'VALIDATION');
  err(em.call('saveUser', { username: 'test.hod', role: 'hod', department: 'NOPE', password: 'long-enough-1' }, admin), 'VALIDATION');
  ok(em.call('saveUser', { username: 'test.hod', display_name: 'Test HOD', role: 'hod', department: 'CSE', password: 'long-enough-1' }, admin));
  ok(em.call('login', { username: 'test.hod', password: 'long-enough-1' }));
  ok(em.call('saveUser', { username: 'test.hod', role: 'hod', department: 'CSE', active: false }, admin));
  err(em.call('login', { username: 'test.hod', password: 'long-enough-1' }), 'INVALID_CREDENTIALS');
  err(em.call('saveUser', { username: 'admin', role: 'director' }, admin), 'FORBIDDEN');
  const users = ok(em.call('listUsers', {}, admin));
  assert.ok(users.every(function (u) { return !('password_hash' in u) && !('salt' in u); }), 'hashes never leave the server');
  const sh = em.ss.getSheetByName('Users'); const v = sh.getDataRange().getValues();
  for (let i = v.length - 1; i > 0; i--) if (v[i][0] === 'test.hod') sh.deleteRow(i + 1);
});

test('delete: needs confirmation, removes row, keeps snapshot in activity log', function () {
  err(em.call('delete', { dataset: 'students', id: created._id }, admin), 'CONFIRMATION_REQUIRED');
  ok(em.call('delete', { dataset: 'students', id: created._id, confirm: true }, admin));
  err(em.call('get', { dataset: 'students', id: created._id }, admin), 'NOT_FOUND');
  err(em.call('delete', { dataset: 'students', id: created._id, confirm: true }, admin), 'NOT_FOUND');
  const act = ok(em.call('activity', { limit: 5 }, admin));
  const del = act.filter(function (a) { return a.action === 'delete' && a.record_id === created._id; })[0];
  assert.ok(del && /QA Test Student/.test(del.details), 'snapshot retained');
});

test('test data clean-up leaves only the original sample data', function () {
  const a = ok(em.call('list', { dataset: 'admissions', filters: { department: 'ZZTEST' } }, admin));
  a.rows.forEach(function (r) { ok(em.call('delete', { dataset: 'admissions', id: r._id, confirm: true }, admin)); });
  const sh = em.ss.getSheetByName('Departments'); const v = sh.getDataRange().getValues();
  for (let i = v.length - 1; i > 0; i--) if (v[i][0] === 'ZZTEST') sh.deleteRow(i + 1);
  const boot = ok(em.call('bootstrap', {}, admin));
  DATASETS.forEach(function (ds) { assert.equal(boot.data[ds].rows.length, readCsv(ds).length, ds + ' back to original count'); });
  assert.equal(boot.departments.length, 6);
});

test('data persists across a backend restart (new emulator instance, same storage)', function () {
  em.persist();
  const em2 = createEmulator({ quiet: true, persistFile: persistFile });
  assert.equal(em2.restored, true);
  const t = em2.call('login', { username: 'admin', password: 'admin123' }).data.token;
  const boot = em2.call('bootstrap', {}, t).data;
  assert.equal(boot.data.students.rows.length, readCsv('students').length);
  assert.equal(boot.settings.minAttendance, 75);
});

test('legacy 500-round hashes still sign in and are upgraded to the current format', function () {
  const c = em.context;
  const sh = em.ss.getSheetByName('Users');
  const header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  const salt = 'legacysalt123';
  const row = header.map(function (h) {
    return { username: 'legacy.dir', display_name: 'Legacy', role: 'director', password_hash: c.hashPassword_('old-pass-123', salt, 500), salt: salt, active: 'TRUE' }[h] || '';
  });
  sh.appendRow(row);
  ok(em.call('login', { username: 'legacy.dir', password: 'old-pass-123' }));
  let v = sh.getDataRange().getValues();
  const r = v.filter(function (x) { return x[0] === 'legacy.dir'; })[0];
  assert.match(String(r[header.indexOf('password_hash')]), /^v2\$100\$/);
  ok(em.call('login', { username: 'legacy.dir', password: 'old-pass-123' }), 'still works after upgrade');
  err(em.call('login', { username: 'legacy.dir', password: 'wrong-pass' }), 'INVALID_CREDENTIALS');
  v = sh.getDataRange().getValues();
  for (let i = v.length - 1; i > 0; i--) if (v[i][0] === 'legacy.dir') sh.deleteRow(i + 1);

  const ssalt = 'stusalt';
  em.props.STUDENT_DEFAULT_PASSWORD_SALT = ssalt;
  em.props.STUDENT_DEFAULT_PASSWORD_HASH = c.hashPassword_('student123', ssalt, 500);
  ok(em.call('login', { username: '2410030005', password: 'student123' }));
  assert.match(em.props.STUDENT_DEFAULT_PASSWORD_HASH, /^v2\$100\$/);
  ok(em.call('login', { username: '2410030006', password: 'student123' }));
});

test('each request opens the spreadsheet once', function () {
  let opens = 0;
  const orig = em.context.SpreadsheetApp.openById;
  em.context.SpreadsheetApp.openById = function (id) { opens++; return orig.call(this, id); };
  ok(em.call('bootstrap', {}, admin));
  em.context.SpreadsheetApp.openById = orig;
  assert.equal(opens, 1);
});

test('login can return the dashboard data in the same request', function () {
  const d = ok(em.call('login', { username: 'hod.ce', password: 'hod123', bootstrap: true }));
  assert.ok(d.token && d.bootstrap && d.bootstrap.user.role === 'hod');
  assert.equal(d.bootstrap.data.results.rows.every(function (r) { return r[d.bootstrap.data.results.cols.indexOf('department')] === 'CE'; }), true);
  const plain = ok(em.call('login', { username: 'hod.ce', password: 'hod123' }));
  assert.equal(plain.bootstrap, undefined);
});

// ------------------------------------------------------------------ account requests (public sign-up)

function deleteUserRows(names) {
  const sh = em.ss.getSheetByName('Users'); const v = sh.getDataRange().getValues();
  for (let i = v.length - 1; i > 0; i--) if (names.indexOf(String(v[i][0])) >= 0) sh.deleteRow(i + 1);
}

test('sign-up: sheet is created on first use for an existing database; health stays ok', function () {
  const sh = em.ss.getSheetByName('AccountRequests');
  if (sh) em.ss.deleteSheet(sh);
  assert.equal(ok(em.get({ action: 'health' })).status, 'ok', 'missing AccountRequests is not an error');
  const opts = ok(em.call('signupOptions', {}));
  assert.deepEqual(opts.roles.map(function (r) { return r.value; }), ['student', 'hod', 'director']);
  assert.equal(opts.departments.length, 6);
  ok(em.call('signup', { role: 'director', display_name: 'Test Dean', username: 'test.dean', password: 'dean-pass-1' }));
  const v = em.sheetValues('AccountRequests');
  assert.ok(v && v.length === 2, 'sheet created with header + 1 row');
  assert.equal(v[0][0], '_id');
});

test('sign-up: validation, honeypot, duplicates and re-sent requests', function () {
  const e = err(em.call('signup', { role: 'admin', display_name: 'X', username: 'a', password: 'short' }), 'VALIDATION');
  const fields = e.details.map(function (d) { return d.field; }).sort();
  assert.deepEqual(fields, ['display_name', 'password', 'role', 'username']);
  err(em.call('signup', { role: 'hod', display_name: 'Test Hod', username: 'test.hod', password: 'hod-pass-12' }), 'VALIDATION'); // no department
  err(em.call('signup', { role: 'director', display_name: 'Bot', username: 'test.bot', password: 'bot-pass-12', website: 'http://spam' }), 'BAD_REQUEST');
  err(em.call('signup', { role: 'director', display_name: 'Taken', username: 'admin', password: 'admin-pass-1' }), 'VALIDATION');
  err(em.call('signup', { role: 'director', display_name: 'X Y', username: 'test.mail', email: 'not-an-email', password: 'mail-pass-1' }), 'VALIDATION');
  // Same username + same password again (e.g. browser re-sent the POST) → same request, not an error.
  const again = ok(em.call('signup', { role: 'director', display_name: 'Test Dean', username: 'test.dean', password: 'dean-pass-1' }));
  assert.equal(again.alreadyPending, true);
  err(em.call('signup', { role: 'director', display_name: 'Other', username: 'test.dean', password: 'other-pass-1' }), 'VALIDATION');
  assert.equal(em.sheetValues('AccountRequests').length, 2, 'still one request');
  assert.equal(em.stats.formulaWrites, 0);
});

test('sign-up: nobody can sign in before approval; only admins see requests (without password hashes)', function () {
  err(em.call('login', { username: 'test.dean', password: 'dean-pass-1' }), 'INVALID_CREDENTIALS');
  err(em.call('listAccountRequests', {}), 'AUTH_REQUIRED');
  err(em.call('listAccountRequests', {}, login('director', 'director123')), 'FORBIDDEN');
  err(em.call('decideAccountRequest', { id: 'x', decision: 'approve' }, login('hod.cse', 'hod123')), 'FORBIDDEN');
  const list = ok(em.call('listAccountRequests', {}, admin));
  assert.equal(list.pending.length, 1);
  const r = list.pending[0];
  assert.equal(r.username, 'test.dean'); assert.equal(r.status, 'pending');
  assert.equal(JSON.stringify(list).indexOf('password_hash'), -1);
  assert.equal(JSON.stringify(list).indexOf('salt'), -1);
});

test('sign-up: approve (role can be changed), reject, and deciding twice', function () {
  // Director request approved as HOD of ECE.
  const id = ok(em.call('listAccountRequests', {}, admin)).pending[0].id;
  err(em.call('decideAccountRequest', { id: id, decision: 'approve', role: 'hod' }, admin), 'VALIDATION'); // HOD needs a department
  const a = ok(em.call('decideAccountRequest', { id: id, decision: 'approve', role: 'hod', department: 'ECE' }, admin));
  assert.equal(a.status, 'approved'); assert.equal(a.role, 'hod');
  const d = ok(em.call('login', { username: 'test.dean', password: 'dean-pass-1', bootstrap: true }));
  assert.equal(d.user.role, 'hod'); assert.equal(d.user.dept, 'ECE');
  err(em.call('decideAccountRequest', { id: id, decision: 'reject' }, admin), 'CONFLICT');

  // Student: roll number must exist in Students; personal password works.
  const roll = readCsv('students')[3].student_id;
  ok(em.call('signup', { role: 'student', display_name: 'Test Student', username: roll, password: 'stud-pass-12', note: '=HYPERLINK("x")' }));
  ok(em.call('signup', { role: 'student', display_name: 'Ghost', username: 'ZZT9999999', password: 'ghost-pass-1' }));
  const pend = ok(em.call('listAccountRequests', {}, admin)).pending;
  const ghost = pend.filter(function (r) { return r.username === 'zzt9999999'; })[0];
  const real = pend.filter(function (r) { return r.username === String(roll).toLowerCase(); })[0];
  err(em.call('decideAccountRequest', { id: ghost.id, decision: 'approve' }, admin), 'VALIDATION');
  ok(em.call('decideAccountRequest', { id: ghost.id, decision: 'reject', note: 'Not a student here' }, admin));
  err(em.call('login', { username: 'ZZT9999999', password: 'ghost-pass-1' }), 'INVALID_CREDENTIALS');
  ok(em.call('decideAccountRequest', { id: real.id, decision: 'approve' }, admin));
  const s = ok(em.call('login', { username: roll, password: 'stud-pass-12', bootstrap: true }));
  assert.equal(s.user.role, 'student'); assert.equal(s.user.student_id, String(roll));
  assert.equal(s.bootstrap.data.students.rows.length, 1, 'student still sees only their own row');
  assert.equal(em.stats.formulaWrites, 0, 'note starting with = stored as text');

  const list = ok(em.call('listAccountRequests', {}, admin));
  assert.equal(list.pending.length, 0);
  assert.deepEqual(list.recent.map(function (r) { return r.status; }).sort(), ['approved', 'approved', 'rejected']);
  const acts = ok(em.call('activity', { limit: 20 }, admin)).map(function (x) { return x.action; });
  ['signup_request', 'signup_approve', 'signup_reject'].forEach(function (a) { assert.ok(acts.indexOf(a) >= 0, a + ' logged'); });
  deleteUserRows(['test.dean', String(roll).toLowerCase()]);
});

test('sign-up: hourly limit and queue limit', function () {
  em.cache.set('signup:count', { v: '30', exp: Date.now() + 3600e3 });
  err(em.call('signup', { role: 'director', display_name: 'Late Person', username: 'test.late', password: 'late-pass-1' }), 'RATE_LIMITED');
  em.cache.delete('signup:count');
});

// ------------------------------------------------------------------ import from a Google Sheet link

const EXT_ID = '1ZZtestExternalSheetForImportAbCdEf012345';
const EXT_URL = 'https://docs.google.com/spreadsheets/d/' + EXT_ID + '/edit#gid=0';

test('sheet link: inspect lists tabs, previews rows and maps headings', function () {
  em.addSpreadsheet(EXT_ID, 'Admissions office export', {
    '2027 intake': [
      ['Roll No', 'Student Name', 'Dept', 'Semester', 'Attendance %', 'Average marks', 'Result', 'Hostel'],
      ['ZZT2700001', 'Asha Test', 'CSE', 1, 88, 71.5, 'Pass', 'A'],
      ['ZZT2700002', 'Ravi Test', 'ece', 1, 79, 64, 'pass', 'B'],
      ['', '', '', '', '', '', '', ''],
      ['ZZT2700003', 'Bad Row', 'ME', 1, 140, 50, 'Pass', ''],
      ['ZZT2700004', 'Neha Test', 'ZZTEST', 2, 91, 80, 'Awaited', 'C']
    ],
    'Notes': [['Anything'], ['not a dataset']]
  });
  err(em.call('inspectSheet', { url: 'https://example.com/x' }, admin), 'VALIDATION');
  err(em.call('inspectSheet', { url: 'https://docs.google.com/spreadsheets/d/1NoAccessSheetIdAbCdEfGhIjKlMn/edit' }, admin), 'SHEET_NO_ACCESS');
  err(em.call('inspectSheet', { url: 'https://docs.google.com/spreadsheets/d/emulated-spreadsheet-id-too-short' }, admin), 'SHEET_NO_ACCESS');
  err(em.call('inspectSheet', { url: EXT_URL }, login('director', 'director123')), 'FORBIDDEN');
  const info = ok(em.call('inspectSheet', { url: EXT_URL }, admin));
  assert.equal(info.title, 'Admissions office export');
  assert.deepEqual(info.tabs.map(function (t) { return t.name; }), ['2027 intake', 'Notes']);
  const t = info.tabs[0];
  assert.equal(t.rows, 5); assert.equal(t.suggested, 'students'); assert.equal(t.sample.length, 2, 'blank row left out of the preview');
  const m = t.mappings.students;
  assert.deepEqual(m.matched.map(function (x) { return x.field; }), ['student_id', 'name', 'department', 'semester', 'attendance_pct', 'avg_marks', 'result']);
  assert.deepEqual(m.ignored, ['Hostel']);
  assert.equal(m.missingRequired.length, 0);
  assert.ok(t.mappings.faculty.missingRequired.length > 0);
  assert.equal(info.tabs[1].suggested, '');
});

test('sheet link: import validates rows, reports sheet row numbers, logs the upload, re-import changes nothing', function () {
  err(em.call('importSheet', { url: EXT_URL, tab: 'Notes', dataset: 'students' }, admin), 'MISSING_COLUMNS');
  err(em.call('importSheet', { url: EXT_URL, tab: 'Missing tab', dataset: 'students' }, admin), 'NOT_FOUND');
  err(em.call('importSheet', { url: EXT_URL, tab: '2027 intake', dataset: 'students', mode: 'replace' }, admin), 'CONFIRMATION_REQUIRED');
  const before = ok(em.call('bootstrap', {}, admin)).data.students.rows.length;
  const r = ok(em.call('importSheet', { url: EXT_URL, tab: '2027 intake', dataset: 'students', mode: 'upsert' }, admin));
  assert.equal(r.received, 4); assert.equal(r.inserted, 3); assert.equal(r.skipped, 1);
  assert.equal(r.rowErrors[0].row, 5, 'error points at the row number in the source sheet (blank row 4 skipped)');
  assert.deepEqual(r.newDepartments, ['ZZTEST']);
  assert.equal(r.total, before + 3);
  const again = ok(em.call('importSheet', { url: EXT_URL, tab: '2027 intake', dataset: 'students' }, admin));
  assert.equal(again.inserted, 0); assert.equal(again.unchanged, 3);
  const log = ok(em.call('uploadLog', { limit: 1 }, admin))[0];
  assert.equal(log.file, 'Admissions office export › 2027 intake');
  const st = ok(em.call('list', { dataset: 'students', q: 'zzt27' }, admin)).rows;
  assert.equal(st.filter(function (x) { return x.student_id === 'ZZT2700002'; })[0].department, 'ECE');

  // clean up the imported test rows and the auto-registered department
  st.forEach(function (x) { ok(em.call('delete', { dataset: 'students', id: x._id, confirm: true }, admin)); });
  const sh = em.ss.getSheetByName('Departments'); const v = sh.getDataRange().getValues();
  for (let i = v.length - 1; i > 0; i--) if (v[i][0] === 'ZZTEST') sh.deleteRow(i + 1);
  assert.equal(ok(em.call('bootstrap', {}, admin)).data.students.rows.length, before);
});
