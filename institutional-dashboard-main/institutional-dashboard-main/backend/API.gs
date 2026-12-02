/**
 * API.gs — action router and record operations.
 *
 * Each route declares who may call it. Write routes run under the script lock.
 * Full list and payload shapes: docs/04-API-REFERENCE.md
 */

const STAFF_ = ['admin', 'director', 'hod'];
const ALL_ROLES_ = ['admin', 'director', 'hod', 'student'];

/** Built at request time: Apps Script runs files' top-level code in file order, so a
 *  top-level table could reference handlers from files that have not loaded yet. */
function routes_() {
  return {
  health: { auth: false, fn: function () { return handleHealth_(); } },
  login: { auth: false, fn: function (u, p) { return handleLogin_(p); } },
  logout: { roles: ALL_ROLES_, fn: function (u) { return handleLogout_(u); } },
  me: { roles: ALL_ROLES_, fn: function (u) { return publicUser_(u); } },
  bootstrap: { roles: ALL_ROLES_, fn: function (u) { return handleBootstrap_(u); } },
  dataset: { roles: ALL_ROLES_, fn: function (u, p) { return { dataset: requireDataset_(p), data: scopedDataset_(u, requireDataset_(p)) }; } },
  list: { roles: STAFF_, fn: handleList_ },
  get: { roles: ['admin'], fn: handleGet_ },
  search: { roles: STAFF_, fn: handleSearch_ },
  create: { roles: ['admin'], fn: handleCreate_ },
  update: { roles: ['admin'], fn: handleUpdate_ },
  'delete': { roles: ['admin'], fn: handleDelete_ },
  'import': { roles: ['admin'], fn: handleImport_ },
  dashboard: { roles: STAFF_, fn: function (u) { return handleDashboard_(u); } },
  getSettings: { roles: ALL_ROLES_, fn: function () { return getSettings_(); } },
  saveSettings: { roles: ['admin'], fn: handleSaveSettings_ },
  departments: { roles: ALL_ROLES_, fn: function () { return departmentsList_(); } },
  saveDepartment: { roles: ['admin'], fn: handleSaveDepartment_ },
  uploadLog: { roles: ['admin'], fn: handleUploadLog_ },
  clearUploadLog: { roles: ['admin'], fn: handleClearUploadLog_ },
  activity: { roles: ['admin'], fn: function (u, p) { return recentActivity_(Math.min(500, Math.max(1, parseInt(p.limit, 10) || 50))); } },
  listUsers: { roles: ['admin'], fn: function () { return handleListUsers_(); } },
  saveUser: { roles: ['admin'], fn: handleSaveUser_ },
  changePassword: { roles: ALL_ROLES_, fn: handleChangePassword_ },
  setStudentDefaultPassword: { roles: ['admin'], fn: handleSetStudentDefaultPassword_ },
  signupOptions: { auth: false, fn: function () { return handleSignupOptions_(); } },
  signup: { auth: false, fn: function (u, p) { return handleSignup_(p); } },
  listAccountRequests: { roles: ['admin'], fn: function () { return handleListAccountRequests_(); } },
  decideAccountRequest: { roles: ['admin'], fn: handleDecideAccountRequest_ },
  inspectSheet: { roles: ['admin'], fn: handleInspectSheet_ },
  importSheet: { roles: ['admin'], fn: handleImportSheet_ }
  };
}

function routeRequest_(action, token, payload) {
  resetRequestCache_();
  const routes = routes_();
  const route = Object.prototype.hasOwnProperty.call(routes, action) ? routes[action] : null;
  if (!route) throw apiError_('UNKNOWN_ACTION', 'Unknown action "' + String(action).slice(0, 40) + '".');
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) throw apiError_('BAD_REQUEST', '"payload" must be an object.');
  if (route.auth === false) return route.fn(null, payload);
  const user = requireSession_(token);
  requireRole_(user, route.roles);
  return route.fn(user, payload);
}

function handleHealth_() {
  let sheetsOk = false, message = '';
  try {
    const ss = getSpreadsheet_();
    const missing = DATASET_KEYS.map(function (k) { return DATASETS[k].sheet; })
      .concat(Object.keys(CONFIG.SYSTEM_SHEET_COLS))
      .filter(function (n) { return CONFIG.AUTO_CREATE_SHEETS.indexOf(n) < 0 && !ss.getSheetByName(n); });
    sheetsOk = missing.length === 0;
    message = sheetsOk ? 'All sheets present.' : 'Missing sheets: ' + missing.join(', ') + '. Run setup().';
  } catch (e) {
    message = e.message;
  }
  return { status: sheetsOk ? 'ok' : 'degraded', api: CONFIG.APP_NAME, version: CONFIG.VERSION, sheets: sheetsOk, message: message, time: nowIso_() };
}

