/*
 * Institutional Analytics & Executive Dashboard
 * Role View: Admin Console
 *
 * Pages:
 *   data_health: Dataset inventory, live server statistics, recent activity and 5 data quality checks
 *   upload_data: CSV import into Google Sheets (add/update, add-only or replace), sample data loader
 *   records:     Create, edit, delete and search individual records in any dataset (server-side paging)
 *   users:       User accounts from the Users sheet; add/update accounts, student default password
 *   settings:    Account requests from the sign-in page (approve/reject), import from a Google Sheet link,
 *                and attendance, pass mark and status bands saved to the Settings sheet
 *   upload_log:  Import audit trail from the UploadLog sheet
 */
(function (root) {
  'use strict';

  var App = root.App;
  var esc = Charts.esc;

  function runQualityChecks() {
    var checks = [];

    // Check 1: Duplicate student_id or faculty_id
    var stSeen = {}, stDups = [];
    (App.DATA.students || []).forEach(function (s) {
      var id = String(s.student_id || '').trim();
      if (!id) return;
      if (stSeen[id]) stDups.push({ type: 'Student ID', id: id, name: s.name, dept: s.department, issue: 'Duplicate roll number ' + id });
      else stSeen[id] = true;
    });

    var facSeen = {}, facDups = [];
    (App.DATA.faculty || []).forEach(function (f) {
      var id = String(f.faculty_id || '').trim();
      if (!id) return;
      if (facSeen[id]) facDups.push({ type: 'Faculty ID', id: id, name: f.name, dept: f.department, issue: 'Duplicate faculty ID ' + id });
      else facSeen[id] = true;
    });

    var allDups = stDups.concat(facDups);
    checks.push({
      id: 'dup_ids',
      title: 'Duplicate student or faculty IDs',
      desc: 'Checks for repeated student roll numbers in students.csv or repeated faculty IDs in faculty.csv.',
      count: allDups.length,
      offenders: allDups.slice(0, 5),
      cols: ['Type', 'ID', 'Name', 'Department', 'Problem'],
      formatRow: function (r) {
        return '<td>' + esc(r.type) + '</td><td class="num flag">' + esc(r.id) + '</td><td>' + esc(r.name) + '</td><td>' + esc(r.dept) + '</td><td>' + esc(r.issue) + '</td>';
      }
    });

    // Check 2: Attendance % outside 0-100
    var attOut = [];
    (App.DATA.students || []).forEach(function (s) {
      if (App.isNum(s.attendance_pct) && (s.attendance_pct < 0 || s.attendance_pct > 100)) {
        attOut.push({ source: 'students.csv', id: s.student_id, name: s.name, dept: s.department, val: s.attendance_pct + '%' });
      }
    });
    (App.DATA.attendance_history || []).forEach(function (a) {
      if (App.isNum(a.attendance_pct) && (a.attendance_pct < 0 || a.attendance_pct > 100)) {
        attOut.push({ source: 'attendance_history.csv', id: a.term, name: 'Term Average', dept: a.department, val: a.attendance_pct + '%' });
      }
    });
    checks.push({
      id: 'att_range',
      title: 'Attendance percentage outside 0–100',
      desc: 'Identifies student attendance records or term averages that fall outside valid percentages (0% to 100%).',
      count: attOut.length,
      offenders: attOut.slice(0, 5),
      cols: ['Source', 'ID / Term', 'Name / Record', 'Department', 'Recorded Value'],
      formatRow: function (r) {
        return '<td>' + esc(r.source) + '</td><td class="num">' + esc(r.id) + '</td><td>' + esc(r.name) + '</td><td>' + esc(r.dept) + '</td><td><span class="flag">' + esc(r.val) + '</span></td>';
      }
    });

    // Check 3: Marks outside 0-100
    var marksOut = [];
    (App.DATA.results || []).forEach(function (r) {
      if (App.isNum(r.marks) && (r.marks < 0 || r.marks > 100)) {
        marksOut.push({ source: 'results.csv', id: r.student_id, item: r.subject || r.subject_code, dept: r.department, val: r.marks });
      }
    });
    (App.DATA.students || []).forEach(function (s) {
      if (App.isNum(s.avg_marks) && (s.avg_marks < 0 || s.avg_marks > 100)) {
        marksOut.push({ source: 'students.csv', id: s.student_id, item: 'Average marks', dept: s.department, val: s.avg_marks });
      }
    });
    checks.push({
      id: 'marks_range',
      title: 'Marks outside 0–100',
      desc: 'Checks exam subject results and student average marks for values less than 0 or greater than 100.',
      count: marksOut.length,
      offenders: marksOut.slice(0, 5),
      cols: ['Source', 'Student ID', 'Subject / Field', 'Department', 'Score'],
      formatRow: function (r) {
        return '<td>' + esc(r.source) + '</td><td class="num">' + esc(r.id) + '</td><td>' + esc(r.item) + '</td><td>' + esc(r.dept) + '</td><td><span class="flag">' + esc(r.val) + '</span></td>';
      }
    });

    // Check 4: Blank required fields
    var blanks = [];
    App.DS_KEYS.forEach(function (k) {
      var req = App.SPEC[k].required;
      (App.DATA[k] || []).forEach(function (row, idx) {
        var missingCols = req.filter(function (col) {
          return row[col] === '' || row[col] == null;
        });
        if (missingCols.length) {
          blanks.push({
            dataset: k + '.csv',
            rowNum: idx + 1,
            missing: missingCols.join(', '),
            summary: Object.keys(row).slice(0, 3).map(function (c) { return c + ': ' + row[c]; }).join(' | ')
          });
        }
      });
    });
    checks.push({
      id: 'blank_required',
      title: 'Blank required fields in loaded data',
      desc: 'Checks whether mandatory columns specified in the dataset schema are empty or null.',
      count: blanks.length,
      offenders: blanks.slice(0, 5),
      cols: ['Dataset', 'Row #', 'Missing Columns', 'Row Preview'],
      formatRow: function (r) {
        return '<td>' + esc(r.dataset) + '</td><td class="num">' + esc(r.rowNum) + '</td><td><span class="flag">' + esc(r.missing) + '</span></td><td class="muted">' + esc(r.summary) + '</td>';
      }
    });

    // Check 5: Departments in students but not in faculty
    var facDepts = {};
    (App.DATA.faculty || []).forEach(function (f) {
      if (f.department) facDepts[String(f.department).trim().toUpperCase()] = true;
    });
    var missingDeptStudents = [];
    (App.DATA.students || []).forEach(function (s) {
      var d = String(s.department || '').trim().toUpperCase();
      if (d && !facDepts[d]) {
        missingDeptStudents.push({ id: s.student_id, name: s.name, dept: d });
      }
    });
    checks.push({
      id: 'dept_mismatch',
      title: 'Departments in students without faculty',
      desc: 'Identifies departments assigned to students that have no corresponding teaching staff in faculty.csv.',
      count: missingDeptStudents.length,
      offenders: missingDeptStudents.slice(0, 5),
      cols: ['Student ID', 'Name', 'Unmatched Department', 'Status'],
      formatRow: function (r) {
        return '<td class="num">' + esc(r.id) + '</td><td>' + esc(r.name) + '</td><td><span class="flag">' + esc(r.dept) + '</span></td><td>No faculty members found for ' + esc(r.dept) + '</td>';
      }
    });

    return checks;
  }


  // ------------------------------------------------------------------ small helpers
  function errorBox(err, retryId) {
    return '<p class="msg err">' + esc(err && err.message ? err.message : String(err)) +
      (retryId ? ' <button type="button" class="linkish" id="' + retryId + '">Try again</button>' : '') + '</p>';
  }
  function loadingRow(cols, text) {
    if (text) return '<tr><td colspan="' + cols + '" class="muted"><span class="spinner sm" aria-hidden="true"></span> ' + esc(text) + '</td></tr>';
    var s = '<tr><td colspan="' + cols + '"><span class="sr-only" role="status">Loading from Google Sheets…</span><span class="skeleton"></span></td></tr>';
    return s + '<tr><td colspan="' + cols + '"><span class="skeleton" style="max-width:160px"></span></td></tr><tr><td colspan="' + cols + '"><span class="skeleton" style="max-width:190px"></span></td></tr>';
  }
  function schema(ds) { return App.SERVER.schema && App.SERVER.schema[ds]; }
  function keyLabel(ds) {
    var sc = schema(ds);
    if (!sc) return '';
    return sc.key.map(function (k) { return k.split('|').map(function (x) { return (sc.fields[x] && sc.fields[x].label) || x; }).join(' or '); }).join(' + ');
  }

  // ------------------------------------------------------------------ VIEWS
  App.VIEWS.data_health = {
    title: 'Data health',
    sub: function () { return 'Live database inventory, activity and automated quality assurance checks.'; },
    html: function () {
      var checks = runQualityChecks();
      var totalIssues = checks.reduce(function (s, c) { return s + c.count; }, 0);
      var totalRows = App.DS_KEYS.reduce(function (s, k) { return s + (App.DATA[k] || []).length; }, 0);
      var ss = App.SERVER.spreadsheet;

      var html = App.kpis([
        { label: 'Active datasets', value: App.n0(App.DS_KEYS.length), note: 'Students, results, faculty, etc.' },
        { label: 'Total records', value: App.n0(totalRows), note: 'Rows in Google Sheets' },
        { label: 'Quality checks', value: totalIssues === 0 ? 'Clean' : App.n0(totalIssues) + ' issues', note: totalIssues === 0 ? 'All 5 checks passed' : 'Requires review', cls: totalIssues === 0 ? 'good' : 'bad' },
        { label: 'Data origin', value: 'Live', note: 'Google Sheets' + (ss ? ': ' + ss.name : ''), cls: 'good' }
      ]);
      html += '<div id="dh-stats">' + App.kpis([{ label: 'Added today', value: '…' }, { label: 'Added this month', value: '…' }, { label: 'Departments', value: '…' }, { label: 'Active user accounts', value: '…' }]) + '</div>';

      html += '<section class="panel"><div class="panel-h"><h2>Dataset inventory</h2><p>Row counts and last change for each sheet' +
        (ss ? ' · <a href="' + esc(ss.url) + '" target="_blank" rel="noopener noreferrer">Open spreadsheet</a>' : '') + '</p></div><div class="tbl"><table class="data"><thead><tr><th scope="col">Dataset</th><th class="r" scope="col">Rows</th><th scope="col">Sheet tab</th><th scope="col">Last updated</th><th scope="col">Required columns</th></tr></thead><tbody>';
      App.DS_KEYS.forEach(function (k) {
        var sp = App.SPEC[k], meta = (App.SERVER.meta && App.SERVER.meta[k]) || {}, rows = (App.DATA[k] || []).length;
        html += '<tr><td><b>' + esc(sp.label) + '</b> <span class="muted">(' + esc(k) + ')</span></td><td class="r num">' + App.n0(rows) + '</td><td><span class="badge real">' + esc(meta.sheet || k) + '</span></td><td class="muted">' + esc(meta.lastUpdated ? App.fmtTime(meta.lastUpdated) : (rows ? '–' : 'Empty')) + '</td><td class="muted">' + esc(sp.required.join(', ')) + '</td></tr>';
      });
      html += '</tbody></table></div></section>';

      html += '<section class="panel"><div class="panel-h"><h2>Recent activity</h2><p>Latest entries in the ActivityLog sheet</p></div><ul class="activity" id="dh-activity"><li class="muted"><span class="spinner sm" aria-hidden="true"></span> Loading…</li></ul></section>';

      html += '<section class="panel"><div class="panel-h"><h2>Quality checks</h2><p>' + (totalIssues === 0 ? 'All 5 validation rules passed with zero issues detected.' : totalIssues + ' issue(s) detected across datasets. Inspect offending rows below.') + '</p></div>';
      checks.forEach(function (chk) {
        var isOk = chk.count === 0;
        html += '<div class="check-card ' + (isOk ? 'passed' : 'flagged') + '">';
        html += '<div class="check-head"><h3>' + esc(chk.title) + '</h3><span class="chip ' + (isOk ? 'good' : 'bad') + '">' + (isOk ? 'Passed (0 issues)' : chk.count + ' issue' + (chk.count > 1 ? 's' : '') + ' flagged') + '</span></div>';
        html += '<p class="check-desc">' + esc(chk.desc) + '</p>';
        if (!isOk) {
          html += '<div class="offenders-tbl"><table><thead><tr>';
          chk.cols.forEach(function (col) { html += '<th scope="col">' + esc(col) + '</th>'; });
          html += '</tr></thead><tbody>';
          chk.offenders.forEach(function (off) { html += '<tr>' + chk.formatRow(off) + '</tr>'; });
          html += '</tbody></table>';
          if (chk.count > 5) html += '<p class="muted" style="margin-top:6px;font-size:0.82rem">Showing first 5 of ' + chk.count + ' offending rows.</p>';
          html += '</div>';
        }
        html += '</div>';
      });
      html += '</section>';
      return html;
    },
    after: function () { fillDataHealth(false); }
  };

  function fillDataHealth(force) {
    App.getDashboard(force).then(function (d) {
      var el = App.byId('dh-stats');
      if (!el) return;
      el.innerHTML = App.kpis([
        { label: 'Added today', value: App.n0(d.totals.addedToday), note: App.n0(d.totals.updatedToday) + ' updated today' },
        { label: 'Added this month', value: App.n0(d.totals.addedThisMonth), note: 'Across all sheets' },
        { label: 'Departments', value: App.n0(d.totals.departments), note: 'In the Departments sheet' },
        { label: 'Active user accounts', value: d.users ? App.n0(d.users.active) + ' / ' + App.n0(d.users.total) : '–', note: d.users && d.users.inactive ? App.n0(d.users.inactive) + ' inactive' : 'None inactive' }
      ]);
      var ul = App.byId('dh-activity');
      if (!ul) return;
      var acts = d.recentActivity || [];
      ul.innerHTML = acts.length ? acts.map(function (a) {
        return '<li><span class="muted">' + esc(App.fmtTime(a.timestamp)) + '</span> <b>' + esc(a.user) + '</b> ' + esc(a.action.replace(/_/g, ' ')) +
          (a.dataset ? ' <code>' + esc(a.dataset) + '</code>' : '') + (a.record_id ? ' <span class="muted">' + esc(a.record_id) + '</span>' : '') + '</li>';
      }).join('') : '<li class="muted">No activity recorded yet.</li>';
    }, function (err) {
      var el = App.byId('dh-stats');
      if (el) { el.innerHTML = errorBox(err, 'dh-retry'); App.byId('dh-retry').addEventListener('click', function () { fillDataHealth(true); }); }
      var ul = App.byId('dh-activity');
      if (ul) ul.innerHTML = '<li class="muted">Activity could not be loaded.</li>';
    });
  }

  // ------------------------------------------------------------------ upload data
  var uploadState = { mode: 'upsert', replaceOk: false, sampleConfirm: false };

  App.VIEWS.upload_data = {
    title: 'Upload data',
    sub: function () { return 'Import CSV exports into Google Sheets. Rows are validated and duplicates are prevented on the server.'; },
    html: function () {
      var html = '<div class="drop" id="drop"><b>Drop CSV files here</b><p>Name each file after its dataset, for example students.csv or placements.csv. Multiple files can be dropped simultaneously.</p></div>';
      html += '<section class="panel"><div class="panel-h"><h2>Import mode</h2><p>Applies to every file you upload on this page</p></div><div class="mode-list">' +
        modeOption('upsert', 'Add new rows and update matching ones', 'Recommended. Existing rows with the same key are updated; nothing is deleted.') +
        modeOption('insert', 'Add new rows only', 'Rows whose key already exists in the sheet are skipped and counted as duplicates.') +
        modeOption('replace', 'Replace every row', 'Deletes all existing rows of that dataset first. Use only for a full re-load.') +
        '</div>' +
        (uploadState.mode === 'replace' ? '<label class="msg err confirm-line"><input type="checkbox" id="imp-replace-ok"' + (uploadState.replaceOk ? ' checked' : '') + '> I understand that Replace permanently deletes every existing row in the dataset I upload.</label>' : '') +
        '</section>';
      App.DS_KEYS.forEach(function (k) {
        var sp = App.SPEC[k], meta = (App.SERVER.meta && App.SERVER.meta[k]) || {}, msg = App.S.msgs[k];
        var rows = (App.DATA[k] || []).length;
        html += '<section class="panel ds"><div><h3>' + esc(sp.label) + ' <span class="badge real">Sheet: ' + esc(meta.sheet || k) + '</span></h3>' +
          '<p class="muted" style="margin:4px 0 6px">' + esc(sp.hint) + ' ' + App.n0(rows) + ' rows in Google Sheets' + (meta.lastUpdated ? ', last changed ' + esc(App.fmtTime(meta.lastUpdated)) : '') + '. Matched by ' + esc(keyLabel(k) || 'key') + '.</p>' +
          '<p class="cols">Columns: ' + sp.cols.map(function (c) { return sp.required.indexOf(c) >= 0 ? '<b>' + c + '</b>' : c; }).join(', ') + ' (bold columns are required)</p></div>' +
          '<span class="file-btn btn ghost small">Upload ' + esc(k) + '.csv<input type="file" accept=".csv,text/csv" id="file-' + k + '" data-ds="' + k + '" aria-label="Upload ' + esc(sp.label) + ' CSV"></span>' +
          (msg ? '<div class="msg ' + msg.cls + '">' + esc(msg.text) + rowErrorList(msg.rowErrors) + '</div>' : '') + '</section>';
      });
      html += '<section class="panel"><div class="panel-h"><h2>Load built-in sample data</h2></div><p class="muted" style="margin-bottom:10px">Adds the seeded demonstration records (six departments, about 9,900 rows) to Google Sheets using "add new and update matching". Nothing is deleted, so it is safe to run again.</p>' +
        '<button type="button" class="btn ghost small" id="load-sample">Load sample data into Google Sheets</button> <span id="sample-confirm"></span></section>';
      return html;
    },
    after: function () {
      document.querySelectorAll('input[name="imp-mode"]').forEach(function (r) {
        r.addEventListener('change', function () { uploadState.mode = r.value; uploadState.replaceOk = false; App.render(); });
      });
      var ok = App.byId('imp-replace-ok');
      if (ok) ok.addEventListener('change', function () { uploadState.replaceOk = ok.checked; });

      function start(files, ds) {
        if (uploadState.mode === 'replace' && !uploadState.replaceOk) { App.toast('Tick the confirmation box before using Replace.', 'err'); return; }
        App.readFiles(files, ds, { mode: uploadState.mode });
      }
      document.querySelectorAll('input[type="file"][data-ds]').forEach(function (inp) {
        inp.addEventListener('change', function () { if (inp.files[0]) start([inp.files[0]], inp.getAttribute('data-ds')); });
      });
      var drop = App.byId('drop');
      if (drop) {
        ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
        ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
        drop.addEventListener('drop', function (e) { start(Array.prototype.slice.call(e.dataTransfer.files)); });
      }
      var sampleBtn = App.byId('load-sample');
      if (sampleBtn) sampleBtn.addEventListener('click', function () {
        var c = App.byId('sample-confirm');
        c.innerHTML = 'Add the sample records to Google Sheets? <button type="button" class="btn small" id="sample-yes">Yes, load</button> <button type="button" class="btn ghost small" id="sample-no">Cancel</button>';
        App.byId('sample-yes').addEventListener('click', loadSampleData);
        App.byId('sample-no').addEventListener('click', function () { c.innerHTML = ''; });
      });
    }
  };

  function modeOption(v, title, hint) {
    return '<label class="mode-opt"><input type="radio" name="imp-mode" value="' + v + '"' + (uploadState.mode === v ? ' checked' : '') + '><span><b>' + esc(title) + '</b><small>' + esc(hint) + '</small></span></label>';
  }

  function rowErrorList(list) {
    if (!list || !list.length) return '';
    return '<ul class="row-errors">' + list.slice(0, 5).map(function (r) {
      return '<li>Row ' + esc(r.row) + ': ' + esc(r.errors.map(function (e) { return e.message; }).join(' ')) + '</li>';
    }).join('') + (list.length > 5 ? '<li>… and ' + (list.length - 5) + ' more rows</li>' : '') + '</ul>';
  }

  function loadSampleData() {
    var sample = SampleData.generate(), keys = App.DS_KEYS.slice(), i = 0, failed = false;
    function next() {
      if (i >= keys.length) {
        return App.refreshAll('Updating dashboards from Google Sheets…').then(function () {
          if (!failed) App.toast('Sample data saved to Google Sheets.', 'ok');
        }, function () {});
      }
      var k = keys[i++];
      App.busy('Saving sample ' + App.SPEC[k].label.toLowerCase() + ' to Google Sheets (' + i + ' of ' + keys.length + ')…');
      return API.request('import', { dataset: k, rows: sample[k], mode: 'upsert', fileName: 'built-in sample (' + k + ')' }, { timeout: API.config.IMPORT_TIMEOUT_MS || 300000 })
        .then(function (r) { App.S.msgs[k] = { cls: 'ok', text: 'Sample ' + k + ': ' + App.n0(r.inserted) + ' added, ' + App.n0(r.updated) + ' updated, ' + App.n0(r.unchanged) + ' unchanged.' }; },
          function (err) { failed = true; App.S.msgs[k] = { cls: 'err', text: 'Sample ' + k + ': ' + err.message }; App.toast('Sample ' + k + ': ' + err.message, 'err'); })
        .then(next);
    }
    next();
  }

  // ------------------------------------------------------------------ manage records (CRUD)
  var LIST_COLS = {
    students: ['student_id', 'name', 'department', 'semester', 'attendance_pct', 'avg_marks', 'result'],
    faculty: ['faculty_id', 'name', 'department', 'designation', 'qualification', 'experience_years']
  };
  var rec = { ds: 'students', q: '', dept: '', sort: '', dir: 'asc', page: 0, pageSize: 20, data: null, error: null, loading: false, seq: 0, form: null, confirmDel: null };

  function listCols(ds) { return LIST_COLS[ds] || (schema(ds) ? schema(ds).cols : App.SPEC[ds].cols); }

  App.VIEWS.records = {
    title: 'Manage records',
    sub: function () { return 'Add, edit, delete and search individual records. Every change is written to Google Sheets immediately.'; },
    html: function () {
      if (!schema(rec.ds)) return App.empty('The record schema has not loaded. Use Refresh in the top bar.');
      var html = '<div class="tools">' +
        '<label for="rec-ds" class="muted" style="align-self:center">Dataset</label><select id="rec-ds">' + App.DS_KEYS.map(function (k) { return '<option value="' + k + '"' + (k === rec.ds ? ' selected' : '') + '>' + esc(App.SPEC[k].label) + '</option>'; }).join('') + '</select>' +
        '<input type="search" id="rec-q" placeholder="Search every column" aria-label="Search records" value="' + esc(rec.q) + '">' +
        '<select id="rec-dept" aria-label="Filter by department"><option value="">All departments</option>' + App.SERVER.departments.map(function (d) { return '<option value="' + esc(d.code) + '"' + (rec.dept === d.code ? ' selected' : '') + '>' + esc(d.code) + '</option>'; }).join('') + '</select>' +
        '<button type="button" class="btn small" id="rec-add">Add ' + esc(singular(rec.ds)) + '</button></div>';
      html += '<div id="rec-form"></div>';
      html += '<section class="panel"><div class="panel-h"><h2>' + esc(App.SPEC[rec.ds].label) + '</h2><p>Sheet: ' + esc(((App.SERVER.meta || {})[rec.ds] || {}).sheet || rec.ds) + ' · unique by ' + esc(keyLabel(rec.ds)) + '</p></div><div class="tbl" id="rec-table"></div></section>';
      return html;
    },
    after: function () {
      if (!schema(rec.ds)) return;
      App.byId('rec-ds').addEventListener('change', function (e) { rec.ds = e.target.value; rec.page = 0; rec.sort = ''; rec.form = null; rec.confirmDel = null; rec.data = null; App.render(); });
      var t = null;
      App.byId('rec-q').addEventListener('input', function (e) { clearTimeout(t); t = setTimeout(function () { rec.q = e.target.value; rec.page = 0; loadList(); }, 300); });
      App.byId('rec-dept').addEventListener('change', function (e) { rec.dept = e.target.value; rec.page = 0; loadList(); });
      App.byId('rec-add').addEventListener('click', function () { rec.form = { mode: 'create', values: rec.ds === 'students' ? { result: 'Awaited' } : {}, errors: {} }; drawForm(); });
      drawForm();
      if (rec.data && rec.data.dataset === rec.ds) drawTable();
      loadList();
    }
  };

  function singular(ds) { return { students: 'student', results: 'result', faculty: 'faculty member', admissions: 'admission year', placements: 'placement batch', attendance_history: 'attendance term' }[ds] || 'record'; }

  function loadList() {
    var my = ++rec.seq;
    rec.loading = true; rec.error = null;
    drawTable();
    API.request('list', { dataset: rec.ds, q: rec.q, filters: rec.dept ? { department: rec.dept } : {}, sort: rec.sort || undefined, dir: rec.dir, page: rec.page, pageSize: rec.pageSize })
      .then(function (res) { if (my !== rec.seq) return; rec.data = res; rec.page = res.page; },
        function (err) { if (my !== rec.seq) return; rec.error = err; })
      .then(function () { if (my !== rec.seq) return; rec.loading = false; drawTable(); });
  }

  function cellText(ds, f, v) {
    var rule = schema(ds).fields[f];
    if (v === '' || v == null) return '<span class="muted">–</span>';
    if (rule && (rule.type === 'number' || rule.type === 'int')) return esc(rule.type === 'number' ? App.n1(v) : String(v));
    return esc(v);
  }

  function drawTable() {
    var box = App.byId('rec-table');
    if (!box) return;
    var ds = rec.ds, cols = listCols(ds), sc = schema(ds), d = rec.data && rec.data.dataset === ds ? rec.data : null;
    var ncol = cols.length + 2;
    var t = '<table class="data"><thead><tr>' + cols.map(function (c) {
      var lab = (sc.fields[c] && sc.fields[c].label) || c;
      var aria = rec.sort === c ? (rec.dir === 'asc' ? 'ascending' : 'descending') : 'none';
      var right = sc.fields[c] && (sc.fields[c].type === 'number' || sc.fields[c].type === 'int');
      return '<th' + (right ? ' class="r"' : '') + ' scope="col"><button type="button" data-rsort="' + c + '" aria-sort="' + aria + '">' + esc(lab.replace(/ \(.*\)$/, '')) + '</button></th>';
    }).join('') + '<th scope="col"><button type="button" data-rsort="updated_at" aria-sort="' + (rec.sort === 'updated_at' ? (rec.dir === 'asc' ? 'ascending' : 'descending') : 'none') + '">Last updated</button></th><th scope="col" class="r">Actions</th></tr></thead><tbody>';
    if (rec.error) t += '<tr><td colspan="' + ncol + '">' + errorBox(rec.error, 'rec-retry') + '</td></tr>';
    else if (!d) t += loadingRow(ncol);
    else {
      if (rec.loading) t += loadingRow(ncol, 'Updating…');
      d.rows.forEach(function (r) {
        t += '<tr' + (rec.form && rec.form.id === r._id ? ' class="sel"' : '') + '>' + cols.map(function (c) {
          var rule = sc.fields[c];
          var right = rule && (rule.type === 'number' || rule.type === 'int');
          return '<td' + (right ? ' class="r num"' : '') + '>' + cellText(ds, c, r[c]) + '</td>';
        }).join('') + '<td class="muted">' + esc(App.fmtTime(r.updated_at)) + '</td><td class="r actions">';
        if (rec.confirmDel === r._id) {
          t += '<span class="confirm">Delete permanently? <button type="button" class="btn small danger" data-del-yes="' + esc(r._id) + '">Yes, delete</button> <button type="button" class="btn ghost small" data-del-no="1">Cancel</button></span>';
        } else {
          t += '<button type="button" class="btn ghost small" data-edit="' + esc(r._id) + '">Edit</button> <button type="button" class="btn ghost small" data-del="' + esc(r._id) + '">Delete</button>';
        }
        t += '</td></tr>';
      });
      if (!d.rows.length && !rec.loading) {
        t += '<tr><td colspan="' + ncol + '" class="muted">' + (rec.q || rec.dept ? 'No records match your search.' : 'This sheet has no records yet. Use "Add ' + esc(singular(ds)) + '" or import a CSV on the Upload data page.') + '</td></tr>';
      }
    }
    t += '</tbody></table>';
    if (d) t += App.pager(d.page, d.pages, d.total, d.total === 1 ? 'record' : 'records');
    box.innerHTML = t;

    var retry = App.byId('rec-retry');
    if (retry) retry.addEventListener('click', loadList);
    box.querySelectorAll('[data-rsort]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-rsort');
        if (rec.sort === k) rec.dir = rec.dir === 'asc' ? 'desc' : 'asc'; else { rec.sort = k; rec.dir = 'asc'; }
        rec.page = 0; loadList();
      });
    });
    box.querySelectorAll('[data-page]').forEach(function (b) {
      b.addEventListener('click', function () { rec.page += +b.getAttribute('data-page'); loadList(); });
    });
    box.querySelectorAll('[data-edit]').forEach(function (b) {
      b.addEventListener('click', function () { openEdit(b.getAttribute('data-edit'), b); });
    });
    box.querySelectorAll('[data-del]').forEach(function (b) {
      b.addEventListener('click', function () { rec.confirmDel = b.getAttribute('data-del'); drawTable(); });
    });
    box.querySelectorAll('[data-del-no]').forEach(function (b) { b.addEventListener('click', function () { rec.confirmDel = null; drawTable(); }); });
    box.querySelectorAll('[data-del-yes]').forEach(function (b) {
      b.addEventListener('click', function () { doDelete(b.getAttribute('data-del-yes'), b); });
    });
  }

  function openEdit(id, btn) {
    btn.disabled = true; btn.textContent = 'Opening…';
    API.request('get', { dataset: rec.ds, id: id }).then(function (r) {
      var values = {};
      schema(rec.ds).cols.forEach(function (c) { values[c] = r[c]; });
      rec.form = { mode: 'edit', id: id, values: values, updated_at: r.updated_at, errors: {} };
      drawForm(); drawTable();
      var f = App.byId('rec-form'); if (f && f.scrollIntoView) f.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, function (err) {
      App.toast(err.message, 'err');
      if (err.code === 'NOT_FOUND') loadList(); else { btn.disabled = false; btn.textContent = 'Edit'; }
    });
  }

  function doDelete(id, btn) {
    btn.disabled = true; btn.textContent = 'Deleting…';
    var ds = rec.ds;
    API.request('delete', { dataset: ds, id: id, confirm: true }).then(function () {
      App.applyRecord(ds, null, id);
      rec.confirmDel = null;
      if (rec.form && rec.form.id === id) { rec.form = null; drawForm(); }
      App.toast('Record deleted from Google Sheets.', 'ok');
      loadList();
    }, function (err) {
      rec.confirmDel = null;
      if (err.code === 'NOT_FOUND') { App.applyRecord(ds, null, id); App.toast('That record is no longer in Google Sheets (already deleted).', 'ok'); }
      else App.toast(err.code === 'NETWORK' || err.code === 'TIMEOUT' ? 'Could not confirm the delete. Check the list before trying again.' : err.message, 'err');
      loadList();
    });
  }

  /** Client-side checks mirror the server schema (the server re-validates everything). */
  function validateClient(ds, values) {
    var errs = {}, sc = schema(ds);
    sc.cols.forEach(function (f) {
      var rule = sc.fields[f], v = values[f], label = rule.label || f;
      var blank = v === '' || v == null;
      if (blank) { if (rule.req) errs[f] = label + ' is required.'; return; }
      if (rule.type === 'number' || rule.type === 'int') {
        var n = Number(v);
        if (isNaN(n)) errs[f] = label + ' must be a number.';
        else if (rule.type === 'int' && Math.floor(n) !== n) errs[f] = label + ' must be a whole number.';
        else if ((rule.min != null && n < rule.min) || (rule.max != null && n > rule.max)) errs[f] = label + ' must be between ' + rule.min + ' and ' + rule.max + '.';
      } else if (rule.type === 'term') {
        if (!/^(odd|even)\s*\d{4}$/i.test(String(v).trim())) errs[f] = label + ' must look like "Odd 2025".';
      } else if (rule.type === 'string') {
        var s = String(v).trim();
        if (s.length > (rule.maxLen || 200)) errs[f] = label + ' is too long.';
        else if (rule.pattern && !(new RegExp(rule.pattern)).test(s)) errs[f] = label + ' contains characters that are not allowed.';
      }
    });
    return errs;
  }

  function fieldInput(ds, f, v) {
    var rule = schema(ds).fields[f], id = 'rf-' + f, val = v == null ? '' : v;
    var attrs = ' id="' + id + '" name="' + f + '"' + (rule.req ? ' required aria-required="true"' : '') + ' aria-describedby="rfe-' + f + '"';
    if (rule.type === 'enum') {
      return '<select' + attrs + '>' + rule.values.map(function (o) { return '<option value="' + esc(o) + '"' + (String(val) === o ? ' selected' : '') + '>' + esc(o || '—') + '</option>'; }).join('') + '</select>';
    }
    if (rule.type === 'dept') {
      var depts = App.SERVER.departments.map(function (d) { return d.code; });
      if (val && depts.indexOf(val) < 0) depts.push(val);
      return '<select' + attrs + '><option value="">Select…</option>' + depts.map(function (c) { return '<option value="' + esc(c) + '"' + (val === c ? ' selected' : '') + '>' + esc(c + ' – ' + App.deptName(c)) + '</option>'; }).join('') + '</select>';
    }
    if (rule.type === 'number' || rule.type === 'int') {
      return '<input type="number" inputmode="decimal"' + attrs + ' step="' + (rule.type === 'int' ? '1' : 'any') + '"' + (rule.min != null ? ' min="' + rule.min + '"' : '') + (rule.max != null ? ' max="' + rule.max + '"' : '') + ' value="' + esc(val) + '">';
    }
    return '<input type="text"' + attrs + ' maxlength="' + (rule.maxLen || 200) + '" value="' + esc(val) + '"' + (rule.type === 'term' ? ' placeholder="Odd 2026"' : '') + '>';
  }

  function drawForm() {
    var box = App.byId('rec-form');
    if (!box) return;
    var f = rec.form;
    if (!f) { box.innerHTML = ''; return; }
    var ds = rec.ds, sc = schema(ds);
    var html = '<section class="panel rec-form"><div class="panel-h"><h2>' + (f.mode === 'create' ? 'Add ' : 'Edit ') + esc(singular(ds)) + '</h2><p>Fields marked * are required. Saved straight to the ' + esc(((App.SERVER.meta || {})[ds] || {}).sheet || ds) + ' sheet.</p></div>' +
      '<form id="rf" class="form-grid" novalidate>';
    sc.cols.forEach(function (c) {
      var rule = sc.fields[c], e = f.errors[c];
      html += '<div class="field' + (e ? ' has-err' : '') + '"><label for="rf-' + c + '">' + esc(rule.label || c) + (rule.req ? ' <span aria-hidden="true">*</span>' : '') + '</label>' + fieldInput(ds, c, f.values[c]) +
        '<span class="field-err" id="rfe-' + c + '">' + esc(e || '') + '</span></div>';
    });
    html += '</form><div class="settings-actions"><button type="submit" form="rf" class="btn" id="rf-save"' + (f.saving ? ' disabled' : '') + '>' + (f.saving ? 'Saving…' : (f.mode === 'create' ? 'Save to Google Sheets' : 'Save changes')) + '</button>' +
      '<button type="button" class="btn ghost" id="rf-cancel">Cancel</button><span id="rf-msg" class="' + (f.msgCls || '') + '" role="status">' + esc(f.msg || '') + '</span></div></section>';
    box.innerHTML = html;

    var form = App.byId('rf');
    form.addEventListener('input', function (e) { if (e.target.name) f.values[e.target.name] = e.target.value; });
    form.addEventListener('change', function (e) { if (e.target.name) f.values[e.target.name] = e.target.value; });
    form.addEventListener('submit', function (e) { e.preventDefault(); save(); });
    App.byId('rf-cancel').addEventListener('click', function () { rec.form = null; drawForm(); drawTable(); });
  }

  function save() {
    var f = rec.form, ds = rec.ds;
    if (!f || f.saving) return;
    var values = {};
    schema(ds).cols.forEach(function (c) { var el = App.byId('rf-' + c); values[c] = el ? el.value.trim() : ''; });
    f.values = values;
    f.errors = validateClient(ds, values);
    f.msg = ''; f.msgCls = '';
    if (Object.keys(f.errors).length) {
      f.msg = 'Please fix the highlighted fields.'; f.msgCls = 'err-text';
      drawForm();
      var first = App.byId('rf-' + Object.keys(f.errors)[0]); if (first) first.focus();
      return;
    }
    f.saving = true; drawForm();
    var call = f.mode === 'create'
      ? API.request('create', { dataset: ds, record: values })
      : API.request('update', { dataset: ds, id: f.id, record: values, expectedUpdatedAt: f.updated_at });
    function succeed(saved) {
      App.applyRecord(ds, saved);
      App.toast((f.mode === 'create' ? 'Added to ' : 'Updated in ') + 'Google Sheets: ' + keySummary(ds, saved) + '.', 'ok');
      rec.form = null;
      if (f.mode === 'create') { rec.sort = 'updated_at'; rec.dir = 'desc'; rec.page = 0; }
      drawForm(); loadList();
    }
    call.then(succeed, function (err) {
      // If the connection dropped after the server saved, the browser may re-send the request and
      // get DUPLICATE (create) or CONFLICT (update). When the stored record already equals what was
      // submitted, the first attempt succeeded: report success instead of a false error.
      if (err.code === 'CONFLICT' && err.details && err.details.current && sameValues(ds, values, err.details.current)) return succeed(err.details.current);
      if (f.mode === 'create' && err.code === 'DUPLICATE' && err.details && err.details.existingId) {
        return API.request('get', { dataset: ds, id: err.details.existingId }).then(function (cur) {
          if (sameValues(ds, values, cur)) succeed(cur); else fail(err);
        }, function () { fail(err); });
      }
      fail(err);
    });
    function fail(err) {
      f.saving = false;
      f.msgCls = 'err-text';
      if (err.code === 'VALIDATION' && Array.isArray(err.details)) {
        f.errors = {}; err.details.forEach(function (d) { f.errors[d.field] = d.message; });
        f.msg = err.message;
      } else if (err.code === 'CONFLICT' && err.details && err.details.current) {
        var cur = err.details.current;
        schema(ds).cols.forEach(function (c) { f.values[c] = cur[c]; });
        f.updated_at = cur.updated_at;
        f.msg = 'Someone else changed this record. The latest values are now shown; make your change again and save.';
      } else if (err.code === 'NETWORK' || err.code === 'TIMEOUT') {
        f.msg = 'Could not confirm whether this was saved. Check the list below before saving again.';
        loadList();
      } else f.msg = err.message;
      drawForm();
    }
  }

  function sameValues(ds, submitted, stored) {
    var sc = schema(ds);
    return sc.cols.every(function (c) {
      var a = submitted[c], b = stored[c], t = sc.fields[c].type;
      if ((a === '' || a == null) && (b === '' || b == null)) return true;
      if (t === 'number' || t === 'int') return Number(a) === Number(b);
      if (t === 'dept') return String(a).trim().toUpperCase() === String(b).trim().toUpperCase();
      return String(a).trim().replace(/\s+/g, ' ') === String(b);
    });
  }

  function keySummary(ds, r) {
    return schema(ds).key.map(function (k) { var p = k.split('|'); return r[p[0]] !== '' && r[p[0]] != null ? r[p[0]] : r[p[1]]; }).join(' · ');
  }

  // ------------------------------------------------------------------ users
  var userState = { form: { username: '', display_name: '', role: 'hod', department: '', password: '', active: true, existing: false }, list: null, error: null };

  App.VIEWS.users = {
    title: 'Users & Accounts',
    sub: function () { return 'Accounts in the Users sheet. Passwords are stored only as salted hashes and are never shown.'; },
    html: function () {
      var f = userState.form;
      var html = '<section class="panel"><div class="panel-h"><h2>Accounts</h2><p>Staff and any students with a personal password</p></div><div class="tbl" id="users-tbl"><table class="data"><tbody>' + loadingRow(1) + '</tbody></table></div></section>';
      html += '<section class="panel"><div class="panel-h"><h2>' + (f.existing ? 'Update account: ' + esc(f.username) : 'Add an account') + '</h2><p>' + (f.existing ? 'Leave password blank to keep the current one.' : 'New accounts need a password of at least 8 characters.') + '</p></div>' +
        '<form id="user-form" class="form-grid" novalidate>' +
        '<div class="field"><label for="uf-username">Username *</label><input id="uf-username" value="' + esc(f.username) + '"' + (f.existing ? ' readonly' : '') + ' autocomplete="off" maxlength="40"></div>' +
        '<div class="field"><label for="uf-name">Display name</label><input id="uf-name" value="' + esc(f.display_name) + '" maxlength="80"></div>' +
        '<div class="field"><label for="uf-role">Role *</label><select id="uf-role">' + ['admin', 'director', 'hod'].map(function (r) { return '<option value="' + r + '"' + (f.role === r ? ' selected' : '') + '>' + { admin: 'Administrator', director: 'Director', hod: 'Head of Department' }[r] + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="uf-dept">Department (HOD only)</label><select id="uf-dept"><option value="">—</option>' + App.SERVER.departments.map(function (d) { return '<option value="' + esc(d.code) + '"' + (f.department === d.code ? ' selected' : '') + '>' + esc(d.code) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="uf-pass">' + (f.existing ? 'New password' : 'Password *') + '</label><input id="uf-pass" type="password" autocomplete="new-password" minlength="8"></div>' +
        '<div class="field"><label for="uf-active">Status</label><select id="uf-active"><option value="1"' + (f.active ? ' selected' : '') + '>Active</option><option value="0"' + (!f.active ? ' selected' : '') + '>Inactive (cannot sign in)</option></select></div>' +
        '</form><div class="settings-actions"><button type="submit" form="user-form" class="btn" id="uf-save">Save account</button>' + (f.existing ? '<button type="button" class="btn ghost" id="uf-new">Add a different account</button>' : '') + '<span id="uf-msg" role="status"></span></div></section>';
      html += '<section class="panel"><div class="panel-h"><h2>Student sign-in</h2></div>' +
        '<p style="margin-bottom:8px">Students sign in with their <b>roll number</b> (the <code>student_id</code> column of the Students sheet) and the shared student password, unless they have set a personal one.</p>' +
        '<p class="muted" style="margin-bottom:12px">Each student only ever receives their own records from the server. Class and department averages are sent as totals, never as other students\' rows.</p>' +
        '<form id="stu-pw" class="form-grid" novalidate><div class="field"><label for="sp-new">New shared student password</label><input id="sp-new" type="password" autocomplete="new-password" minlength="8"></div>' +
        '<div class="field"><label for="sp-new2">Repeat password</label><input id="sp-new2" type="password" autocomplete="new-password" minlength="8"></div></form>' +
        '<div class="settings-actions"><button type="submit" form="stu-pw" class="btn ghost" id="sp-save">Change student password</button><span id="sp-msg" role="status"></span></div></section>';
      return html;
    },
    after: function () {
      loadUsers();
      App.byId('user-form').addEventListener('submit', function (e) { e.preventDefault(); saveUser(); });
      var nb = App.byId('uf-new');
      if (nb) nb.addEventListener('click', function () { userState.form = { username: '', display_name: '', role: 'hod', department: '', password: '', active: true, existing: false }; App.render(); });
      App.byId('stu-pw').addEventListener('submit', function (e) {
        e.preventDefault();
        var a = App.byId('sp-new').value, b = App.byId('sp-new2').value, msg = App.byId('sp-msg');
        if (a.length < 8) { msg.className = 'err-text'; msg.textContent = 'Use at least 8 characters.'; return; }
        if (a !== b) { msg.className = 'err-text'; msg.textContent = 'The two passwords do not match.'; return; }
        var btn = App.byId('sp-save'); btn.disabled = true; msg.className = ''; msg.textContent = 'Saving…';
        API.request('setStudentDefaultPassword', { password: a }).then(function () {
          App.byId('sp-new').value = ''; App.byId('sp-new2').value = '';
          msg.className = 'ok-text'; msg.textContent = 'Student password changed.'; App.toast('Shared student password changed.', 'ok');
        }, function (err) { msg.className = 'err-text'; msg.textContent = err.message; }).then(function () { btn.disabled = false; });
      });
    }
  };

  function loadUsers() {
    API.request('listUsers', {}).then(function (list) {
      var box = App.byId('users-tbl'); if (!box) return;
      var t = '<table class="data"><thead><tr><th scope="col">Username</th><th scope="col">Name</th><th scope="col">Role</th><th scope="col">Department</th><th scope="col">Status</th><th scope="col">Last sign-in</th><th scope="col" class="r">Actions</th></tr></thead><tbody>';
      list.forEach(function (u) {
        t += '<tr><td><code>' + esc(u.username) + '</code></td><td>' + esc(u.display_name || '') + '</td><td><b>' + esc(u.role) + '</b></td><td>' + esc(u.department || (u.student_id ? 'Student ' + u.student_id : 'All')) + '</td>' +
          '<td><span class="chip ' + (u.active ? 'good' : 'bad') + '">' + (u.active ? 'Active' : 'Inactive') + '</span></td><td class="muted">' + esc(u.last_login ? App.fmtTime(u.last_login) : 'Never') + '</td>' +
          '<td class="r">' + (u.role === 'student' ? '' : '<button type="button" class="btn ghost small" data-uedit="' + esc(u.username) + '">Edit</button>') + '</td></tr>';
      });
      if (!list.length) t += '<tr><td colspan="7" class="muted">No accounts yet.</td></tr>';
      box.innerHTML = t + '</tbody></table>';
      box.querySelectorAll('[data-uedit]').forEach(function (b) {
        b.addEventListener('click', function () {
          var u = list.filter(function (x) { return x.username === b.getAttribute('data-uedit'); })[0];
          userState.form = { username: u.username, display_name: u.display_name || '', role: u.role, department: u.department || '', password: '', active: u.active, existing: true };
          App.render();
        });
      });
    }, function (err) {
      var box = App.byId('users-tbl'); if (!box) return;
      box.innerHTML = errorBox(err, 'users-retry');
      App.byId('users-retry').addEventListener('click', loadUsers);
    });
  }

  function saveUser() {
    var f = userState.form, msg = App.byId('uf-msg'), btn = App.byId('uf-save');
    var payload = {
      username: App.byId('uf-username').value.trim().toLowerCase(), display_name: App.byId('uf-name').value.trim(),
      role: App.byId('uf-role').value, department: App.byId('uf-dept').value, active: App.byId('uf-active').value === '1'
    };
    var pw = App.byId('uf-pass').value;
    if (pw) payload.password = pw;
    var problem = !payload.username ? 'Username is required.' : (!f.existing && !pw) ? 'A password is required for a new account.' : (pw && pw.length < 8) ? 'Password must be at least 8 characters.' : (payload.role === 'hod' && !payload.department) ? 'Pick the department for this HOD.' : '';
    if (problem) { msg.className = 'err-text'; msg.textContent = problem; return; }
    btn.disabled = true; msg.className = ''; msg.textContent = 'Saving…';
    API.request('saveUser', payload).then(function (r) {
      App.toast('Account ' + r.username + ' saved to the Users sheet.', 'ok');
      userState.form = { username: '', display_name: '', role: 'hod', department: '', password: '', active: true, existing: false };
      App.render();
    }, function (err) { btn.disabled = false; msg.className = 'err-text'; msg.textContent = err.message; });
  }

  // ------------------------------------------------------------------ settings
  App.VIEWS.settings = {
    title: 'Settings',
    sub: function () { return 'Account requests, importing from another Google Sheet, and the thresholds applied for every user.'; },
    html: function () {
      var s = App.getSettings();
      var b = s.bands;

      var html = requestsPanelHtml() + sheetPanelHtml();
      html += '<form class="settings-form" id="settings-form" novalidate>';
      html += '<div class="settings-section"><h3>Academic requirements</h3>' +
        '<div class="settings-row"><label for="set-min-att">Minimum attendance (%)<span class="hint">Students below this threshold are marked at risk and may be barred from semester examinations.</span></label><input type="number" id="set-min-att" min="0" max="100" step="1" value="' + s.minAttendance + '" required></div>' +
        '<div class="settings-row"><label for="set-pass-mark">Examination pass mark<span class="hint">Minimum score out of 100 required to clear an individual subject paper.</span></label><input type="number" id="set-pass-mark" min="0" max="100" step="1" value="' + s.passMark + '" required></div>' +
        '</div>';

      html += '<div class="settings-section"><h3>Status warning bands</h3>' +
        '<p class="muted" style="font-size:0.85rem">Define danger (red) and warning (amber) boundaries. Values at or above warning are classified as good (green).</p>' +
        '<div class="settings-row"><label for="set-att-danger">Attendance danger threshold (%)<span class="hint">Attendance below this value is highlighted in red.</span></label><input type="number" id="set-att-danger" min="0" max="100" step="1" value="' + b.att[0] + '" required></div>' +
        '<div class="settings-row"><label for="set-att-warn">Attendance warning threshold (%)<span class="hint">Attendance below this value is highlighted in amber.</span></label><input type="number" id="set-att-warn" min="0" max="100" step="1" value="' + b.att[1] + '" required></div>' +
        '<div class="settings-row"><label for="set-pass-danger">Pass rate danger threshold (%)<span class="hint">Pass rates below this value trigger critical alert status.</span></label><input type="number" id="set-pass-danger" min="0" max="100" step="1" value="' + b.pass[0] + '" required></div>' +
        '<div class="settings-row"><label for="set-pass-warn">Pass rate warning threshold (%)<span class="hint">Pass rates below this value are marked warning.</span></label><input type="number" id="set-pass-warn" min="0" max="100" step="1" value="' + b.pass[1] + '" required></div>' +
        '<div class="settings-row"><label for="set-place-danger">Placement danger threshold (%)<span class="hint">Placement rates below this value are marked critical.</span></label><input type="number" id="set-place-danger" min="0" max="100" step="1" value="' + b.place[0] + '" required></div>' +
        '<div class="settings-row"><label for="set-place-warn">Placement warning threshold (%)<span class="hint">Placement rates below this value are marked warning.</span></label><input type="number" id="set-place-warn" min="0" max="100" step="1" value="' + b.place[1] + '" required></div>' +
        '</div>';

      html += '<div class="settings-actions">' +
        '<button type="submit" class="btn" id="set-save">Save settings</button>' +
        '<button type="button" class="btn ghost" id="set-reset">Reset to defaults</button>' +
        '<span id="set-msg" role="status" style="margin-left:12px;font-size:0.9rem"></span>' +
        '</div></form>';

      return html;
    },
    after: function () {
      loadRequests();
      bindSheetPanel();
      var form = App.byId('settings-form');
      if (!form) return;
      function num(id) { var v = App.byId(id).value; return v === '' ? NaN : parseFloat(v); }
      function busyButtons(on) { App.byId('set-save').disabled = on; App.byId('set-reset').disabled = on; }
      function fail(err) { busyButtons(false); var m = App.byId('set-msg'); if (m) m.innerHTML = '<span class="err-text">' + esc(err.message) + (Array.isArray(err.details) ? ' ' + esc(err.details.map(function (d) { return d.message; }).join(' ')) : '') + '</span>'; }

      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var cur = App.getSettings();
        var updated = {
          minAttendance: num('set-min-att'), passMark: num('set-pass-mark'),
          bands: { att: [num('set-att-danger'), num('set-att-warn')], pass: [num('set-pass-danger'), num('set-pass-warn')], place: [num('set-place-danger'), num('set-place-warn')], marks: cur.bands.marks.slice() }
        };
        var bad = [updated.minAttendance, updated.passMark].concat(updated.bands.att, updated.bands.pass, updated.bands.place).some(function (v) { return !App.isNum(v) || v < 0 || v > 100; });
        if (bad) { fail({ message: 'Every value must be a number from 0 to 100.' }); return; }
        var order = ['att', 'pass', 'place'].filter(function (k) { return updated.bands[k][0] > updated.bands[k][1]; });
        if (order.length) { fail({ message: 'Danger threshold must not be higher than warning threshold (' + order.join(', ') + ').' }); return; }
        busyButtons(true);
        App.byId('set-msg').textContent = 'Saving to Google Sheets…';
        App.saveSettings(updated).then(function () { App.toast('Settings saved. All modules updated.', 'ok'); }, fail);
      });

      App.byId('set-reset').addEventListener('click', function () {
        busyButtons(true);
        App.byId('set-msg').textContent = 'Restoring defaults…';
        App.saveSettings(null).then(function () { App.toast('Settings reset to defaults.', 'ok'); }, fail);
      });
    }
  };

  // ------------------------------------------------------------------ settings: account requests
  var ROLE_NAMES = { student: 'Student', hod: 'Head of Department', director: 'Director', admin: 'Administrator' };
  var reqState = { data: null, error: null, rejecting: null, choice: {}, msg: null };

  function requestsPanelHtml() {
    return '<section class="panel" id="req-panel"><div class="panel-h"><h2>Account requests<span class="count-pill" id="req-count" hidden></span></h2>' +
      '<p>From Create account on the sign-in page. Nobody can sign in until you approve.</p></div>' +
      '<div id="req-box"><p class="muted"><span class="spinner sm" aria-hidden="true"></span> Loading requests…</p></div></section>';
  }

  function loadRequests() {
    API.request('listAccountRequests', {}).then(function (d) { reqState.data = d; reqState.error = null; drawRequests(); },
      function (err) { reqState.error = err; drawRequests(); });
  }

  function drawRequests() {
    var box = App.byId('req-box'); if (!box) return;
    var count = App.byId('req-count');
    if (reqState.error) {
      box.innerHTML = errorBox(reqState.error, 'req-retry');
      App.byId('req-retry').addEventListener('click', function () { box.innerHTML = '<p class="muted">Loading requests…</p>'; loadRequests(); });
      return;
    }
    var d = reqState.data, pending = d.pending, html = '';
    if (count) { count.hidden = !pending.length; count.textContent = pending.length; count.setAttribute('aria-label', pending.length + ' waiting'); }
    if (reqState.msg) html += '<div class="msg ' + reqState.msg.cls + '" role="status">' + esc(reqState.msg.text) + '</div>';
    if (!pending.length) {
      html += '<p class="muted">No requests are waiting. New ones from the sign-in page appear here.</p>';
    } else {
      html += '<div class="tbl"><table class="data req-table"><thead><tr><th scope="col">Requested</th><th scope="col">Person</th><th scope="col">Asked for</th><th scope="col">Message</th><th scope="col">Approve as</th><th scope="col" class="r">Decision</th></tr></thead><tbody>';
      pending.forEach(function (r) {
        var c = reqState.choice[r.id] || (reqState.choice[r.id] = { role: r.role, department: r.department || '' });
        var deptSel = c.role === 'hod' ? '<select data-rdept="' + esc(r.id) + '" aria-label="Department for ' + esc(r.username) + '"><option value="">Department…</option>' +
          App.SERVER.departments.map(function (dp) { return '<option value="' + esc(dp.code) + '"' + (c.department === dp.code ? ' selected' : '') + '>' + esc(dp.code) + '</option>'; }).join('') + '</select>' : '';
        var actions = reqState.rejecting === r.id
          ? '<span>Reject this request?</span> <button type="button" class="btn small danger" data-rno="' + esc(r.id) + '">Yes, reject</button> <button type="button" class="btn ghost small" data-rcancel="1">Cancel</button>'
          : '<button type="button" class="btn small" data-rok="' + esc(r.id) + '">Approve</button> <button type="button" class="btn ghost small" data-rrej="' + esc(r.id) + '">Reject</button>';
        html += '<tr><td class="muted">' + esc(App.fmtTime(r.requested_at)) + '</td>' +
          '<td><b>' + esc(r.display_name) + '</b><br><code>' + esc(r.username) + '</code>' + (r.email ? '<br><a class="muted" href="mailto:' + esc(r.email) + '">' + esc(r.email) + '</a>' : '') + '</td>' +
          '<td>' + esc(r.roleLabel) + (r.department ? ' (' + esc(r.department) + ')' : '') + '</td>' +
          '<td class="req-note">' + (r.note ? esc(r.note) : '<span class="muted">—</span>') + '</td>' +
          '<td><select data-rrole="' + esc(r.id) + '" aria-label="Role for ' + esc(r.username) + '">' + ['student', 'hod', 'director', 'admin'].map(function (k) { return '<option value="' + k + '"' + (c.role === k ? ' selected' : '') + '>' + ROLE_NAMES[k] + '</option>'; }).join('') + '</select> ' + deptSel +
          (c.role === 'admin' ? '<div class="field-err">Full access to every record and setting.</div>' : '') + '</td>' +
          '<td class="r"><div class="req-actions">' + actions + '</div></td></tr>';
      });
      html += '</tbody></table></div>';
    }
    if (d.recent.length) {
      html += '<details class="settings-block"><summary>Recent decisions (' + d.recent.length + ')</summary><div class="tbl"><table class="data"><thead><tr><th scope="col">Person</th><th scope="col">Decision</th><th scope="col">By</th><th scope="col">When</th><th scope="col">Note</th></tr></thead><tbody>' +
        d.recent.map(function (r) {
          return '<tr><td>' + esc(r.display_name) + ' <code>' + esc(r.username) + '</code></td><td><span class="chip ' + (r.status === 'approved' ? 'good' : 'bad') + '">' + (r.status === 'approved' ? 'Approved' : 'Rejected') + '</span></td>' +
            '<td>' + esc(r.decided_by) + '</td><td class="muted">' + esc(App.fmtTime(r.decided_at)) + '</td><td class="muted">' + esc(r.decision_note || '') + '</td></tr>';
        }).join('') + '</tbody></table></div></details>';
    }
    box.innerHTML = html;

    box.querySelectorAll('[data-rrole]').forEach(function (sel) {
      sel.addEventListener('change', function () { reqState.choice[sel.getAttribute('data-rrole')].role = sel.value; drawRequests(); });
    });
    box.querySelectorAll('[data-rdept]').forEach(function (sel) {
      sel.addEventListener('change', function () { reqState.choice[sel.getAttribute('data-rdept')].department = sel.value; });
    });
    box.querySelectorAll('[data-rrej]').forEach(function (b) { b.addEventListener('click', function () { reqState.rejecting = b.getAttribute('data-rrej'); drawRequests(); }); });
    box.querySelectorAll('[data-rcancel]').forEach(function (b) { b.addEventListener('click', function () { reqState.rejecting = null; drawRequests(); }); });
    box.querySelectorAll('[data-rno]').forEach(function (b) { b.addEventListener('click', function () { decide(b.getAttribute('data-rno'), 'reject', b); }); });
    box.querySelectorAll('[data-rok]').forEach(function (b) { b.addEventListener('click', function () { decide(b.getAttribute('data-rok'), 'approve', b); }); });
  }

  function decide(id, decision, btn) {
    var r = reqState.data.pending.filter(function (x) { return x.id === id; })[0];
    var c = reqState.choice[id] || {};
    if (decision === 'approve' && c.role === 'hod' && !c.department) { reqState.msg = { cls: 'err', text: 'Choose the department before approving ' + r.username + ' as Head of Department.' }; drawRequests(); return; }
    App.byId('req-box').querySelectorAll('button, select').forEach(function (el) { el.disabled = true; });
    btn.textContent = decision === 'approve' ? 'Approving…' : 'Rejecting…';
    var payload = { id: id, decision: decision };
    if (decision === 'approve') { payload.role = c.role; if (c.role === 'hod') payload.department = c.department; }
    API.request('decideAccountRequest', payload).then(function (res) {
      reqState.rejecting = null; delete reqState.choice[id];
      reqState.msg = res.status === 'approved'
        ? { cls: 'ok', text: res.username + ' can now sign in as ' + ROLE_NAMES[res.role] + (res.department ? ' (' + res.department + ')' : '') + '.' }
        : { cls: 'ok', text: 'Request from ' + res.username + ' rejected. They cannot sign in.' };
      App.toast(reqState.msg.text, 'ok');
      loadRequests();
    }, function (err) {
      reqState.rejecting = null;
      var me = App.S.user && App.S.user.username;
      // A re-sent click after a lost response: the first attempt already saved this exact decision.
      if (err.code === 'CONFLICT' && err.details && err.details.decided_by === me && err.details.status === (decision === 'approve' ? 'approved' : 'rejected')) {
        reqState.msg = { cls: 'ok', text: 'Request from ' + r.username + ' is ' + err.details.status + '.' };
      } else {
        reqState.msg = { cls: 'err', text: err.message };
        App.toast(err.message, 'err');
      }
      loadRequests();
    });
  }

  // ------------------------------------------------------------------ settings: import from a Google Sheet link
  var sh = { url: '', info: null, tab: '', ds: '', mode: 'upsert', replaceOk: false, checking: false, importing: false, error: null, result: null };

  function sheetPanelHtml() {
    return '<section class="panel" id="sh-panel"><div class="panel-h"><h2>Import from a Google Sheet</h2><p>Copy rows from another Google Sheet into the dashboard database</p></div>' +
      '<p class="muted" style="margin-bottom:10px">Share the sheet with the Google account that deployed this app (Viewer is enough). Columns are matched by their heading, for example "Roll No" becomes Roll number, and every row is checked exactly like a CSV upload.</p>' +
      '<form id="sh-form" class="sheet-link-row" novalidate><div class="field"><label for="sh-url">Google Sheet link</label><input id="sh-url" type="url" inputmode="url" placeholder="https://docs.google.com/spreadsheets/d/…/edit" value="' + esc(sh.url) + '"></div>' +
      '<button class="btn ghost" type="submit" id="sh-check"' + (sh.checking ? ' disabled' : '') + '>' + (sh.checking ? 'Checking…' : 'Check link') + '</button></form>' +
      '<div id="sh-box"></div></section>';
  }

  function bindSheetPanel() {
    var form = App.byId('sh-form'); if (!form) return;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      sh.url = App.byId('sh-url').value.trim();
      if (!sh.url) { sh.error = { message: 'Paste the link of the Google Sheet first.' }; sh.info = null; drawSheet(); return; }
      sh.checking = true; sh.error = null; sh.info = null; sh.result = null;
      App.byId('sh-check').disabled = true; App.byId('sh-check').textContent = 'Checking…';
      drawSheet();
      API.request('inspectSheet', { url: sh.url }).then(function (info) {
        sh.info = info;
        var first = info.tabs.filter(function (t) { return t.suggested && t.rows; })[0] || info.tabs[0];
        sh.tab = first ? first.name : '';
        sh.ds = first && first.suggested ? first.suggested : App.DS_KEYS[0];
      }, function (err) { sh.error = err; }).then(function () {
        sh.checking = false;
        var b = App.byId('sh-check'); if (b) { b.disabled = false; b.textContent = 'Check link'; }
        drawSheet();
      });
    });
    drawSheet();
  }

  function currentTab() { return sh.info ? sh.info.tabs.filter(function (t) { return t.name === sh.tab; })[0] : null; }

  function drawSheet() {
    var box = App.byId('sh-box'); if (!box) return;
    var html = '';
    if (sh.checking) html = '<p class="muted"><span class="spinner sm" aria-hidden="true"></span> Opening the sheet…</p>';
    else if (sh.error) html = '<div class="msg err" role="alert">' + esc(sh.error.message) + (Array.isArray(sh.error.details) ? '' : '') + '</div>';
    if (sh.info && !sh.checking) {
      var t = currentTab(), m = t && sh.ds ? t.mappings[sh.ds] : null;
      html += '<p style="margin-bottom:10px">Sheet: <b>' + esc(sh.info.title) + '</b>' + (sh.info.moreTabs ? ' <span class="muted">(first ' + sh.info.tabs.length + ' tabs shown)</span>' : '') + '</p>';
      html += '<div class="form-grid"><div class="field"><label for="sh-tab">Tab to import</label><select id="sh-tab">' + sh.info.tabs.map(function (x) {
        return '<option value="' + esc(x.name) + '"' + (x.name === sh.tab ? ' selected' : '') + '>' + esc(x.name) + ' (' + App.n0(x.rows) + ' rows)</option>';
      }).join('') + '</select></div>' +
        '<div class="field"><label for="sh-ds">Add the rows to</label><select id="sh-ds">' + App.DS_KEYS.map(function (k) {
          return '<option value="' + k + '"' + (k === sh.ds ? ' selected' : '') + '>' + esc(App.SPEC[k].label) + (t && t.suggested === k ? ' (best match)' : '') + '</option>';
        }).join('') + '</select></div></div>';
      if (t && m) {
        html += '<p class="muted" style="font-size:.88rem">Columns that will be used:</p><ul class="map-list">' +
          (m.matched.length ? m.matched.map(function (x) { return '<li>' + esc(x.column) + ' → ' + esc(x.label) + '</li>'; }).join('') : '<li class="miss">No headings match ' + esc(App.SPEC[sh.ds].label) + '</li>') +
          m.missingRequired.map(function (x) { return '<li class="miss">Missing: ' + esc(x.label) + '</li>'; }).join('') +
          m.ignored.map(function (x) { return '<li class="skip" title="Not used">' + esc(x) + '</li>'; }).join('') + '</ul>';
        if (t.sample.length) {
          html += '<div class="sheet-preview"><table class="data"><caption class="sr-only">First rows of ' + esc(t.name) + '</caption><thead><tr>' + t.header.map(function (h) { return '<th scope="col">' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
            t.sample.map(function (r) { return '<tr>' + r.map(function (v) { return '<td>' + esc(v) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
        }
        html += '<div class="mode-list">' + shMode('upsert', 'Add new rows and update matching ones', 'Recommended. Rows with the same ' + (keyLabel(sh.ds) || 'key') + ' are updated; nothing is deleted.') +
          shMode('insert', 'Add new rows only', 'Rows whose key already exists are skipped.') +
          shMode('replace', 'Replace every row', 'Deletes all existing ' + App.SPEC[sh.ds].label.toLowerCase() + ' rows first.') + '</div>' +
          (sh.mode === 'replace' ? '<label class="msg err confirm-line"><input type="checkbox" id="sh-replace-ok"' + (sh.replaceOk ? ' checked' : '') + '> I understand that Replace permanently deletes every existing row in ' + esc(App.SPEC[sh.ds].label) + '.</label>' : '');
        var blocked = !t.rows ? 'This tab has no data rows.' : m.missingRequired.length ? 'Add the missing columns to the sheet, or choose another tab or dataset.' : '';
        html += '<div class="settings-actions"><button type="button" class="btn" id="sh-import"' + (blocked || sh.importing ? ' disabled' : '') + '>' +
          (sh.importing ? 'Importing…' : 'Import ' + App.n0(t.rows) + ' rows into ' + esc(App.SPEC[sh.ds].label)) + '</button>' +
          (blocked ? '<span class="muted">' + esc(blocked) + '</span>' : '') + '</div>';
      }
    }
    if (sh.result) html += '<div class="msg ' + sh.result.cls + '" role="status">' + esc(sh.result.text) + rowErrorList(sh.result.rowErrors) + '</div>';
    box.innerHTML = html;

    var tabSel = App.byId('sh-tab');
    if (tabSel) tabSel.addEventListener('change', function () { sh.tab = tabSel.value; var t = currentTab(); if (t && t.suggested) sh.ds = t.suggested; sh.result = null; drawSheet(); });
    var dsSel = App.byId('sh-ds');
    if (dsSel) dsSel.addEventListener('change', function () { sh.ds = dsSel.value; sh.replaceOk = false; sh.result = null; drawSheet(); });
    box.querySelectorAll('input[name="sh-mode"]').forEach(function (r) { r.addEventListener('change', function () { sh.mode = r.value; sh.replaceOk = false; drawSheet(); }); });
    var ok = App.byId('sh-replace-ok'); if (ok) ok.addEventListener('change', function () { sh.replaceOk = ok.checked; });
    var go = App.byId('sh-import'); if (go) go.addEventListener('click', runSheetImport);
  }

  function shMode(v, title, hint) {
    return '<label class="mode-opt"><input type="radio" name="sh-mode" value="' + v + '"' + (sh.mode === v ? ' checked' : '') + '><span><b>' + esc(title) + '</b><small>' + esc(hint) + '</small></span></label>';
  }

  function runSheetImport() {
    if (sh.mode === 'replace' && !sh.replaceOk) { App.toast('Tick the confirmation box before using Replace.', 'err'); return; }
    var ds = sh.ds, label = App.SPEC[ds].label;
    sh.importing = true; sh.result = null; drawSheet();
    App.busy('Copying rows from "' + sh.tab + '" into ' + label + '…');
    var payload = { url: sh.url, tab: sh.tab, dataset: ds, mode: sh.mode };
    if (sh.mode === 'replace') payload.confirm = ds;
    API.request('importSheet', payload, { timeout: API.config.IMPORT_TIMEOUT_MS || 300000 }).then(function (r) {
      sh.importing = false; sh.replaceOk = false;
      sh.result = { cls: r.skipped ? 'warn' : 'ok', rowErrors: r.rowErrors,
        text: label + ': ' + App.n0(r.inserted) + ' added, ' + App.n0(r.updated) + ' updated, ' + App.n0(r.unchanged) + ' unchanged' +
          (r.duplicates ? ', ' + App.n0(r.duplicates) + ' duplicates skipped' : '') + (r.skipped ? ', ' + App.n0(r.skipped) + ' rows skipped because of errors' : '') +
          (r.newDepartments && r.newDepartments.length ? '. New departments added: ' + r.newDepartments.join(', ') : '') + '. ' + App.n0(r.total) + ' rows in the sheet now.' };
      App.busy(false);
      return App.refreshAll('Updating dashboards from Google Sheets…').then(function () { App.toast('Imported into ' + label + '.', 'ok'); }, function () {});
    }, function (err) {
      sh.importing = false; App.busy(false);
      var again = (err.code === 'NETWORK' || err.code === 'TIMEOUT') && sh.mode !== 'replace' ? ' Some rows may already be saved; importing again matches them instead of adding copies.' : '';
      sh.result = { cls: 'err', text: err.message + again, rowErrors: err.details && err.details.rowErrors };
      App.toast(err.message, 'err');
      drawSheet();
    });
  }

  // ------------------------------------------------------------------ upload log
  var logState = { confirm: false };

  App.VIEWS.upload_log = {
    title: 'Upload log',
    sub: function () { return 'Every CSV import, from the UploadLog sheet.'; },
    html: function () {
      return '<section class="panel"><div class="panel-h"><h2>Upload audit log</h2><span id="log-actions"></span></div><div class="tbl" id="log-tbl"><table class="data"><tbody>' + loadingRow(1) + '</tbody></table></div></section>';
    },
    after: function () { loadLog(); }
  };

  function loadLog() {
    App.getUploadLog().then(function (log) {
      var box = App.byId('log-tbl'), act = App.byId('log-actions');
      if (!box) return;
      if (act) {
        act.innerHTML = !log.length ? '' : logState.confirm
          ? 'Clear the whole log? <button type="button" class="btn small danger" id="log-yes">Yes, clear</button> <button type="button" class="btn ghost small" id="log-no">Cancel</button>'
          : '<button type="button" class="btn ghost small" id="clear-log">Clear log</button>';
        var c = App.byId('clear-log'); if (c) c.addEventListener('click', function () { logState.confirm = true; loadLog(); });
        var n = App.byId('log-no'); if (n) n.addEventListener('click', function () { logState.confirm = false; loadLog(); });
        var y = App.byId('log-yes'); if (y) y.addEventListener('click', function () {
          y.disabled = true;
          App.clearUploadLog().then(function () { logState.confirm = false; App.toast('Upload log cleared.', 'ok'); loadLog(); }, function (err) { App.toast(err.message, 'err'); logState.confirm = false; loadLog(); });
        });
      }
      if (!log.length) { box.innerHTML = '<p class="muted">No imports have been recorded yet.</p>'; return; }
      var t = '<table class="data"><thead><tr><th scope="col">Time</th><th scope="col">User</th><th scope="col">File name</th><th scope="col">Dataset</th><th scope="col">Mode</th><th class="r" scope="col">Received</th><th class="r" scope="col">Added</th><th class="r" scope="col">Updated</th><th class="r" scope="col">Skipped</th><th class="r" scope="col">Duplicates</th></tr></thead><tbody>';
      log.forEach(function (e) {
        t += '<tr><td>' + esc(App.fmtTime(e.time)) + '</td><td>' + esc(e.user) + '</td><td><b>' + esc(e.file) + '</b></td><td><code>' + esc(e.dataset) + '</code></td><td>' + esc(e.mode) + '</td>' +
          '<td class="r num">' + App.n0(+e.received) + '</td><td class="r num">' + App.n0(+e.inserted) + '</td><td class="r num">' + App.n0(+e.updated) + '</td>' +
          '<td class="r num' + (+e.skipped ? ' flag' : '') + '">' + App.n0(+e.skipped) + '</td><td class="r num">' + App.n0(+e.duplicates) + '</td></tr>';
      });
      box.innerHTML = t + '</tbody></table>';
    }, function (err) {
      var box = App.byId('log-tbl'); if (!box) return;
      box.innerHTML = errorBox(err, 'log-retry');
      App.byId('log-retry').addEventListener('click', loadLog);
    });
  }

})(window);
