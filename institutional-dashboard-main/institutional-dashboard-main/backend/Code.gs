/**
 * Code.gs — Web App entry points and shared helpers.
 *
 * Transport contract (see docs/04-API-REFERENCE.md):
 *   GET  ?action=health                       → public health check
 *   POST body (Content-Type text/plain)       → {"action": "...", "token": "...", "payload": {...}}
 *
 * text/plain is deliberate: it keeps the browser request "simple" so no CORS preflight is sent,
 * which Apps Script Web Apps cannot answer. Tokens travel in the body, never in the URL.
 *
 * Every response is JSON:
 *   { ok: true,  data: ..., meta: { requestId, ms, version } }
 *   { ok: false, error: { code, message, details }, meta: {...} }
 * Apps Script cannot set HTTP status codes, so clients must check 'ok'.
 */

function doGet(e) {
  const started = Date.now();
  const action = (e && e.parameter && e.parameter.action) || 'health';
  try {
    if (action !== 'health') {
      throw apiError_('METHOD_NOT_ALLOWED', 'Only action=health is served over GET. Send other actions as POST.');
    }
    return jsonOut_({ ok: true, data: handleHealth_() }, started);
  } catch (err) {
    return jsonOut_(errorBody_(err), started);
  }
}

function doPost(e) {
  const started = Date.now();
  let body;
  try {
    const raw = e && e.postData && e.postData.contents;
    if (!raw) throw apiError_('BAD_REQUEST', 'Empty request body.');
    if (raw.length > 8 * 1024 * 1024) throw apiError_('PAYLOAD_TOO_LARGE', 'Request body is larger than 8 MB.');
    try { body = JSON.parse(raw); } catch (parseErr) { throw apiError_('BAD_REQUEST', 'Request body is not valid JSON.'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw apiError_('BAD_REQUEST', 'Request body must be a JSON object.');
    if (typeof body.action !== 'string' || !body.action) throw apiError_('BAD_REQUEST', 'Missing "action".');
    const data = routeRequest_(body.action, body.token, body.payload || {});
    return jsonOut_({ ok: true, data: data }, started);
  } catch (err) {
    return jsonOut_(errorBody_(err), started);
  }
}

// ------------------------------------------------------------------ helpers

function apiError_(code, message, details) {
  const err = new Error(message);
  err.apiCode = code;
  if (details) err.details = details;
  return err;
}

function errorBody_(err) {
  if (err && err.apiCode) {
    return { ok: false, error: { code: err.apiCode, message: err.message, details: err.details || null } };
  }
  // Unexpected errors: log full detail server-side, return a generic message.
  console.error('Unhandled error: ' + (err && err.stack ? err.stack : err));
  return { ok: false, error: { code: 'SERVER_ERROR', message: 'Unexpected server error. The administrator can see details in the Apps Script execution log.', details: null } };
}

function jsonOut_(obj, started) {
  obj.meta = { requestId: Utilities.getUuid().slice(0, 8), ms: Date.now() - started, version: CONFIG.VERSION };
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function nowIso_() { return new Date().toISOString(); }

function newId_(prefix) {
  return prefix + '-' + Date.now().toString(36) + '-' + Utilities.getUuid().replace(/-/g, '').slice(0, 6);
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(CONFIG.LOCK_WAIT_MS)) {
    throw apiError_('BUSY', 'The database is busy with another write. Nothing was saved; please try again.');
  }
  try {
    return fn();
  } finally {
    SpreadsheetApp.flush();
    lock.releaseLock();
  }
}