// ------------------------------------------------------------------ reads

function handleList_(user, p) {
  const ds = requireDataset_(p);
  let rows = scopeRows_(user, ds, datasetRows_(ds));
  const q = cleanString_(p.q || '').toLowerCase();
  if (q) {
    rows = rows.filter(function (r) {
      return Object.keys(r).some(function (k) { return k !== 'updated_by' && String(r[k]).toLowerCase().indexOf(q) >= 0; });
    });
  }
  const filters = p.filters && typeof p.filters === 'object' ? p.filters : {};
  Object.keys(filters).forEach(function (f) {
    if (!DATASETS[ds].fields[f] || filters[f] === '' || filters[f] == null) return;
    const want = String(filters[f]).toLowerCase();
    rows = rows.filter(function (r) { return String(r[f]).toLowerCase() === want; });
  });
  const sort = DATASETS[ds].fields[p.sort] || CONFIG.SYSTEM_COLS.indexOf(p.sort) >= 0 ? p.sort : null;
  if (sort) {
    const dir = p.dir === 'desc' || p.dir === -1 ? -1 : 1;
    rows = rows.slice().sort(function (a, b) {
      const x = a[sort], y = b[sort];
      if (x === y) return 0;
      if (x === '' || x == null) return 1;
      if (y === '' || y == null) return -1;
      return (x > y ? 1 : -1) * dir;
    });
  }
  const pageSize = Math.min(CONFIG.MAX_PAGE_SIZE, Math.max(1, parseInt(p.pageSize, 10) || 25));
  const total = rows.length, pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pages - 1, Math.max(0, parseInt(p.page, 10) || 0));
  return { dataset: ds, rows: rows.slice(page * pageSize, page * pageSize + pageSize), total: total, page: page, pageSize: pageSize, pages: pages };
}

function handleGet_(user, p) {
  const ds = requireDataset_(p);
  const found = findById_(ds, requireString_(p, 'id', 80));
  if (!found) throw apiError_('NOT_FOUND', 'Record not found. It may have been deleted.');
  return found.record;
}

function handleSearch_(user, p) {
  const q = cleanString_(p.q || '').toLowerCase();
  if (q.length < 2) throw apiError_('VALIDATION', 'Search needs at least 2 characters.', [{ field: 'q', message: 'At least 2 characters.' }]);
  const limit = Math.min(100, Math.max(1, parseInt(p.limit, 10) || 20));
  const which = Array.isArray(p.datasets) && p.datasets.length ? p.datasets.filter(function (d) { return DATASETS[d]; }) : DATASET_KEYS;
  const out = {};
  which.forEach(function (ds) {
    const hits = scopeRows_(user, ds, datasetRows_(ds)).filter(function (r) {
      return Object.keys(DATASETS[ds].fields).some(function (k) { return String(r[k]).toLowerCase().indexOf(q) >= 0; });
    });
    out[ds] = { total: hits.length, rows: hits.slice(0, limit) };
  });
  return out;
}

// ------------------------------------------------------------------ writes

function handleCreate_(user, p) {
  const ds = requireDataset_(p);
  return withLock_(function () {
    const res = validateRecord_(ds, p.record, { strictDept: true, knownDepts: knownDepartments_() });
    if (res.errors.length) throw apiError_('VALIDATION', 'Please fix the highlighted fields.', res.errors);
    const dup = findByKey_(ds, keyOf_(ds, res.value));
    if (dup) throw apiError_('DUPLICATE', 'A ' + DATASETS[ds].label.toLowerCase() + ' record with the same ' + DATASETS[ds].key.join(' + ').replace('|', ' or ') + ' already exists.', { existingId: dup._id });
    const now = nowIso_();
    const rec = Object.assign({ _id: newId_(DATASETS[ds].idPrefix) }, res.value, { created_at: now, updated_at: now, updated_by: user.username });
    appendObjects_(DATASETS[ds].sheet, [rec]);
    logActivity_(user, 'create', ds, rec._id, { key: keyOf_(ds, rec) });
    const saved = findById_(ds, rec._id);
    if (!saved) throw apiError_('SERVER_ERROR', 'Record was written but could not be read back.');
    return saved.record;
  });
}

