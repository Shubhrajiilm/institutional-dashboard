/**
 * Validation.gs — normalises and validates incoming records against DATASETS (Config.gs).
 *
 * validateRecord_(ds, raw, opts) → { value, errors }
 *   value   cleaned record (numbers parsed, enums canonicalised, departments upper-cased)
 *   errors  [{ field, message }] — empty when the record is valid
 *
 * opts.knownDepts   { CODE: true } — when opts.strictDept is true, unknown codes are rejected
 * opts.strictDept   reject departments not in the Departments sheet (forms); imports auto-register
 */

const CONTROL_CHARS_ = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function cleanString_(v) {
  return String(v == null ? '' : v).replace(CONTROL_CHARS_, '').replace(/\s+/g, ' ').trim();
}

function parseNumber_(v) {
  if (typeof v === 'number') return isFinite(v) ? v : NaN;
  const s = cleanString_(v).replace(/[%,₹\s]/g, '');
  if (s === '') return '';
  if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
  return parseFloat(s);
}

function canonicalEnum_(field, v) {
  const s = cleanString_(v);
  const l = s.toLowerCase();
  if (field === 'result') {
    if (!l) return 'Awaited';
    if (/pass/.test(l)) return 'Pass';
    if (/back|fail|atkt|reappear/.test(l)) return 'Backlog';
    if (/await|pending/.test(l)) return 'Awaited';
    return null;
  }
  if (field === 'placement_status') {
    if (!l) return '';
    if (/not\s*elig|inelig/.test(l)) return 'Not eligible';
    if (/opt|higher/.test(l)) return 'Opted out';
    if (/unplaced|not\s*placed/.test(l)) return 'Unplaced';
    if (/^placed$|^yes$|selected/.test(l)) return 'Placed';
    return null;
  }
  if (field === 'gender') {
    if (!l) return '';
    if (/^f/.test(l)) return 'F';
    if (/^m/.test(l)) return 'M';
    if (/^o/.test(l)) return 'Other';
    return null;
  }
  return null;
}

function validateRecord_(ds, raw, opts) {
  opts = opts || {};
  const spec = DATASETS[ds];
  if (!spec) throw apiError_('BAD_REQUEST', 'Unknown dataset "' + ds + '".');
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { value: null, errors: [{ field: '_', message: 'Record must be an object.' }] };
  }
  const errors = [];
  const value = {};

  Object.keys(spec.fields).forEach(function (f) {
    const rule = spec.fields[f];
    const label = rule.label || f;
    let v = raw[f];
    if (v === undefined || v === null) v = '';

    if (rule.type === 'number' || rule.type === 'int') {
      const n = parseNumber_(v);
      if (n === '') { value[f] = ''; }
      else if (isNaN(n)) { errors.push({ field: f, message: label + ' must be a number.' }); value[f] = ''; }
      else if (rule.type === 'int' && Math.floor(n) !== n) { errors.push({ field: f, message: label + ' must be a whole number.' }); value[f] = n; }
      else if ((rule.min != null && n < rule.min) || (rule.max != null && n > rule.max)) {
        errors.push({ field: f, message: label + ' must be between ' + rule.min + ' and ' + rule.max + '.' }); value[f] = n;
      } else value[f] = Math.round(n * 100) / 100;
    } else if (rule.type === 'enum') {
      const c = canonicalEnum_(f, v);
      if (c === null) { errors.push({ field: f, message: label + ' must be one of: ' + rule.values.filter(String).join(', ') + '.' }); value[f] = cleanString_(v); }
      else value[f] = c;
    } else if (rule.type === 'dept') {
      const d = cleanString_(v).toUpperCase();
      value[f] = d;
      if (d && !/^[A-Z][A-Z0-9&]{0,11}$/.test(d)) errors.push({ field: f, message: label + ' must be a short code such as CSE (letters/digits, up to 12).' });
      else if (d && opts.strictDept && opts.knownDepts && !opts.knownDepts[d]) errors.push({ field: f, message: 'Unknown department "' + d + '". Add it to the Departments sheet first.' });
    } else if (rule.type === 'term') {
      const m = /^(odd|even)\s*(\d{4})$/i.exec(cleanString_(v));
      if (cleanString_(v) === '') value[f] = '';
      else if (!m) { errors.push({ field: f, message: label + ' must look like "Odd 2025" or "Even 2026".' }); value[f] = cleanString_(v); }
      else value[f] = (m[1].toLowerCase() === 'odd' ? 'Odd ' : 'Even ') + m[2];
    } else {
      const s = cleanString_(v);
      const max = rule.maxLen || CONFIG.MAX_STRING_LENGTH;
      value[f] = s;
      if (s.length > max) errors.push({ field: f, message: label + ' must be at most ' + max + ' characters.' });
      else if (s && rule.pattern && !(new RegExp(rule.pattern)).test(s)) errors.push({ field: f, message: label + ' contains characters that are not allowed.' });
    }

    if (rule.req && (value[f] === '' || value[f] == null) && !errors.some(function (e) { return e.field === f; })) {
      errors.push({ field: f, message: label + ' is required.' });
    }
  });

  crossFieldRules_(ds, value, errors);
  return { value: value, errors: errors };
}

