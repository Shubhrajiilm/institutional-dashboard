/**
 * Database.gs — thin data-access layer over Google Sheets.
 *
 * Rules:
 *   - Each sheet is read at most once per request (getDataRange().getValues()) and cached in REQ_.
 *   - Writes use one setValues() call per contiguous block (batch), never cell-by-cell loops.
 *   - Callers that write must hold the script lock (withLock_).
 *   - Strings that start with = + - @ are written with a leading apostrophe so Sheets stores
 *     them as text and never evaluates user input as a formula.
 */

let REQ_ = { tables: {}, sheets: {} };

function resetRequestCache_() { REQ_ = { tables: {}, sheets: {} }; }

function getSheet_(name) {
  if (REQ_.sheets[name]) return REQ_.sheets[name];
  let sh = getSpreadsheet_().getSheetByName(name);
  if (!sh && CONFIG.AUTO_CREATE_SHEETS.indexOf(name) >= 0) sh = createSystemSheet_(name);
  if (!sh) throw apiError_('NOT_CONFIGURED', 'Sheet "' + name + '" does not exist. Run setup() from the Apps Script editor.');
  REQ_.sheets[name] = sh;
  return sh;
}

/** Creates a missing system sheet with its header row; every column is stored as plain text. */
function createSystemSheet_(name) {
  const ss = getSpreadsheet_();
  const cols = CONFIG.SYSTEM_SHEET_COLS[name];
  let sh;
  try { sh = ss.insertSheet(name); } catch (e) { return ss.getSheetByName(name); } // created by a parallel request
  sh.getRange(1, 1, 1, cols.length).setValues([cols]);
  sh.setFrozenRows(1);
  sh.getRange(1, 1, 1, cols.length).setFontWeight('bold').setBackground('#1B2A4A').setFontColor('#FFFFFF');
  sh.getRange(2, 1, Math.max(sh.getMaxRows() - 1, 1), cols.length).setNumberFormat('@');
  return sh;
}

/**
 * Returns { sheet, header, rows } where rows = [{ obj, r }] (r = 1-based sheet row number).
 * Fully empty rows are skipped.
 */
function readTable_(name) {
  if (REQ_.tables[name]) return REQ_.tables[name];
  const sheet = getSheet_(name);
  const values = sheet.getDataRange().getValues();
  const header = (values[0] || []).map(function (h) { return String(h).trim(); });
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const arr = values[i];
    let empty = true;
    for (let c = 0; c < arr.length; c++) { if (arr[c] !== '' && arr[c] !== null) { empty = false; break; } }
    if (empty) continue;
    const obj = {};
    header.forEach(function (h, c) { if (h) obj[h] = normaliseCell_(arr[c]); });
    rows.push({ obj: obj, r: i + 1 });
  }
  const t = { sheet: sheet, header: header, rows: rows };
  REQ_.tables[name] = t;
  return t;
}

function invalidateTable_(name) { delete REQ_.tables[name]; }

function normaliseCell_(v) {
  if (v === null || v === undefined) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return isNaN(v.getTime()) ? '' : v.toISOString();
  return v;
}

function sanitizeCell_(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return isFinite(v) ? v : '';
  if (typeof v === 'boolean') return v;
  const s = String(v);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function objToRow_(header, obj) {
  return header.map(function (h) { return sanitizeCell_(obj[h]); });
}

/** Typed copy of a stored dataset row (numbers as numbers, blanks as ''). */
function typedRecord_(ds, obj) {
  const fields = DATASETS[ds].fields;
  const out = {};
  Object.keys(fields).forEach(function (f) {
    let v = obj[f];
    const t = fields[f].type;
    if (v === '' || v === null || v === undefined) { out[f] = ''; return; }
    if (t === 'number' || t === 'int') {
      const n = typeof v === 'number' ? v : parseFloat(String(v));
      out[f] = isNaN(n) ? '' : n;
    } else {
      out[f] = String(v);
    }
  });
  CONFIG.SYSTEM_COLS.forEach(function (c) { out[c] = obj[c] === undefined ? '' : String(obj[c]); });
  return out;
}

/** Typed rows for a dataset, memoised for the request. Treat the result as read-only. */
function datasetRows_(ds) {
  const t = readTable_(DATASETS[ds].sheet);
  if (!t.typed) t.typed = t.rows.map(function (row) { return typedRecord_(ds, row.obj); });
  return t.typed;
}

/** Header row only — appending must not read a whole (possibly large) log sheet. */
function headerOf_(name) {
  if (REQ_.tables[name]) return REQ_.tables[name].header;
  const sheet = getSheet_(name);
  return sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0].map(function (h) { return String(h).trim(); });
}