function handleUpdate_(user, p) {
  const ds = requireDataset_(p);
  const id = requireString_(p, 'id', 80);
  if (!p.record || typeof p.record !== 'object') throw apiError_('BAD_REQUEST', 'Missing "record".');
  return withLock_(function () {
    const found = findById_(ds, id);
    if (!found) throw apiError_('NOT_FOUND', 'Record not found. It may have been deleted by someone else.');
    if (p.expectedUpdatedAt && String(p.expectedUpdatedAt) !== String(found.record.updated_at)) {
      throw apiError_('CONFLICT', 'This record was changed by someone else after you opened it. Reload and try again.', { current: found.record });
    }
    const merged = Object.assign({}, found.record, p.record);
    const res = validateRecord_(ds, merged, { strictDept: true, knownDepts: knownDepartments_() });
    if (res.errors.length) throw apiError_('VALIDATION', 'Please fix the highlighted fields.', res.errors);
    const dup = findByKey_(ds, keyOf_(ds, res.value), id);
    if (dup) throw apiError_('DUPLICATE', 'Another record already uses the same ' + DATASETS[ds].key.join(' + ').replace('|', ' or ') + '.', { existingId: dup._id });
    const changed = Object.keys(res.value).filter(function (k) { return String(res.value[k]) !== String(found.record[k]); });
    if (!changed.length) return found.record;
    const rec = Object.assign({}, res.value, { _id: id, created_at: found.record.created_at, updated_at: nowIso_(), updated_by: user.username });
    updateRowAt_(DATASETS[ds].sheet, found.row.r, rec);
    const before = {}; changed.forEach(function (k) { before[k] = found.record[k]; });
    logActivity_(user, 'update', ds, id, { changed: changed, before: before });
    return findById_(ds, id).record;
  });
}

function handleDelete_(user, p) {
  const ds = requireDataset_(p);
  const id = requireString_(p, 'id', 80);
  if (p.confirm !== true) throw apiError_('CONFIRMATION_REQUIRED', 'Deletion must be confirmed (confirm: true).');
  return withLock_(function () {
    const found = findById_(ds, id);
    if (!found) throw apiError_('NOT_FOUND', 'Record not found. It may already have been deleted.');
    deleteRowAt_(DATASETS[ds].sheet, found.row.r);
    // Full snapshot kept in the activity log so a mistaken delete can be re-entered.
    logActivity_(user, 'delete', ds, id, { snapshot: found.record });
    return { deleted: true, id: id };
  });
}

/**
 * Bulk import from CSV rows (objects keyed by column name).
 *   mode 'upsert'  (default) add new rows, update rows whose natural key already exists
 *   mode 'insert'  add new rows only; rows whose key exists are counted as duplicates
 *   mode 'replace' delete every row first (requires payload.confirm === dataset name)
 * Rows that fail validation are skipped and reported (first 50). Unknown departments are registered.
 * opts.rowNumbers (internal, sheet imports): the source row number of each entry in p.rows, for error messages.
 */