function crossFieldRules_(ds, v, errors) {
  function isNum(x) { return typeof x === 'number' && !isNaN(x); }
  if (ds === 'placements') {
    if (isNum(v.placed) && isNum(v.eligible) && v.placed > v.eligible) errors.push({ field: 'placed', message: 'Placed cannot be more than eligible.' });
    if (isNum(v.avg_package_lpa) && isNum(v.highest_package_lpa) && v.highest_package_lpa < v.avg_package_lpa) errors.push({ field: 'highest_package_lpa', message: 'Highest package cannot be lower than the average package.' });
  }
  if (ds === 'admissions') {
    if (isNum(v.applications) && isNum(v.admitted) && v.applications > 0 && v.admitted > v.applications) errors.push({ field: 'admitted', message: 'Admitted cannot be more than applications.' });
  }
  if (ds === 'students') {
    if (v.placement_status !== 'Placed' && (v.company || isNum(v.package_lpa))) errors.push({ field: 'placement_status', message: 'Company and package can only be filled in when placement status is Placed.' });
  }
}

function validateSettings_(s) {
  const errors = [];
  function num(path, v) {
    if (typeof v !== 'number' || isNaN(v) || v < 0 || v > 100) errors.push({ field: path, message: path + ' must be a number from 0 to 100.' });
  }
  if (!s || typeof s !== 'object') throw apiError_('VALIDATION', 'Settings must be an object.');
  num('minAttendance', s.minAttendance);
  num('passMark', s.passMark);
  const bands = s.bands || {};
  ['att', 'pass', 'place', 'marks'].forEach(function (k) {
    const b = bands[k];
    if (!Array.isArray(b) || b.length !== 2) { errors.push({ field: 'bands.' + k, message: 'bands.' + k + ' must be [danger, warning].' }); return; }
    num('bands.' + k + '[0]', b[0]); num('bands.' + k + '[1]', b[1]);
    if (b[0] > b[1]) errors.push({ field: 'bands.' + k, message: 'Danger threshold for ' + k + ' must not be higher than the warning threshold.' });
  });
  if (errors.length) throw apiError_('VALIDATION', 'Settings are not valid.', errors);
  return {
    minAttendance: s.minAttendance, passMark: s.passMark,
    bands: { att: bands.att.slice(), pass: bands.pass.slice(), place: bands.place.slice(), marks: bands.marks.slice() }
  };
}

function requireString_(payload, field, maxLen) {
  const v = payload ? payload[field] : undefined;
  if (typeof v !== 'string' || !v.trim()) throw apiError_('BAD_REQUEST', 'Missing "' + field + '".');
  if (v.length > (maxLen || 200)) throw apiError_('BAD_REQUEST', '"' + field + '" is too long.');
  return v.trim();
}

function requireDataset_(payload) {
  const ds = requireString_(payload, 'dataset', 40);
  if (!DATASETS[ds]) throw apiError_('BAD_REQUEST', 'Unknown dataset "' + ds + '". Expected one of: ' + DATASET_KEYS.join(', ') + '.');
  return ds;
}
