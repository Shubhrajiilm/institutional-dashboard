/*
 * dev-server.js — local stand-in for the deployed Apps Script Web App, for development and QA.
 *
 *   node tests/dev-server.js            API on http://127.0.0.1:8787/exec, frontend on http://127.0.0.1:8080
 *
 * Behaves like script.google.com:
 *   - POST /exec answers 302 → GET /echo?id=… which returns the JSON (fetch follows it)
 *   - Access-Control-Allow-Origin: * on responses; OPTIONS (CORS preflight) is refused, so a
 *     frontend that accidentally sends a preflight fails here exactly as it would against Google.
 * Test hooks (emulator only, never part of the real backend):
 *   POST /__control {"failNext": n}       next n API calls fail before reaching the backend (socket destroyed)
 *   POST /__control {"dropAfterNext": n}  next n POSTs are processed and saved, then the response is lost
 *   POST /__control {"lockBusy": true|false}
 *   POST /__control {"latencyMs": n}
 *   POST /__control {"deleteUsers": ["name", …]}   remove test accounts (no delete-user action exists in the API)
 * Storage persists in tests/.data/db.json so data survives restarts.
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createEmulator } = require('./gas-emulator.js');

const API_PORT = +process.env.API_PORT || 8787;
const WEB_PORT = +process.env.WEB_PORT || 8080;
const ROOT = path.join(__dirname, '..', 'frontend');
const DB = process.env.DB_FILE || path.join(__dirname, '.data', 'db.json');

// LIVE_API_URL=https://script.google.com/.../exec serves the frontend against a real deployment (no emulator).
const LIVE = process.env.LIVE_API_URL || '';
const em = LIVE ? null : createEmulator({ quiet: true, persistFile: DB });
if (em && !em.restored) { console.log(em.setup()); em.persist(); }
else if (em) console.log('Restored database from ' + DB);

// A second Google Sheet the emulated "deploying account" can open, for Settings → Import from a Google Sheet.
// Link: https://docs.google.com/spreadsheets/d/1ZZtestExternalSheetForImportAbCdEf012345/edit
const FIXTURE_SHEET_ID = '1ZZtestExternalSheetForImportAbCdEf012345';
if (em) em.addSpreadsheet(FIXTURE_SHEET_ID, 'Admissions office export', {
  '2027 intake': [
    ['Roll No', 'Student Name', 'Dept', 'Semester', 'Attendance %', 'Average marks', 'Result', 'Hostel'],
    ['ZZT2700001', 'Asha Test', 'CSE', 1, 88, 71.5, 'Pass', 'A'],
    ['ZZT2700002', 'Ravi Test', 'ece', 1, 79, 64, 'pass', 'B'],
    ['', '', '', '', '', '', '', ''],
    ['ZZT2700003', 'Bad Row', 'ME', 1, 140, 50, 'Pass', ''],
    ['ZZT2700004', 'Neha Test', 'CSE', 2, 91, 80, 'Awaited', 'C']
  ],
  'Faculty list': [
    ['Faculty ID', 'Name', 'Department', 'Designation', 'Experience'],
    ['ZZTF001', 'Dr. Test One', 'CSE', 'Professor', 12]
  ],
  'Notes': [['Anything'], ['not a dataset']]
});

const pending = new Map();
const ctl = { failNext: 0, dropAfterNext: 0, latencyMs: 0 };
const log = [];

function cors(res) { res.setHeader('Access-Control-Allow-Origin', '*'); }

const api = http.createServer(function (req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (req.method === 'OPTIONS') { res.writeHead(405); res.end(); log.push({ t: Date.now(), m: 'OPTIONS', note: 'preflight refused' }); return; }

  if (url.pathname === '/__control' && req.method === 'POST') {
    return readBody(req, function (b) {
      const c = JSON.parse(b || '{}');
      if ('failNext' in c) ctl.failNext = c.failNext;
      if ('latencyMs' in c) ctl.latencyMs = c.latencyMs;
      if ('dropAfterNext' in c) ctl.dropAfterNext = c.dropAfterNext;
      if ('lockBusy' in c) em.control.lockBusy = !!c.lockBusy;
      if (Array.isArray(c.deleteUsers)) { // test clean-up only: remove test accounts from the Users sheet
        const sh = em.ss.getSheetByName('Users'), v = sh.getDataRange().getValues();
        for (let i = v.length - 1; i > 0; i--) if (c.deleteUsers.indexOf(String(v[i][0])) >= 0) sh.deleteRow(i + 1);
        em.persist();
      }
      cors(res); res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ctl: ctl, lockBusy: em.control.lockBusy, preflights: log.filter(function (l) { return l.m === 'OPTIONS'; }).length, stats: em.stats }));
    });
  }

  if (url.pathname === '/echo' && req.method === 'GET') {
    const body = pending.get(url.searchParams.get('id'));
    pending.delete(url.searchParams.get('id'));
    cors(res);
    if (!body) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(body); return;
  }

  if (url.pathname !== '/exec') { res.writeHead(404); res.end(); return; }

  if (ctl.failNext > 0) { ctl.failNext--; req.socket.destroy(); return; }

  setTimeout(function () {
    if (req.method === 'GET') {
      const params = {}; url.searchParams.forEach(function (v, k) { params[k] = v; });
      const out = em.context.doGet({ parameter: params }).getContent();
      cors(res); res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(out); return;
    }
    if (req.method === 'POST') {
      readBody(req, function (b) {
        const ct = req.headers['content-type'] || '';
        log.push({ t: Date.now(), m: 'POST', ct: ct, len: b.length });
        const out = em.context.doPost({ postData: { contents: b, type: ct } }).getContent();
        em.persist();
        if (ctl.dropAfterNext > 0) { ctl.dropAfterNext--; req.socket.destroy(); return; }
        const id = crypto.randomUUID();
        pending.set(id, out);
        cors(res); res.writeHead(302, { Location: 'http://127.0.0.1:' + API_PORT + '/echo?id=' + id }); res.end();
      });
      return;
    }
    res.writeHead(405); res.end();
  }, ctl.latencyMs);
});

function readBody(req, cb) { const chunks = []; req.on('data', function (c) { chunks.push(c); }); req.on('end', function () { cb(Buffer.concat(chunks).toString('utf8')); }); }

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };
const web = http.createServer(function (req, res) {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('Not found'); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  if (p === '/js/config.js' && !process.env.KEEP_CONFIG) {
    // Point the untouched frontend at this emulator without editing the shipped config file.
    res.end(fs.readFileSync(file, 'utf8').replace(/API_URL: '[^']*'/, "API_URL: '" + (LIVE || 'http://127.0.0.1:' + API_PORT + '/exec') + "'"));
    return;
  }
  fs.createReadStream(file).pipe(res);
});

if (!LIVE) api.listen(API_PORT, '127.0.0.1', function () { console.log('Emulated Apps Script API  http://127.0.0.1:' + API_PORT + '/exec'); });
else console.log('Using LIVE API ' + LIVE);
web.listen(WEB_PORT, '127.0.0.1', function () { console.log('Frontend                  http://127.0.0.1:' + WEB_PORT + '/'); });
