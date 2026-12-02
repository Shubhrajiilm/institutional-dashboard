/**
 * Analytics.gs — role-scoped data views, student benchmarks and dashboard statistics.
 *
 * Scope rules (enforced here, on the server):
 *   admin     every row and the system columns (_id, created_at, updated_at, updated_by)
 *   director  every row; student names removed
 *   hod       own department in full; other departments' students anonymised (no name, no roll no.);
 *             exam results only for own department
 *   student   own student row and own results; faculty hidden; plus aggregate benchmarks
 */

function knownDepartments_() {
  const out = {};
  readObjects_(CONFIG.SHEETS.departments).forEach(function (d) { if (d.code) out[String(d.code).toUpperCase()] = true; });
  return out;
}

function departmentsList_() {
  return readObjects_(CONFIG.SHEETS.departments)
    .filter(function (d) { return d.code; })
    .map(function (d) { return { code: String(d.code).toUpperCase(), name: String(d.name || d.code), program: String(d.program || ''), display_order: Number(d.display_order) || 999 }; })
    .sort(function (a, b) { return a.display_order - b.display_order || (a.code < b.code ? -1 : 1); });
}

function scopeRows_(user, ds, rows) {
  const role = user.role;
  let out = rows;
  if (role === 'student') {
    const sid = String(user.student_id).toLowerCase();
    if (ds === 'students' || ds === 'results') out = rows.filter(function (r) { return String(r.student_id).toLowerCase() === sid; });
    else if (ds === 'faculty') out = [];
  } else if (role === 'hod') {
    if (ds === 'students') out = rows.map(function (r) { return r.department === user.dept ? r : Object.assign({}, r, { name: '', student_id: '' }); });
    else if (ds === 'results') out = rows.filter(function (r) { return r.department === user.dept; });
  } else if (role === 'director') {
    if (ds === 'students') out = rows.map(function (r) { return Object.assign({}, r, { name: '' }); });
  }
  if (role !== 'admin') {
    out = out.map(function (r) {
      const c = Object.assign({}, r);
      CONFIG.SYSTEM_COLS.forEach(function (k) { delete c[k]; });
      return c;
    });
  }
  return out;
}

/** Compact column-major payload: { cols, rows: [[...]] } */
function columnar_(rows) {
  if (!rows.length) return { cols: [], rows: [] };
  const cols = Object.keys(rows[0]);
  return { cols: cols, rows: rows.map(function (r) { return cols.map(function (c) { return r[c]; }); }) };
}

function scopedDataset_(user, ds) {
  return columnar_(scopeRows_(user, ds, datasetRows_(ds)));
}

function studentBenchmarks_(user) {
  const students = datasetRows_('students'), results = datasetRows_('results');
  const deptAtt = {};
  students.forEach(function (s) {
    if (typeof s.attendance_pct !== 'number') return;
    const o = deptAtt[s.department] || (deptAtt[s.department] = { t: 0, n: 0 });
    o.t += s.attendance_pct; o.n++;
  });
  const subj = {};
  results.forEach(function (r) {
    if (r.department !== user.dept || typeof r.marks !== 'number') return;
    const k = r.department + '|' + (r.subject_code || r.subject);
    const o = subj[k] || (subj[k] = { t: 0, n: 0 });
    o.t += r.marks; o.n++;
  });
  const round = function (x) { return Math.round(x * 10) / 10; };
  const out = { deptAttendance: {}, subjectAverage: {} };
  Object.keys(deptAtt).forEach(function (d) { out.deptAttendance[d] = round(deptAtt[d].t / deptAtt[d].n); });
  Object.keys(subj).forEach(function (k) { out.subjectAverage[k] = round(subj[k].t / subj[k].n); });
  return out;
}