function handleImport_(user, p, opts) {
  opts = opts || {};
  const ds = requireDataset_(p);
  const mode = p.mode || 'upsert';
  if (['upsert', 'insert', 'replace'].indexOf(mode) < 0) throw apiError_('BAD_REQUEST', 'mode must be upsert, insert or replace.');
  if (mode === 'replace' && p.confirm !== ds) throw apiError_('CONFIRMATION_REQUIRED', 'Replacing all ' + ds + ' rows must be confirmed (confirm: "' + ds + '").');
  if (!Array.isArray(p.rows)) throw apiError_('BAD_REQUEST', '"rows" must be an array.');
  if (!p.rows.length) throw apiError_('VALIDATION', 'The file has no data rows.');
  if (p.rows.length > CONFIG.MAX_IMPORT_ROWS) throw apiError_('PAYLOAD_TOO_LARGE', 'At most ' + CONFIG.MAX_IMPORT_ROWS + ' rows per import.');
  const fileName = cleanString_(p.fileName || ds + '.csv').slice(0, 120);

  const required = Object.keys(DATASETS[ds].fields).filter(function (f) { return DATASETS[ds].fields[f].req; });
  const present = {};
  p.rows.slice(0, 50).forEach(function (r) { if (r && typeof r === 'object') Object.keys(r).forEach(function (k) { present[k] = true; }); });
  const missingCols = required.filter(function (c) { return !present[c]; });
  if (missingCols.length) throw apiError_('MISSING_COLUMNS', fileName + ' is missing the column' + (missingCols.length > 1 ? 's ' : ' ') + missingCols.join(', ') + '. Nothing was changed.', { missing: missingCols });

  return withLock_(function () {
    const knownDepts = knownDepartments_();
    const newDepts = {};
    const errors = [];
    const valid = [];
    p.rows.forEach(function (raw, i) {
      const res = validateRecord_(ds, raw, {});
      if (res.errors.length) { if (errors.length < 50) errors.push({ row: opts.rowNumbers ? opts.rowNumbers[i] : i + 2, errors: res.errors }); return; }
      if (res.value.department && !knownDepts[res.value.department]) newDepts[res.value.department] = true;
      valid.push(res.value);
    });
    if (!valid.length) throw apiError_('VALIDATION', 'Every row in ' + fileName + ' failed validation. Nothing was changed.', { rowErrors: errors });

    const now = nowIso_();
    const existing = mode === 'replace' ? [] : datasetRows_(ds).map(function (r) { return Object.assign({}, r); });
    const index = {};
    existing.forEach(function (r, i) { index[keyOf_(ds, r)] = i; });
    const seenInFile = {};
    let inserted = 0, updated = 0, unchanged = 0, duplicates = 0;
    const appended = [];

    valid.forEach(function (v) {
      const k = keyOf_(ds, v);
      if (seenInFile[k]) { duplicates++; return; }
      seenInFile[k] = true;
      if (Object.prototype.hasOwnProperty.call(index, k)) {
        if (mode === 'insert') { duplicates++; return; }
        const cur = existing[index[k]];
        const changed = Object.keys(v).some(function (f) { return String(v[f]) !== String(cur[f]); });
        if (!changed) { unchanged++; return; }
        Object.assign(cur, v, { updated_at: now, updated_by: user.username });
        updated++;
      } else {
        appended.push(Object.assign({ _id: newId_(DATASETS[ds].idPrefix) }, v, { created_at: now, updated_at: now, updated_by: user.username }));
        inserted++;
      }
    });

    const sheet = DATASETS[ds].sheet;
    if (mode === 'insert' || (mode === 'upsert' && updated === 0)) appendObjects_(sheet, appended);
    else rewriteTable_(sheet, existing.concat(appended));

    const deptCodes = Object.keys(newDepts);
    if (deptCodes.length) {
      const order = departmentsList_().length;
      appendObjects_(CONFIG.SHEETS.departments, deptCodes.map(function (c, i) { return { code: c, name: c, program: '', display_order: order + i + 1, created_at: now, updated_at: now }; }));
    }

    const summary = { received: p.rows.length, inserted: inserted, updated: updated, unchanged: unchanged, skipped: p.rows.length - valid.length, duplicates: duplicates, newDepartments: deptCodes };
    appendObjects_(CONFIG.SHEETS.upload_log, [{ _id: newId_('UPL'), time: now, user: user.username, file: fileName, dataset: ds, mode: mode, received: summary.received, inserted: inserted, updated: updated, skipped: summary.skipped, duplicates: duplicates }]);
    trimSheet_(CONFIG.SHEETS.upload_log, CONFIG.UPLOAD_LOG_MAX_ROWS);
    logActivity_(user, 'import', ds, '', Object.assign({ file: fileName, mode: mode }, summary));
    summary.rowErrors = errors;
    summary.total = datasetRows_(ds).length;
    return summary;
  });
}

function handleSaveSettings_(user, p) {
  const clean = validateSettings_(p.settings);
  return withLock_(function () {
    const t = readTable_(CONFIG.SHEETS.settings);
    const now = nowIso_();
    const want = { minAttendance: clean.minAttendance, passMark: clean.passMark, bands: JSON.stringify(clean.bands) };
    const rows = [];
    const seen = {};
    t.rows.forEach(function (r) {
      const k = String(r.obj.key);
      if (Object.prototype.hasOwnProperty.call(want, k)) { rows.push({ key: k, value: want[k], updated_at: now, updated_by: user.username }); seen[k] = true; }
      else rows.push(r.obj);
    });
    Object.keys(want).forEach(function (k) { if (!seen[k]) rows.push({ key: k, value: want[k], updated_at: now, updated_by: user.username }); });
    rewriteTable_(CONFIG.SHEETS.settings, rows);
    logActivity_(user, 'settings_update', 'settings', '', clean);
    return getSettings_();
  });
}

