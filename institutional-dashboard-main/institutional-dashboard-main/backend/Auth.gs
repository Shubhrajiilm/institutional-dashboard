/**
 * Auth.gs — login, sessions, password hashing and role checks.
 *
 * What this is: a reasonable app-level login for a Sheets-backed dashboard.
 * What this is not: Google-grade identity. See docs/05-SECURITY.md for limits.
 *
 *   - Staff accounts live in the Users sheet (salted, iterated SHA-256; plain passwords never stored).
 *     Hash format "v2$<rounds>$<hash>"; a hash with an older round count is upgraded on the next
 *     successful sign-in, so the cost can be tuned without resetting passwords.
 *   - Students sign in with their roll number. Unless they have their own row in Users, they use the
 *     student default password whose hash is kept in Script Properties (not in the sheet).
 *   - Sessions are random tokens held in CacheService for up to 6 hours (sliding).
 *   - Five failed attempts lock a username for 10 minutes.
 */

function hashPassword_(password, salt, rounds) {
  let h = salt + '|' + password;
  for (let i = 0; i < rounds; i++) {
    h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + '|' + salt, Utilities.Charset.UTF_8));
  }
  return h;
}

/** New stored hash, with the round count recorded. */
function makeHash_(password, salt) {
  return 'v2$' + CONFIG.PASSWORD_HASH_ROUNDS + '$' + hashPassword_(password, salt, CONFIG.PASSWORD_HASH_ROUNDS);
}

/** { ok, stale } — stale means the hash should be rewritten with the current round count. */
function verifyHash_(password, salt, stored) {
  const m = /^v2\$(\d+)\$(.+)$/.exec(String(stored));
  const rounds = m ? parseInt(m[1], 10) : CONFIG.LEGACY_HASH_ROUNDS;
  const ok = safeEqual_(hashPassword_(password, String(salt), rounds), m ? m[2] : String(stored));
  return { ok: ok, stale: ok && rounds !== CONFIG.PASSWORD_HASH_ROUNDS };
}

function makeSalt_() { return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8); }

