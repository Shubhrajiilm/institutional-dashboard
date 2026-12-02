/**
 * Setup.gs — one-time database creation. Run setup() once from the Apps Script editor.
 *
 * setup() is safe to run again: it only creates missing sheets/columns and missing seed rows.
 * It never deletes or overwrites existing records.
 *
 * Seeded demo accounts (change these before real use — Admin Console → Users):
 *   admin / admin123, director / director123, hod.<dept> / hod123,
 *   students: roll number / student123 (default student password, stored as a hash in Script Properties)
 */

const SEED_DEPARTMENTS_ = [
  ['CSE', 'Computer Science & Engineering', 'B.Tech'],
  ['ECE', 'Electronics & Communication Engineering', 'B.Tech'],
  ['ME', 'Mechanical Engineering', 'B.Tech'],
  ['CE', 'Civil Engineering', 'B.Tech'],
  ['BBA', 'Business Administration (UG)', 'BBA'],
  ['MBA', 'Business Administration (PG)', 'MBA']
];

function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet() || getSpreadsheet_();
  const props = PropertiesService.getScriptProperties();
  props.setProperty(CONFIG.PROP_SPREADSHEET_ID, ss.getId());
  resetRequestCache_();

  const report = [];
  const layouts = {};
  DATASET_KEYS.forEach(function (k) { layouts[DATASETS[k].sheet] = { cols: datasetColumns_(k), textCols: textColumnsFor_(k) }; });
  Object.keys(CONFIG.SYSTEM_SHEET_COLS).forEach(function (name) {
    layouts[name] = { cols: CONFIG.SYSTEM_SHEET_COLS[name], textCols: CONFIG.SYSTEM_SHEET_COLS[name].filter(function (c) { return ['display_order', 'received', 'inserted', 'updated', 'skipped', 'duplicates'].indexOf(c) < 0; }) };
  });

  Object.keys(layouts).forEach(function (name) {
    let sh = ss.getSheetByName(name);
    const cols = layouts[name].cols;
    if (!sh) {
      sh = ss.insertSheet(name);
      report.push('Created sheet ' + name);
    }
    const width = Math.max(sh.getLastColumn(), 1);
    const header = sh.getLastRow() >= 1 ? sh.getRange(1, 1, 1, width).getValues()[0].map(String) : [];
    const missing = cols.filter(function (c) { return header.indexOf(c) < 0; });
    if (!header.filter(String).length) {
      sh.getRange(1, 1, 1, cols.length).setValues([cols]);
    } else if (missing.length) {
      sh.getRange(1, header.filter(String).length + 1, 1, missing.length).setValues([missing]);
      report.push(name + ': added columns ' + missing.join(', '));
    }
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), cols.length)).setFontWeight('bold').setBackground('#1B2A4A').setFontColor('#FFFFFF');
    // Plain-text format keeps IDs like 0123 and timestamps from being converted by Sheets.
    const finalHeader = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    layouts[name].textCols.forEach(function (c) {
      const idx = finalHeader.indexOf(c);
      if (idx >= 0) sh.getRange(2, idx + 1, Math.max(sh.getMaxRows() - 1, 1), 1).setNumberFormat('@');
    });
  });

  const blank = ss.getSheetByName('Sheet1');
  if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);

  resetRequestCache_();
  const now = nowIso_();

  // Departments
  const knownDepts = knownDepartments_();
  const newDepts = SEED_DEPARTMENTS_.filter(function (d) { return !knownDepts[d[0]]; })
    .map(function (d, i) { return { code: d[0], name: d[1], program: d[2], display_order: SEED_DEPARTMENTS_.indexOf(d) + 1, created_at: now, updated_at: now }; });
  appendObjects_(CONFIG.SHEETS.departments, newDepts);
  if (newDepts.length) report.push('Seeded ' + newDepts.length + ' departments');

  // Settings
  const haveSettings = {};
  readObjects_(CONFIG.SHEETS.settings).forEach(function (r) { haveSettings[r.key] = true; });
  const ds = CONFIG.DEFAULT_SETTINGS;
  const settingRows = [['minAttendance', ds.minAttendance], ['passMark', ds.passMark], ['bands', JSON.stringify(ds.bands)]]
    .filter(function (r) { return !haveSettings[r[0]]; })
    .map(function (r) { return { key: r[0], value: r[1], updated_at: now, updated_by: 'setup' }; });
  appendObjects_(CONFIG.SHEETS.settings, settingRows);
  if (settingRows.length) report.push('Seeded default settings');

  // Users
  const haveUsers = {};
  readObjects_(CONFIG.SHEETS.users).forEach(function (u) { haveUsers[String(u.username).toLowerCase()] = true; });
  const seedUsers = [['admin', 'Data Administrator', 'admin', '', 'admin123'], ['director', 'Director', 'director', '', 'director123']]
    .concat(SEED_DEPARTMENTS_.map(function (d) { return ['hod.' + d[0].toLowerCase(), 'Head of ' + d[0], 'hod', d[0], 'hod123']; }));
  const userRows = seedUsers.filter(function (u) { return !haveUsers[u[0]]; }).map(function (u) {
    const salt = makeSalt_();
    return { username: u[0], display_name: u[1], role: u[2], department: u[3], student_id: '', password_hash: makeHash_(u[4], salt), salt: salt, active: 'TRUE', last_login: '', created_at: now, updated_at: now };
  });
  appendObjects_(CONFIG.SHEETS.users, userRows);
  if (userRows.length) report.push('Seeded ' + userRows.length + ' demo user accounts (change their passwords)');

  if (!props.getProperty(CONFIG.PROP_STUDENT_PW_HASH)) {
    setStudentDefaultPassword_('student123');
    report.push('Set default student password to student123');
  }

  logActivity_({ username: 'setup', role: 'system' }, 'setup', '', '', { report: report });
  SpreadsheetApp.flush();
  const msg = 'Setup complete for "' + ss.getName() + '".\n' + (report.length ? report.join('\n') : 'Nothing to change — already set up.');
  console.log(msg);
  return msg;
}

function textColumnsFor_(ds) {
  const fields = DATASETS[ds].fields;
  return ['_id', 'created_at', 'updated_at', 'updated_by'].concat(Object.keys(fields).filter(function (f) {
    const t = fields[f].type;
    return t !== 'number' && t !== 'int';
  }));
}

/** Editor helper: change the shared student password. Run with the new password filled in. */
function changeStudentDefaultPassword() {
  const NEW_PASSWORD = ''; // fill in, run once, then clear this line
  if (!NEW_PASSWORD) throw new Error('Edit NEW_PASSWORD inside changeStudentDefaultPassword() first.');
  validatePasswordStrength_(NEW_PASSWORD);
  setStudentDefaultPassword_(NEW_PASSWORD);
  console.log('Student default password changed.');
}