function handleSaveDepartment_(user, p) {
  const code = requireString_(p, 'code', 12).toUpperCase();
  if (!/^[A-Z][A-Z0-9&]{0,11}$/.test(code)) throw apiError_('VALIDATION', 'Department code must be letters/digits, up to 12.', [{ field: 'code', message: 'Invalid code.' }]);
  const name = cleanString_(p.name || code).slice(0, 80);
  return withLock_(function () {
    const t = readTable_(CONFIG.SHEETS.departments);
    const now = nowIso_();
    const existing = t.rows.filter(function (r) { return String(r.obj.code).toUpperCase() === code; })[0];
    const row = existing ? Object.assign({}, existing.obj, { name: name, program: cleanString_(p.program || existing.obj.program || '').slice(0, 30), updated_at: now })
      : { code: code, name: name, program: cleanString_(p.program || '').slice(0, 30), display_order: t.rows.length + 1, created_at: now, updated_at: now };
    if (existing) updateRowAt_(CONFIG.SHEETS.departments, existing.r, row); else appendObjects_(CONFIG.SHEETS.departments, [row]);
    logActivity_(user, existing ? 'department_update' : 'department_create', 'departments', code, { name: name });
    return departmentsList_();
  });
}

function handleUploadLog_(user, p) {
  const limit = Math.min(500, Math.max(1, parseInt(p.limit, 10) || 50));
  return readObjects_(CONFIG.SHEETS.upload_log).slice(-limit).reverse();
}

function handleClearUploadLog_(user, p) {
  if (p.confirm !== true) throw apiError_('CONFIRMATION_REQUIRED', 'Clearing the upload log must be confirmed (confirm: true).');
  return withLock_(function () {
    const n = readTable_(CONFIG.SHEETS.upload_log).rows.length;
    rewriteTable_(CONFIG.SHEETS.upload_log, []);
    logActivity_(user, 'upload_log_clear', 'upload_log', '', { removed: n });
    return { cleared: n };
  });
}

// ------------------------------------------------------------------ import from a Google Sheet link
//
// The admin pastes the link of another Google Sheet. The Web App runs as the account that deployed it,
// so that account must be able to open the sheet (owner, or shared with at least Viewer access).
// Column headings are matched to dataset fields by name or form label ("Roll number" → student_id),
// then the rows go through exactly the same validation and duplicate rules as a CSV upload.

const HEADER_ALIASES_ = {
  student_id: ['rollno', 'rollnumber', 'rollnum', 'enrollmentno', 'enrolmentno', 'enrollmentnumber', 'studentid', 'regno', 'registrationno'],
  faculty_id: ['facultyid', 'empid', 'employeeid', 'staffid'],
  department: ['dept', 'branch', 'departmentcode', 'deptcode'],
  name: ['studentname', 'facultyname', 'fullname'],
  attendance_pct: ['attendance', 'attendancepercent', 'attendancepercentage'],
  avg_marks: ['averagemarks', 'avgmarks', 'marksavg'],
  experience_years: ['experience', 'yearsofexperience'],
  package_lpa: ['package', 'ctc', 'ctclpa'],
  subject_code: ['code', 'papercode', 'coursecode'],
  subject: ['subjectname', 'paper', 'course', 'coursename']
};

function normHeader_(h) { return String(h == null ? '' : h).toLowerCase().replace(/[^a-z0-9]/g, ''); }

/** For each column of the header: the dataset field it feeds, or ''. Each field is used at most once. */
function mapHeader_(ds, header) {
  const lookup = {};
  Object.keys(DATASETS[ds].fields).forEach(function (f) {
    [f, DATASETS[ds].fields[f].label].concat(HEADER_ALIASES_[f] || []).forEach(function (n) {
      const k = normHeader_(n);
      if (k && !lookup[k]) lookup[k] = f;
    });
  });
  const used = {};
  return header.map(function (h) {
    const f = lookup[normHeader_(h)];
    if (!f || used[f]) return '';
    used[f] = true;
    return f;
  });
}

function describeMapping_(ds, header) {
  const map = mapHeader_(ds, header);
  const matched = [], ignored = [];
  header.forEach(function (h, i) {
    if (String(h).trim() === '') return;
    if (map[i]) matched.push({ column: String(h), field: map[i], label: DATASETS[ds].fields[map[i]].label });
    else ignored.push(String(h));
  });
  const required = Object.keys(DATASETS[ds].fields).filter(function (f) { return DATASETS[ds].fields[f].req; });
  const missing = required.filter(function (f) { return map.indexOf(f) < 0; })
    .map(function (f) { return { field: f, label: DATASETS[ds].fields[f].label }; });
  return { matched: matched, ignored: ignored, missingRequired: missing };
}