function safeEqual_(a, b) {
  a = String(a); b = String(b);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

function validatePasswordStrength_(pw) {
  if (typeof pw !== 'string' || pw.length < 8) throw apiError_('VALIDATION', 'Password must be at least 8 characters.', [{ field: 'password', message: 'At least 8 characters.' }]);
  if (pw.length > 128) throw apiError_('VALIDATION', 'Password is too long.', [{ field: 'password', message: 'At most 128 characters.' }]);
}

function cache_() { return CacheService.getScriptCache(); }

function handleLogin_(payload) {
  const username = requireString_(payload, 'username', 60).toLowerCase();
  const password = typeof payload.password === 'string' ? payload.password : '';
  if (!password) throw apiError_('BAD_REQUEST', 'Missing "password".');

  const failKey = 'fail:' + username;
  const fails = parseInt(cache_().get(failKey) || '0', 10);
  if (fails >= CONFIG.LOGIN_MAX_FAILURES) {
    throw apiError_('LOCKED', 'Too many failed attempts for this account. Try again in 10 minutes.');
  }

  const user = authenticate_(username, password);
  if (!user) {
    cache_().put(failKey, String(fails + 1), CONFIG.LOGIN_LOCK_SECONDS);
    logActivityLocked_(null, 'login_failed', '', '', { username: username });
    throw apiError_('INVALID_CREDENTIALS', 'Invalid username or password.');
  }
  cache_().remove(failKey);

  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  cache_().put('sess:' + token, JSON.stringify(user), CONFIG.SESSION_TTL_SECONDS);
  const rehash = user._rehash;
  delete user._rehash;
  withLock_(function () {
    touchLastLogin_(user, rehash ? password : null);
    if (rehash === 'student_default') setStudentDefaultPassword_(password);
    logActivity_(user, 'login', '', '', {});
  });
  const out = { token: token, user: publicUser_(user), expiresIn: CONFIG.SESSION_TTL_SECONDS };
  // Optional: return the dashboard data in the same request to save a round trip.
  if (payload.bootstrap === true) out.bootstrap = handleBootstrap_(user);
  return out;
}

/** Returns a session user object or null. */
function authenticate_(username, password) {
  const users = readObjects_(CONFIG.SHEETS.users);
  for (let i = 0; i < users.length; i++) {
    const u = users[i];
    if (String(u.username).toLowerCase() !== username) continue;
    if (String(u.active).toLowerCase() === 'false' || u.active === false) return null;
    if (!u.salt || !u.password_hash) return null;
    const check = verifyHash_(password, u.salt, u.password_hash);
    if (!check.ok) return null;
    const su = sessionUserFromRow_(u);
    if (su && check.stale) su._rehash = 'user';
    return su;
  }

  // Student roll-number login with the shared default password.
  const student = findStudentById_(username);
  if (!student) return null;
  const props = PropertiesService.getScriptProperties();
  const hash = props.getProperty(CONFIG.PROP_STUDENT_PW_HASH), salt = props.getProperty(CONFIG.PROP_STUDENT_PW_SALT);
  if (!hash || !salt) return null;
  const check = verifyHash_(password, salt, hash);
  if (!check.ok) return null;
  const su = { username: String(student.student_id).toLowerCase(), role: 'student', dept: student.department, student_id: String(student.student_id), name: student.name || String(student.student_id) };
  if (check.stale) su._rehash = 'student_default';
  return su;
}

function sessionUserFromRow_(u) {
  const role = String(u.role).toLowerCase();
  if (CONFIG.ROLES.indexOf(role) < 0) return null;
  const user = { username: String(u.username).toLowerCase(), role: role, dept: String(u.department || '').toUpperCase(), student_id: String(u.student_id || ''), name: String(u.display_name || u.username) };
  if (role === 'student') {
    const st = findStudentById_(user.student_id || user.username);
    if (!st) return null;
    user.student_id = String(st.student_id); user.dept = st.department; user.name = st.name || user.name;
  }
  if (role === 'hod' && !user.dept) return null;
  return user;
}

function findStudentById_(id) {
  const want = String(id || '').trim().toLowerCase();
  if (!want) return null;
  const rows = datasetRows_('students');
  for (let i = 0; i < rows.length; i++) if (String(rows[i].student_id).trim().toLowerCase() === want) return rows[i];
  return null;
}

function publicUser_(u) {
  const labels = { admin: 'Administrator', director: 'Director, all departments', hod: 'Head of Department, ' + u.dept, student: u.dept + ' · ' + u.student_id };
  return { username: u.username, name: u.name, role: u.role, dept: u.dept || '', student_id: u.student_id || '', roleLabel: labels[u.role] || u.role };
}

function requireSession_(token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw apiError_('AUTH_REQUIRED', 'Please sign in.');
  const raw = cache_().get('sess:' + token);
  if (!raw) throw apiError_('SESSION_EXPIRED', 'Your session has expired. Please sign in again.');
  cache_().put('sess:' + token, raw, CONFIG.SESSION_TTL_SECONDS); // sliding expiry
  const user = JSON.parse(raw);
  user.token = token;
  return user;
}

function requireRole_(user, roles) {
  if (roles.indexOf(user.role) < 0) throw apiError_('FORBIDDEN', 'Your role (' + user.role + ') is not allowed to do this.');
}

function handleLogout_(user) {
  cache_().remove('sess:' + user.token);
  return { loggedOut: true };
}

function touchLastLogin_(user, newPassword) {
  const t = readTable_(CONFIG.SHEETS.users);
  for (let i = 0; i < t.rows.length; i++) {
    if (String(t.rows[i].obj.username).toLowerCase() === user.username) {
      const o = Object.assign({}, t.rows[i].obj, { last_login: nowIso_() });
      if (newPassword) { o.salt = makeSalt_(); o.password_hash = makeHash_(newPassword, o.salt); }
      updateRowAt_(CONFIG.SHEETS.users, t.rows[i].r, o);
      return;
    }
  }
}

function logActivityLocked_(user, action, ds, id, details) {
  try { withLock_(function () { logActivity_(user, action, ds, id, details); }); } catch (e) { console.error(e); }
}

// ------------------------------------------------------------------ user management (admin)

function handleListUsers_() {
  return readObjects_(CONFIG.SHEETS.users).map(function (u) {
    return { username: u.username, display_name: u.display_name, role: u.role, department: u.department, student_id: u.student_id, active: !(String(u.active).toLowerCase() === 'false' || u.active === false), last_login: u.last_login, created_at: u.created_at };
  });
}

function handleSaveUser_(user, payload) {
  const username = requireString_(payload, 'username', 40).toLowerCase();
  if (!/^[a-z0-9][a-z0-9._\-]{2,39}$/.test(username)) throw apiError_('VALIDATION', 'Username may use letters, digits, dot, dash and underscore (3–40 characters).', [{ field: 'username', message: 'Invalid username.' }]);
  const role = String(payload.role || '').toLowerCase();
  if (CONFIG.ROLES.indexOf(role) < 0) throw apiError_('VALIDATION', 'Role must be one of ' + CONFIG.ROLES.join(', ') + '.', [{ field: 'role', message: 'Invalid role.' }]);
  const dept = String(payload.department || '').toUpperCase().trim();
  if (role === 'hod' && !knownDepartments_()[dept]) throw apiError_('VALIDATION', 'HOD accounts need an existing department.', [{ field: 'department', message: 'Pick a department.' }]);
  const active = payload.active !== false;
  const displayName = cleanString_(payload.display_name || username).slice(0, 80);

  return withLock_(function () {
    const t = readTable_(CONFIG.SHEETS.users);
    const existing = t.rows.filter(function (r) { return String(r.obj.username).toLowerCase() === username; })[0];
    if (!existing && typeof payload.password !== 'string') throw apiError_('VALIDATION', 'A password is required for a new user.', [{ field: 'password', message: 'Required.' }]);
    if (existing && username === user.username && (role !== 'admin' || !active)) throw apiError_('FORBIDDEN', 'You cannot remove your own admin access.');
    const now = nowIso_();
    const row = existing ? Object.assign({}, existing.obj) : { username: username, created_at: now, last_login: '' };
    row.display_name = displayName; row.role = role; row.department = role === 'hod' ? dept : ''; row.student_id = role === 'student' ? cleanString_(payload.student_id || username) : '';
    row.active = active ? 'TRUE' : 'FALSE'; row.updated_at = now;
    if (typeof payload.password === 'string' && payload.password) {
      validatePasswordStrength_(payload.password);
      row.salt = makeSalt_(); row.password_hash = makeHash_(payload.password, row.salt);
    }
    if (existing) updateRowAt_(CONFIG.SHEETS.users, existing.r, row); else appendObjects_(CONFIG.SHEETS.users, [row]);
    logActivity_(user, existing ? 'user_update' : 'user_create', 'users', username, { role: role, department: row.department, active: active, passwordChanged: !!payload.password });
    return { username: username, role: role, department: row.department, active: active };
  });
}

function handleChangePassword_(user, payload) {
  const current = typeof payload.current === 'string' ? payload.current : '';
  const next = typeof payload.next === 'string' ? payload.next : '';
  if (!authenticate_(user.username, current)) throw apiError_('INVALID_CREDENTIALS', 'Current password is incorrect.');
  validatePasswordStrength_(next);
  return withLock_(function () {
    const t = readTable_(CONFIG.SHEETS.users);
    const existing = t.rows.filter(function (r) { return String(r.obj.username).toLowerCase() === user.username; })[0];
    const salt = makeSalt_(), now = nowIso_();
    if (existing) {
      updateRowAt_(CONFIG.SHEETS.users, existing.r, Object.assign({}, existing.obj, { salt: salt, password_hash: makeHash_(next, salt), updated_at: now }));
    } else if (user.role === 'student') {
      // First personal password for a student: create their own Users row.
      appendObjects_(CONFIG.SHEETS.users, [{ username: user.username, display_name: user.name, role: 'student', department: '', student_id: user.student_id, password_hash: makeHash_(next, salt), salt: salt, active: 'TRUE', last_login: now, created_at: now, updated_at: now }]);
    } else throw apiError_('NOT_FOUND', 'Account not found.');
    logActivity_(user, 'password_change', 'users', user.username, {});
    return { changed: true };
  });
}

function handleSetStudentDefaultPassword_(user, payload) {
  const pw = typeof payload.password === 'string' ? payload.password : '';
  validatePasswordStrength_(pw);
  setStudentDefaultPassword_(pw);
  logActivityLocked_(user, 'student_default_password_change', 'users', '', {});
  return { changed: true };
}

function setStudentDefaultPassword_(pw) {
  const salt = makeSalt_();
  PropertiesService.getScriptProperties().setProperties({ STUDENT_DEFAULT_PASSWORD_SALT: salt, STUDENT_DEFAULT_PASSWORD_HASH: makeHash_(pw, salt) });
}

// ------------------------------------------------------------------ account requests (public sign-up)
//
// Anyone can ask for an account from the sign-in page. The request is stored in the AccountRequests
// sheet with the chosen password already hashed; nobody can sign in with it until an admin approves,
// which copies the hash into the Users sheet. Rejected requests stay in the sheet for the record.

const SIGNUP_ROLE_LABELS_ = { student: 'Student', hod: 'Head of Department', director: 'Director / management', admin: 'Administrator' };

/** Public: the choices the sign-up form needs (no personal data). */
function handleSignupOptions_() {
  return {
    roles: CONFIG.SIGNUP_ROLES.map(function (r) { return { value: r, label: SIGNUP_ROLE_LABELS_[r] }; }),
    departments: departmentsList_().map(function (d) { return { code: d.code, name: d.name }; })
  };
}

function validEmail_(s) { return /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(s) && s.length <= 120; }

function handleSignup_(p) {
  if (cleanString_(p.website || '')) throw apiError_('BAD_REQUEST', 'The request could not be accepted.'); // hidden field only bots fill in
  const errors = [];
  const role = String(p.role || '').toLowerCase();
  if (CONFIG.SIGNUP_ROLES.indexOf(role) < 0) errors.push({ field: 'role', message: 'Choose who you are.' });
  const displayName = cleanString_(p.display_name || '').slice(0, 80);
  if (displayName.length < 2) errors.push({ field: 'display_name', message: 'Enter your full name.' });

  let username = cleanString_(p.username || '');
  let studentId = '';
  if (role === 'student') {
    if (!new RegExp(DATASETS.students.fields.student_id.pattern).test(username)) errors.push({ field: 'username', message: 'Enter your roll number as it appears in college records.' });
    studentId = username; username = username.toLowerCase();
  } else {
    username = username.toLowerCase();
    if (!/^[a-z0-9][a-z0-9._\-]{2,39}$/.test(username)) errors.push({ field: 'username', message: 'Use 3–40 letters, digits, dots, dashes or underscores.' });
  }

  let dept = '';
  if (role === 'hod') {
    dept = String(p.department || '').toUpperCase().trim();
    if (!knownDepartments_()[dept]) errors.push({ field: 'department', message: 'Choose your department.' });
  }
  const email = cleanString_(p.email || '').toLowerCase();
  if (email && !validEmail_(email)) errors.push({ field: 'email', message: 'Enter a valid email address, or leave it blank.' });
  const note = cleanString_(p.note || '').slice(0, 300);
  const password = typeof p.password === 'string' ? p.password : '';
  if (password.length < 8) errors.push({ field: 'password', message: 'At least 8 characters.' });
  else if (password.length > 128) errors.push({ field: 'password', message: 'At most 128 characters.' });
  if (errors.length) throw apiError_('VALIDATION', 'Please fix the highlighted fields.', errors);

  const hourKey = 'signup:count';
  const count = parseInt(cache_().get(hourKey) || '0', 10);
  if (count >= CONFIG.SIGNUP_MAX_PER_HOUR) throw apiError_('RATE_LIMITED', 'Too many account requests right now. Please try again in an hour.');

  return withLock_(function () {
    const taken = readObjects_(CONFIG.SHEETS.users).some(function (u) { return String(u.username).toLowerCase() === username; });
    if (taken) throw apiError_('VALIDATION', 'This username is already in use.', [{ field: 'username', message: 'Already in use. Pick another, or sign in if it is yours.' }]);
    const reqs = readObjects_(CONFIG.SHEETS.account_requests);
    const pending = reqs.filter(function (r) { return r.status === 'pending'; });
    const mine = pending.filter(function (r) { return String(r.username).toLowerCase() === username; })[0];
    if (mine) {
      // A re-sent request (e.g. after a dropped connection) with the same password is the same request.
      if (verifyHash_(password, mine.salt, mine.password_hash).ok) return { requested: true, id: mine._id, username: username, role: mine.role, status: 'pending', alreadyPending: true };
      throw apiError_('VALIDATION', 'A request for this username is already waiting for approval.', [{ field: 'username', message: 'Already requested and waiting for approval.' }]);
    }
    if (pending.length >= CONFIG.SIGNUP_MAX_PENDING) throw apiError_('RATE_LIMITED', 'The approval queue is full. Please contact the administrator.');

    const salt = makeSalt_(), now = nowIso_(), id = newId_('REQ');
    appendObjects_(CONFIG.SHEETS.account_requests, [{
      _id: id, requested_at: now, username: username, display_name: displayName, email: email, role: role, department: dept,
      student_id: studentId, note: note, password_hash: makeHash_(password, salt), salt: salt, status: 'pending', decided_at: '', decided_by: '', decision_note: ''
    }]);
    cache_().put(hourKey, String(count + 1), 3600);
    logActivity_(null, 'signup_request', 'account_requests', id, { username: username, role: role, department: dept });
    return { requested: true, id: id, username: username, role: role, status: 'pending' };
  });
}

function publicRequest_(r) {
  return {
    id: r._id, requested_at: r.requested_at, username: r.username, display_name: r.display_name, email: r.email, role: r.role,
    roleLabel: SIGNUP_ROLE_LABELS_[r.role] || r.role, department: r.department, student_id: r.student_id, note: r.note,
    status: r.status, decided_at: r.decided_at, decided_by: r.decided_by, decision_note: r.decision_note
  };
}

/** Admin: pending requests (oldest first) and the 20 most recent decisions. */
function handleListAccountRequests_() {
  const all = readObjects_(CONFIG.SHEETS.account_requests).filter(function (r) { return r._id; });
  const pending = all.filter(function (r) { return r.status === 'pending'; })
    .sort(function (a, b) { return String(a.requested_at) < String(b.requested_at) ? -1 : 1; });
  const decided = all.filter(function (r) { return r.status !== 'pending'; })
    .sort(function (a, b) { return String(a.decided_at) > String(b.decided_at) ? -1 : 1; }).slice(0, 20);
  return { pending: pending.map(publicRequest_), recent: decided.map(publicRequest_) };
}

/**
 * Admin: { id, decision: 'approve'|'reject', role?, department?, note? }.
 * Approving creates the Users row with the password the visitor chose; role and department can be changed here.
 */
function handleDecideAccountRequest_(user, p) {
  const id = requireString_(p, 'id', 60);
  const decision = p.decision;
  if (decision !== 'approve' && decision !== 'reject') throw apiError_('BAD_REQUEST', 'decision must be "approve" or "reject".');
  const note = cleanString_(p.note || '').slice(0, 300);

  return withLock_(function () {
    const t = readTable_(CONFIG.SHEETS.account_requests);
    const found = t.rows.filter(function (r) { return String(r.obj._id) === id; })[0];
    if (!found) throw apiError_('NOT_FOUND', 'This request no longer exists.');
    const req = found.obj;
    if (req.status !== 'pending') {
      throw apiError_('CONFLICT', 'This request was already ' + req.status + ' by ' + (req.decided_by || 'an administrator') + '.', { status: req.status, decided_by: req.decided_by });
    }
    const now = nowIso_();
    const username = String(req.username).toLowerCase();

    if (decision === 'reject') {
      updateRowAt_(CONFIG.SHEETS.account_requests, found.r, Object.assign({}, req, { status: 'rejected', decided_at: now, decided_by: user.username, decision_note: note }));
      logActivity_(user, 'signup_reject', 'account_requests', id, { username: username });
      return { id: id, status: 'rejected', username: username };
    }

    const role = String(p.role || req.role).toLowerCase();
    if (CONFIG.ROLES.indexOf(role) < 0) throw apiError_('VALIDATION', 'Role must be one of ' + CONFIG.ROLES.join(', ') + '.', [{ field: 'role', message: 'Invalid role.' }]);
    let dept = '', studentId = '';
    if (role === 'hod') {
      dept = String(p.department || req.department || '').toUpperCase().trim();
      if (!knownDepartments_()[dept]) throw apiError_('VALIDATION', 'Choose the department this Head of Department looks after.', [{ field: 'department', message: 'Pick a department.' }]);
    }
    if (role === 'student') {
      studentId = String(req.student_id || req.username);
      if (!findStudentById_(studentId)) throw apiError_('VALIDATION', 'Roll number ' + studentId + ' is not in the Students sheet. Add the student record first, or reject the request.', [{ field: 'role', message: 'Roll number not found.' }]);
    }
    const taken = readObjects_(CONFIG.SHEETS.users).some(function (u) { return String(u.username).toLowerCase() === username; });
    if (taken) throw apiError_('CONFLICT', 'The username ' + username + ' was taken after this request was made. Reject it and ask the person to request a different username.');

    appendObjects_(CONFIG.SHEETS.users, [{
      username: username, display_name: req.display_name || username, role: role, department: dept, student_id: studentId,
      password_hash: req.password_hash, salt: req.salt, active: 'TRUE', last_login: '', created_at: now, updated_at: now
    }]);
    updateRowAt_(CONFIG.SHEETS.account_requests, found.r, Object.assign({}, req, {
      status: 'approved', decided_at: now, decided_by: user.username,
      decision_note: note || (role !== req.role || dept !== String(req.department || '') ? 'Approved as ' + role + (dept ? ' (' + dept + ')' : '') : '')
    }));
    logActivity_(user, 'signup_approve', 'account_requests', id, { username: username, role: role, department: dept });
    return { id: id, status: 'approved', username: username, role: role, department: dept };
  });
}
