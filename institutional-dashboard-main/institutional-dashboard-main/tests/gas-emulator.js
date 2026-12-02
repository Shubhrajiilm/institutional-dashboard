/*
 * gas-emulator.js — runs the real backend/*.gs files in Node against in-memory fakes of the
 * Apps Script services they use. Used by the automated tests and the local dev server.
 *
 * Fidelity notes (deliberately mimics Google Sheets behaviour that commonly breaks apps):
 *   - Cells in columns NOT formatted as plain text ('@') auto-convert: numeric strings → numbers,
 *     ISO date strings → Date objects.
 *   - A string written with a leading apostrophe is stored without it (as text).
 *   - A string starting with '=' and no apostrophe is treated as a FORMULA and counted in
 *     stats.formulaWrites (tests assert this stays 0 — formula-injection guard).
 *   - Range.setValues throws if the matrix shape does not match the range, like Apps Script.
 *   - LockService can be forced busy; CacheService honours TTLs.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

function createEmulator(opts) {
  opts = opts || {};
  const backendDir = opts.backendDir || path.join(__dirname, '..', 'backend');
  const persistFile = opts.persistFile || null;
  const stats = { formulaWrites: 0, setValuesCalls: 0, getValuesCalls: 0, lockBusy: 0, consoleErrors: [] };
  const control = { lockBusy: false };

  // ---------------------------------------------------------------- Sheets
  let sheetSeq = 1;
  function Sheet(name, cells, formats) {
    this._name = name; this._id = sheetSeq++;
    this._cells = cells || [];        // array of row arrays
    this._formats = formats || {};    // colIndex(1-based) -> '@'
  }
  Sheet.prototype.getName = function () { return this._name; };
  Sheet.prototype.getLastRow = function () {
    for (let r = this._cells.length - 1; r >= 0; r--) if ((this._cells[r] || []).some(nonEmpty)) return r + 1;
    return 0;
  };
  Sheet.prototype.getLastColumn = function () {
    let m = 0;
    this._cells.forEach(function (row) { for (let c = (row || []).length - 1; c >= 0; c--) if (nonEmpty(row[c])) { m = Math.max(m, c + 1); break; } });
    return m;
  };
  Sheet.prototype.getMaxRows = function () { return Math.max(1000, this._cells.length); };
  Sheet.prototype.getDataRange = function () { return new Range(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); };
  Sheet.prototype.getRange = function (r, c, nr, nc) {
    if (typeof r !== 'number' || typeof c !== 'number') throw new Error('getRange(A1) not supported by emulator');
    if (r < 1 || c < 1) throw new Error('Range out of bounds');
    return new Range(this, r, c, nr == null ? 1 : nr, nc == null ? 1 : nc);
  };
  Sheet.prototype.deleteRow = function (r) { this._cells.splice(r - 1, 1); };
  Sheet.prototype.deleteRows = function (r, n) {
    if (n < 1) throw new Error('deleteRows: count must be >= 1');
    this._cells.splice(r - 1, n);
  };
  Sheet.prototype.appendRow = function (arr) { this.getRange(this.getLastRow() + 1, 1, 1, arr.length).setValues([arr]); return this; };
  Sheet.prototype.setFrozenRows = function () { return this; };

  function nonEmpty(v) { return v !== '' && v !== null && v !== undefined; }

  function Range(sheet, r, c, nr, nc) { this.s = sheet; this.r = r; this.c = c; this.nr = nr; this.nc = nc; }
  Range.prototype.getValues = function () {
    stats.getValuesCalls++;
    const out = [];
    for (let i = 0; i < this.nr; i++) {
      const row = this.s._cells[this.r - 1 + i] || [];
      const o = [];
      for (let j = 0; j < this.nc; j++) {
        const v = row[this.c - 1 + j];
        o.push(v === undefined || v === null ? '' : (v instanceof Date ? new Date(v.getTime()) : v));
      }
      out.push(o);
    }
    return out;
  };
  Range.prototype.setValues = function (m) {
    stats.setValuesCalls++;
    if (!Array.isArray(m) || m.length !== this.nr) throw new Error('The number of rows in the data does not match the number of rows in the range. The data has ' + (m && m.length) + ' but the range has ' + this.nr + '.');
    for (let i = 0; i < m.length; i++) {
      if (!Array.isArray(m[i]) || m[i].length !== this.nc) throw new Error('The number of columns in the data does not match the number of columns in the range. The data has ' + (m[i] && m[i].length) + ' but the range has ' + this.nc + '.');
      const rr = this.r - 1 + i;
      while (this.s._cells.length <= rr) this.s._cells.push([]);
      for (let j = 0; j < this.nc; j++) this.s._cells[rr][this.c - 1 + j] = storeValue(this.s, this.c + j, m[i][j]);
    }
    return this;
  };
  Range.prototype.clearContent = function () {
    for (let i = 0; i < this.nr; i++) {
      const row = this.s._cells[this.r - 1 + i];
      if (!row) continue;
      for (let j = 0; j < this.nc; j++) row[this.c - 1 + j] = '';
    }
    return this;
  };
  Range.prototype.setNumberFormat = function (f) { for (let j = 0; j < this.nc; j++) this.s._formats[this.c + j] = f; return this; };
  ['setFontWeight', 'setBackground', 'setFontColor'].forEach(function (k) { Range.prototype[k] = function () { return this; }; });

  function storeValue(sheet, col, v) {
    if (v === null || v === undefined) return '';
    if (v instanceof Date) return v;
    if (typeof v !== 'string') return v;
    if (v.charAt(0) === "'") return v.slice(1);
    if (v.charAt(0) === '=') { stats.formulaWrites++; return '#FORMULA:' + v; }
    if (sheet._formats[col] === '@') return v;
    if (/^-?\d+(\.\d+)?$/.test(v) && v.length < 16) return parseFloat(v);
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(v)) return new Date(v);
    return v;
  }

  function makeSpreadsheet(id, name) {
    return {
      _sheets: [], _id: id, _name: name,
      getId: function () { return this._id; },
      getName: function () { return this._name; },
      getUrl: function () { return 'https://docs.google.com/spreadsheets/d/' + this._id + '/edit'; },
      getSheetByName: function (n) { return this._sheets.filter(function (s) { return s._name === n; })[0] || null; },
      getSheets: function () { return this._sheets.slice(); },
      insertSheet: function (n) { if (this.getSheetByName(n)) throw new Error('A sheet with the name "' + n + '" already exists.'); const s = new Sheet(n); this._sheets.push(s); return s; },
      deleteSheet: function (s) { this._sheets = this._sheets.filter(function (x) { return x !== s; }); }
    };
  }
  const ss = makeSpreadsheet('emulated-spreadsheet-id', opts.name || 'Institutional Dashboard DB (emulated)');
  ss._sheets.push(new Sheet('Sheet1'));

  // Other Google Sheets the "deploying account" can open (for import-from-link). Values are stored
  // as given (numbers, Dates, strings), like cells a person typed into Sheets.
  const external = {};
  function addSpreadsheet(id, name, tabs) {
    const x = makeSpreadsheet(id, name);
    Object.keys(tabs).forEach(function (t) { x._sheets.push(new Sheet(t, tabs[t].map(function (r) { return r.slice(); }))); });
    external[id] = x;
    return x;
  }

  // ---------------------------------------------------------------- other services
  const props = {};
  const cacheStore = new Map();
  let clock = opts.now || null; // optional fixed clock offset for TTL tests
  function now() { return clock ? clock() : Date.now(); }

  const services = {
    SpreadsheetApp: {
      getActiveSpreadsheet: function () { return ss; },
      openById: function (id) {
        if (id === ss._id) return ss;
        if (Object.prototype.hasOwnProperty.call(external, id)) return external[id];
        throw new Error('You do not have permission to access the requested document.');
      },
      flush: function () { persist(); }
    },
    PropertiesService: {
      getScriptProperties: function () {
        return {
          getProperty: function (k) { return Object.prototype.hasOwnProperty.call(props, k) ? props[k] : null; },
          setProperty: function (k, v) { props[k] = String(v); return this; },
          setProperties: function (o) { Object.keys(o).forEach(function (k) { props[k] = String(o[k]); }); return this; },
          deleteProperty: function (k) { delete props[k]; return this; }
        };
      }
    },
    CacheService: {
      getScriptCache: function () {
        return {
          get: function (k) { const e = cacheStore.get(k); if (!e) return null; if (e.exp < now()) { cacheStore.delete(k); return null; } return e.v; },
          put: function (k, v, ttl) { if (String(v).length > 100 * 1024) throw new Error('Argument too large: value'); cacheStore.set(k, { v: String(v), exp: now() + Math.min(ttl || 600, 21600) * 1000 }); },
          remove: function (k) { cacheStore.delete(k); }
        };
      }
    },
    LockService: {
      getScriptLock: function () {
        return {
          tryLock: function () { if (control.lockBusy) { stats.lockBusy++; return false; } return true; },
          waitLock: function () { if (control.lockBusy) throw new Error('Lock timeout'); },
          releaseLock: function () {}
        };
      }
    },
    Utilities: {
      getUuid: function () { return crypto.randomUUID(); },
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      computeDigest: function (alg, str) {
        const buf = crypto.createHash(alg).update(String(str), 'utf8').digest();
        return Array.from(buf).map(function (b) { return b > 127 ? b - 256 : b; }); // Apps Script returns signed bytes
      },
      base64Encode: function (data) {
        const buf = Array.isArray(data) ? Buffer.from(data.map(function (b) { return b & 255; })) : Buffer.from(String(data), 'utf8');
        return buf.toString('base64');
      },
      formatDate: function (d, tz, pattern) {
        const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
        const get = function (t) { return parts.filter(function (p) { return p.type === t; })[0].value; };
        if (pattern === 'yyyy-MM-dd') return get('year') + '-' + get('month') + '-' + get('day');
        if (pattern === 'yyyy-MM') return get('year') + '-' + get('month');
        if (pattern === 'Z') {
          const o = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' }).formatToParts(d).filter(function (p) { return p.type === 'timeZoneName'; })[0].value; // GMT+05:30
          const m = /GMT([+-])(\d{2}):(\d{2})/.exec(o);
          return m ? m[1] + m[2] + m[3] : '+0000';
        }
        throw new Error('formatDate pattern not emulated: ' + pattern);
      }
    },
    Session: { getScriptTimeZone: function () { return 'Asia/Kolkata'; } },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: function (s) {
        return { _c: s, _m: 'text/plain', setMimeType: function (m) { this._m = m; return this; }, getContent: function () { return this._c; }, getMimeType: function () { return this._m; } };
      }
    },
    console: {
      log: opts.quiet ? function () {} : console.log.bind(console),
      info: opts.quiet ? function () {} : console.info.bind(console),
      warn: console.warn.bind(console),
      error: function () { stats.consoleErrors.push(Array.prototype.join.call(arguments, ' ')); if (!opts.quiet) console.error.apply(console, arguments); }
    }
  };

  // ---------------------------------------------------------------- persistence
  function persist() {
    if (!persistFile) return;
    const dump = {
      props: props,
      sheets: ss._sheets.map(function (s) {
        return { name: s._name, formats: s._formats, cells: s._cells.map(function (row) { return (row || []).map(function (v) { return v instanceof Date ? { __d: v.toISOString() } : v; }); }) };
      })
    };
    fs.mkdirSync(path.dirname(persistFile), { recursive: true });
    fs.writeFileSync(persistFile + '.tmp', JSON.stringify(dump));
    fs.renameSync(persistFile + '.tmp', persistFile);
  }
  function restore() {
    if (!persistFile || !fs.existsSync(persistFile)) return false;
    const dump = JSON.parse(fs.readFileSync(persistFile, 'utf8'));
    Object.assign(props, dump.props);
    ss._sheets = dump.sheets.map(function (s) {
      return new Sheet(s.name, s.cells.map(function (row) { return row.map(function (v) { return v && typeof v === 'object' && v.__d ? new Date(v.__d) : v; }); }), s.formats);
    });
    return true;
  }
  const restored = restore();

  // ---------------------------------------------------------------- load backend code
  const context = vm.createContext(Object.assign({}, services));
  let files = fs.readdirSync(backendDir).filter(function (f) { return /\.gs$/.test(f); }).sort();
  if (opts.reverseFileOrder) files = files.reverse(); // Apps Script load order = file order in the editor
  files.forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(backendDir, f), 'utf8'), context, { filename: f });
  });

  function post(body) {
    const out = context.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body), type: 'text/plain' } });
    return JSON.parse(out.getContent());
  }
  function get(params) {
    return JSON.parse(context.doGet({ parameter: params || {} }).getContent());
  }

  return {
    context: context, ss: ss, stats: stats, control: control, props: props, cache: cacheStore, restored: restored, files: files,
    setup: function () { return context.setup(); },
    addSpreadsheet: addSpreadsheet,
    post: post, get: get,
    call: function (action, payload, token) { return post({ action: action, payload: payload || {}, token: token }); },
    persist: persist,
    setClock: function (fn) { clock = fn; },
    sheetValues: function (name) { const s = ss.getSheetByName(name); return s ? s.getDataRange().getValues() : null; }
  };
}

module.exports = { createEmulator: createEmulator };