function getSettings_() {
  const s = JSON.parse(JSON.stringify(CONFIG.DEFAULT_SETTINGS));
  readObjects_(CONFIG.SHEETS.settings).forEach(function (row) {
    const k = String(row.key);
    let v = row.value;
    try { v = typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { /* keep raw */ }
    if (k === 'minAttendance' || k === 'passMark') { if (typeof v === 'number') s[k] = v; }
    else if (k === 'bands' && v && typeof v === 'object') {
      ['att', 'pass', 'place', 'marks'].forEach(function (b) { if (Array.isArray(v[b]) && v[b].length === 2) s.bands[b] = v[b]; });
    }
  });
  return s;
}

function datasetMeta_() {
  const meta = {};
  DATASET_KEYS.forEach(function (ds) {
    const rows = datasetRows_(ds);
    let last = '';
    rows.forEach(function (r) { if (r.updated_at > last) last = r.updated_at; });
    meta[ds] = { sheet: DATASETS[ds].sheet, rows: rows.length, lastUpdated: last };
  });
  return meta;
}

function handleBootstrap_(user) {
  const data = {};
  DATASET_KEYS.forEach(function (ds) { data[ds] = scopedDataset_(user, ds); });
  const out = {
    user: publicUser_(user),
    settings: getSettings_(),
    departments: departmentsList_(),
    schema: publicSchema_(),
    data: data,
    serverTime: nowIso_()
  };
  if (user.role === 'student') out.benchmarks = studentBenchmarks_(user);
  if (user.role === 'admin') {
    out.meta = datasetMeta_();
    const ss = getSpreadsheet_();
    out.spreadsheet = { name: ss.getName(), url: ss.getUrl() };
  }
  return out;
}

/**
 * Summary statistics calculated from the sheets on every call.
 * "Today" and "this month" use the script time zone (File → Project settings).
 */
function handleDashboard_(user) {
  const tz = Session.getScriptTimeZone() || 'Asia/Kolkata';
  const now = new Date();
  // One Utilities call for the offset, then plain JavaScript per row: calling Utilities.formatDate
  // for every row made this action take ~10 s on 10,000 rows.
  const off = Utilities.formatDate(now, tz, 'Z');
  const offMs = (off.charAt(0) === '-' ? -1 : 1) * (parseInt(off.slice(1, 3), 10) * 60 + parseInt(off.slice(3, 5), 10)) * 60000;
  function localDay(iso) {
    const t = iso ? Date.parse(iso) : NaN;
    return isNaN(t) ? '' : new Date(t + offMs).toISOString().slice(0, 10);
  }
  const today = localDay(now.toISOString());
  const month = today.slice(0, 7);

  const datasets = {};
  let totalRecords = 0, addedToday = 0, addedThisMonth = 0, updatedToday = 0;
  DATASET_KEYS.forEach(function (ds) {
    let rows = datasetRows_(ds);
    if (user.role === 'hod' && ds !== 'admissions' && ds !== 'placements' && ds !== 'attendance_history') rows = rows.filter(function (r) { return r.department === user.dept; });
    let today_ = 0, month_ = 0, upd = 0, last = '';
    rows.forEach(function (r) {
      const d = localDay(r.created_at);
      if (d === today) today_++;
      if (d.slice(0, 7) === month) month_++;
      if (r.updated_at && r.updated_at !== r.created_at && localDay(r.updated_at) === today) upd++;
      if (r.updated_at > last) last = r.updated_at;
    });
    datasets[ds] = { rows: rows.length, addedToday: today_, addedThisMonth: month_, updatedToday: upd, lastUpdated: last };
    totalRecords += rows.length; addedToday += today_; addedThisMonth += month_; updatedToday += upd;
  });

  let students = datasetRows_('students');
  if (user.role === 'hod') students = students.filter(function (s) { return s.department === user.dept; });
  const byDept = {}, byResult = {}, byPlacement = {};
  students.forEach(function (s) {
    byDept[s.department] = (byDept[s.department] || 0) + 1;
    byResult[s.result || 'Awaited'] = (byResult[s.result || 'Awaited'] || 0) + 1;
    if (s.placement_status) byPlacement[s.placement_status] = (byPlacement[s.placement_status] || 0) + 1;
  });

  const out = {
    generatedAt: nowIso_(), timeZone: tz,
    totals: { records: totalRecords, addedToday: addedToday, addedThisMonth: addedThisMonth, updatedToday: updatedToday, departments: departmentsList_().length },
    datasets: datasets,
    studentsByDepartment: byDept, studentsByResult: byResult, studentsByPlacement: byPlacement
  };

  if (user.role === 'admin') {
    const users = readObjects_(CONFIG.SHEETS.users);
    out.users = {
      total: users.length,
      active: users.filter(function (u) { return !(String(u.active).toLowerCase() === 'false' || u.active === false); }).length
    };
    out.users.inactive = out.users.total - out.users.active;
    out.recentActivity = recentActivity_(10);
  }
  return out;
}

function recentActivity_(limit) {
  const rows = readObjects_(CONFIG.SHEETS.activity_log);
  return rows.slice(-limit).reverse().map(function (r) {
    return { timestamp: r.timestamp, user: r.user, role: r.role, action: r.action, dataset: r.dataset, record_id: r.record_id, details: String(r.details || '').slice(0, 300) };
  });
}