function parseSheetId_(input) {
  const s = cleanString_(input);
  const m = /\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/.exec(s);
  if (m) return m[1];
  if (/^[a-zA-Z0-9_-]{25,}$/.test(s)) return s;
  throw apiError_('VALIDATION', 'Paste the full Google Sheets link (it looks like https://docs.google.com/spreadsheets/d/…/edit).', [{ field: 'url', message: 'Not a Google Sheets link.' }]);
}

function openExternalSheet_(input) {
  const id = parseSheetId_(input);
  if (id === getSpreadsheet_().getId()) {
    throw apiError_('VALIDATION', 'That link is the dashboard\'s own database. Paste the link of the sheet you want to copy rows from.', [{ field: 'url', message: 'This is the dashboard database itself.' }]);
  }
  try {
    return SpreadsheetApp.openById(id);
  } catch (e) {
    throw apiError_('SHEET_NO_ACCESS', 'Could not open that Google Sheet. Check the link, and share the sheet (Viewer is enough) with the Google account that deployed this app.');
  }
}

/** Admin: { url } → the sheet's tabs, their headings, a 3-row preview and how the columns map to each dataset. */
function handleInspectSheet_(user, p) {
  const ss = openExternalSheet_(requireString_(p, 'url', 500));
  const all = ss.getSheets();
  const tabs = all.slice(0, CONFIG.SHEET_IMPORT_MAX_TABS).map(function (sh) {
    const lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
    const top = lastRow && lastCol ? sh.getRange(1, 1, Math.min(4, lastRow), lastCol).getValues() : [[]];
    const header = top[0].map(function (h) { return String(h).trim(); });
    const sample = top.slice(1).filter(function (r) { return r.some(function (v) { return v !== '' && v !== null; }); }).map(function (r) { return r.map(function (v) { return String(normaliseCell_(v)).slice(0, 60); }); });
    const mappings = {};
    let suggested = '', best = -1;
    DATASET_KEYS.forEach(function (k) {
      const m = describeMapping_(k, header);
      mappings[k] = m;
      const score = (m.missingRequired.length ? 0 : 1000) + m.matched.length;
      if (m.matched.length && score > best) { best = score; suggested = k; }
    });
    return { name: sh.getName(), rows: Math.max(lastRow - 1, 0), cols: lastCol, header: header, sample: sample, suggested: suggested, mappings: mappings };
  });
  return { title: ss.getName(), tabs: tabs, moreTabs: Math.max(all.length - tabs.length, 0) };
}

/** Admin: { url, tab, dataset, mode, confirm } → same summary as a CSV import. */
function handleImportSheet_(user, p) {
  const ds = requireDataset_(p);
  const tabName = requireString_(p, 'tab', 120);
  const ss = openExternalSheet_(requireString_(p, 'url', 500));
  const sh = ss.getSheetByName(tabName);
  if (!sh) throw apiError_('NOT_FOUND', 'The tab "' + tabName + '" is not in that sheet any more. Check the link again.');
  const lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
  if (lastRow < 2 || lastCol < 1) throw apiError_('VALIDATION', 'The tab "' + tabName + '" has no data rows under its heading row.');
  if (lastRow - 1 > CONFIG.MAX_IMPORT_ROWS) throw apiError_('PAYLOAD_TOO_LARGE', 'At most ' + CONFIG.MAX_IMPORT_ROWS + ' rows per import; this tab has ' + (lastRow - 1) + '.');

  const values = sh.getRange(1, 1, lastRow, lastCol).getValues();
  const map = mapHeader_(ds, values[0]);
  const rows = [], rowNumbers = [];
  for (let i = 1; i < values.length; i++) {
    const arr = values[i];
    if (!arr.some(function (v) { return v !== '' && v !== null; })) continue;
    const obj = {};
    map.forEach(function (f, c) { if (f) obj[f] = normaliseCell_(arr[c]); });
    rows.push(obj); rowNumbers.push(i + 1);
  }
  if (!rows.length) throw apiError_('VALIDATION', 'The tab "' + tabName + '" has no data rows under its heading row.');
  const fileName = (ss.getName() + ' › ' + tabName).slice(0, 120);
  return handleImport_(user, { dataset: ds, mode: p.mode, confirm: p.confirm, rows: rows, fileName: fileName }, { rowNumbers: rowNumbers });
}
