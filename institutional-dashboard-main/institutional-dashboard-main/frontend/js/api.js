/*
 * API service layer — every call to the Google Apps Script backend goes through here.
 *
 *   API.request(action, payload, { retries, timeout }) → Promise<data>  (rejects with ApiError)
 *   API.health()                                     → Promise<health>
 *
 * Requests are POSTed as text/plain JSON so the browser sends a "simple" CORS request
 * (Apps Script cannot answer a preflight). The session token goes in the body, never the URL.
 *
 * Retry policy: read-only actions retry twice on network errors/timeouts; any action retries on
 * BUSY (the server guarantees nothing was written). Writes are never blindly re-sent after a
 * network error, because the first attempt may have been saved.
 */
(function (root) {
  'use strict';

  var cfg = root.APP_CONFIG || {};
  var TOKEN_KEY = 'iaed.token.v1';
  var READ_ACTIONS = { health: 1, me: 1, bootstrap: 1, dataset: 1, list: 1, get: 1, search: 1, dashboard: 1, getSettings: 1, departments: 1, uploadLog: 1, activity: 1, listUsers: 1, signupOptions: 1, listAccountRequests: 1, inspectSheet: 1 };
  var authLost = null;

  function ApiError(code, message, details) {
    var e = new Error(message);
    e.name = 'ApiError'; e.code = code; e.details = details || null;
    e.retryable = code === 'NETWORK' || code === 'TIMEOUT' || code === 'BUSY';
    return e;
  }

  function store() { try { return root.sessionStorage; } catch (e) { return null; } }
  function getToken() { var s = store(); try { return s ? s.getItem(TOKEN_KEY) : null; } catch (e) { return null; } }
  function setToken(t) { var s = store(); try { if (s) { if (t) s.setItem(TOKEN_KEY, t); else s.removeItem(TOKEN_KEY); } } catch (e) { /* ignore */ } }

  function configured() { return typeof cfg.API_URL === 'string' && /^https?:\/\//.test(cfg.API_URL); }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function fetchJson(url, init, timeout) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeout) : null;
    if (ctrl) init.signal = ctrl.signal;
    return fetch(url, init).then(function (res) {
      if (timer) clearTimeout(timer);
      if (!res.ok) throw ApiError('HTTP_' + res.status, 'The server answered with HTTP ' + res.status + '. Check that the Web App is deployed with access "Anyone".');
      return res.text().then(function (txt) {
        try { return JSON.parse(txt); } catch (e) {
          // Apps Script returns an HTML page when the deployment is wrong or needs Google sign-in.
          throw ApiError('BAD_RESPONSE', 'The server did not return JSON. Check that API_URL ends in /exec and the deployment access is "Anyone".');
        }
      });
    }, function (err) {
      if (timer) clearTimeout(timer);
      if (err && err.name === 'AbortError') throw ApiError('TIMEOUT', 'The server took too long to answer. Please try again.');
      throw ApiError('NETWORK', 'Could not reach the server. Check your internet connection and try again.');
    });
  }

  function request(action, payload, opts) {
    opts = opts || {};
    if (!configured()) return Promise.reject(ApiError('NOT_CONFIGURED', 'The backend URL is not set. Add your Apps Script Web App URL to js/config.js (API_URL).'));
    var isRead = !!READ_ACTIONS[action];
    var retries = opts.retries != null ? opts.retries : (isRead ? 2 : 1);
    var timeout = opts.timeout || cfg.REQUEST_TIMEOUT_MS || 60000;
    var body = JSON.stringify({ action: action, token: getToken() || undefined, payload: payload || {} });

    function attempt(n) {
      return fetchJson(cfg.API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: body,
        redirect: 'follow',
        credentials: 'omit'
      }, timeout).then(function (json) {
        if (json && json.ok === true) return json.data;
        var e = (json && json.error) || {};
        throw ApiError(e.code || 'BAD_RESPONSE', e.message || 'Unexpected response from the server.', e.details);
      }).catch(function (err) {
        var canRetry = n < retries && (err.code === 'BUSY' || (isRead && (err.code === 'NETWORK' || err.code === 'TIMEOUT')));
        if (canRetry) return sleep(700 * Math.pow(2, n)).then(function () { return attempt(n + 1); });
        if ((err.code === 'SESSION_EXPIRED' || err.code === 'AUTH_REQUIRED') && action !== 'login') {
          setToken(null);
          if (authLost) authLost(err.message);
        }
        throw err;
      });
    }
    return attempt(0);
  }

  function health() {
    if (!configured()) return Promise.reject(ApiError('NOT_CONFIGURED', 'The backend URL is not set in js/config.js.'));
    return fetchJson(cfg.API_URL + (cfg.API_URL.indexOf('?') >= 0 ? '&' : '?') + 'action=health', { method: 'GET', redirect: 'follow', credentials: 'omit' }, 15000)
      .then(function (json) { if (!json.ok) throw ApiError(json.error.code, json.error.message); return json.data; });
  }

  /** Signs in; with withData the server also returns the dashboard data (one request instead of two). */
  function login(username, password, withData) {
    return request('login', { username: username, password: password, bootstrap: !!withData }, { retries: 0, timeout: (cfg.REQUEST_TIMEOUT_MS || 60000) * 2 })
      .then(function (d) { setToken(d.token); return d; });
  }

  function logout() {
    var had = getToken();
    var p = had ? request('logout', {}, { retries: 0 }).catch(function () { /* token is dropped locally anyway */ }) : Promise.resolve();
    setToken(null);
    return p;
  }

  /** Turn the server's {cols, rows} payload back into row objects. */
  function expand(c) {
    if (!c || !c.cols) return [];
    return c.rows.map(function (r) { var o = {}; for (var i = 0; i < c.cols.length; i++) o[c.cols[i]] = r[i]; return o; });
  }

  root.API = {
    request: request, health: health, login: login, logout: logout, expand: expand,
    getToken: getToken, configured: configured, ApiError: ApiError,
    onAuthLost: function (fn) { authLost = fn; },
    config: cfg
  };
})(window);