function appendObjects_(name, objs) {
  if (!objs.length) return;
  const sheet = getSheet_(name), header = headerOf_(name);
  const matrix = objs.map(function (o) { return objToRow_(header, o); });
  sheet.getRange(sheet.getLastRow() + 1, 1, matrix.length, header.length).setValues(matrix);
  invalidateTable_(name);
}

function updateRowAt_(name, rowNumber, obj) {
  const t = readTable_(name);
  t.sheet.getRange(rowNumber, 1, 1, t.header.length).setValues([objToRow_(t.header, obj)]);
  invalidateTable_(name);
}

function deleteRowAt_(name, rowNumber) {
  const t = readTable_(name);
  t.sheet.deleteRow(rowNumber);
  invalidateTable_(name);
}

/** Replace every data row of a sheet with objs in one batch write. */
function rewriteTable_(name, objs) {
  const t = readTable_(name);
  const sheet = t.sheet;
  const width = t.header.length;
  const last = sheet.getLastRow();
  if (last > 1) sheet.getRange(2, 1, last - 1, width).clearContent();
  if (objs.length) {
    const matrix = objs.map(function (o) { return objToRow_(t.header, o); });
    sheet.getRange(2, 1, matrix.length, width).setValues(matrix);
  }
  // Remove leftover blank rows beyond the data so the sheet stays tidy.
  const extra = last - (objs.length + 1);
  if (extra > 0) sheet.deleteRows(objs.length + 2, extra);
  invalidateTable_(name);
}

/** Natural-key string for duplicate detection. 'a|b' means "a if present, else b". */
function keyOf_(ds, obj) {
  return DATASETS[ds].key.map(function (k) {
    let v;
    if (k.indexOf('|') >= 0) {
      const parts = k.split('|');
      v = obj[parts[0]] !== '' && obj[parts[0]] != null ? obj[parts[0]] : obj[parts[1]];
    } else v = obj[k];
    return String(v == null ? '' : v).trim().toLowerCase();
  }).join('¦');
}

function findById_(ds, id) {
  const t = readTable_(DATASETS[ds].sheet), typed = datasetRows_(ds);
  for (let i = 0; i < t.rows.length; i++) {
    if (String(t.rows[i].obj._id) === String(id)) return { row: t.rows[i], record: typed[i] };
  }
  return null;
}

function findByKey_(ds, key, exceptId) {
  const typed = datasetRows_(ds);
  for (let i = 0; i < typed.length; i++) {
    if (keyOf_(ds, typed[i]) === key && String(typed[i]._id) !== String(exceptId || '')) return typed[i];
  }
  return null;
}

// ------------------------------------------------------------------ system tables

function readObjects_(sheetName) {
  return readTable_(sheetName).rows.map(function (r) { return r.obj; });
}

function logActivity_(user, action, dataset, recordId, details) {
  try {
    const name = CONFIG.SHEETS.activity_log;
    appendObjects_(name, [{
      _id: newId_('LOG'),
      timestamp: nowIso_(),
      user: user ? user.username : 'anonymous',
      role: user ? user.role : '',
      action: action,
      dataset: dataset || '',
      record_id: recordId || '',
      details: typeof details === 'string' ? details : JSON.stringify(details || {}).slice(0, 45000)
    }]);
    if (Math.random() < 0.05) trimSheet_(name, CONFIG.ACTIVITY_LOG_MAX_ROWS); // checked occasionally; cap is approximate
  } catch (e) {
    console.error('Activity log write failed: ' + e);
  }
}

/** Keep at most maxRows data rows by removing the oldest (top) rows. */
function trimSheet_(name, maxRows) {
  const sheet = getSheet_(name);
  const dataRows = sheet.getLastRow() - 1;
  if (dataRows > maxRows) {
    sheet.deleteRows(2, dataRows - maxRows);
    invalidateTable_(name);
  }
}
