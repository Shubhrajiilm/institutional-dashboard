/**
 * Config.gs — single source of truth for sheet layout, dataset schema, roles and limits.
 *
 * The frontend receives DATASETS (minus server-only keys) in the bootstrap response and
 * builds its forms and client-side validation from it, so rules live in one place.
 *
 * Nothing secret lives in this file. The spreadsheet ID, password salts and the student
 * default password hash are kept in Script Properties (Project settings → Script properties).
 */

const CONFIG = {
  APP_NAME: 'Institutional Analytics & Executive Dashboard API',
  VERSION: '2.1.0',

  // Script Properties keys
  PROP_SPREADSHEET_ID: 'SPREADSHEET_ID',
  PROP_STUDENT_PW_HASH: 'STUDENT_DEFAULT_PASSWORD_HASH',
  PROP_STUDENT_PW_SALT: 'STUDENT_DEFAULT_PASSWORD_SALT',

  SESSION_TTL_SECONDS: 6 * 60 * 60,      // CacheService maximum is 6 hours
  LOGIN_MAX_FAILURES: 5,                 // per username, per window
  LOGIN_LOCK_SECONDS: 10 * 60,
  LOCK_WAIT_MS: 30000,
  MAX_IMPORT_ROWS: 20000,
  MAX_PAGE_SIZE: 500,
  MAX_STRING_LENGTH: 200,
  PASSWORD_HASH_ROUNDS: 100,             // stored in each hash; older hashes upgrade on next sign-in
  LEGACY_HASH_ROUNDS: 500,               // hashes written before the round count was stored
  ACTIVITY_LOG_MAX_ROWS: 5000,           // older rows are trimmed on write
  UPLOAD_LOG_MAX_ROWS: 500,

  // Public "Create account" requests (approved by an admin before anyone can sign in)
  SIGNUP_ROLES: ['student', 'hod', 'director'], // roles a visitor may ask for; the admin can change it on approval
  SIGNUP_MAX_PER_HOUR: 30,               // across all visitors
  SIGNUP_MAX_PENDING: 200,               // requests waiting for a decision

  // Import from a Google Sheet link
  SHEET_IMPORT_MAX_TABS: 30,

  // Columns added to every data sheet
  SYSTEM_COLS: ['_id', 'created_at', 'updated_at', 'updated_by'],

  SHEETS: {
    departments: 'Departments',
    users: 'Users',
    settings: 'Settings',
    upload_log: 'UploadLog',
    activity_log: 'ActivityLog',
    account_requests: 'AccountRequests'
  },

  // Created on first use if missing, so an existing database needs no re-run of setup().
  AUTO_CREATE_SHEETS: ['AccountRequests'],

  SYSTEM_SHEET_COLS: {
    Departments: ['code', 'name', 'program', 'display_order', 'created_at', 'updated_at'],
    Users: ['username', 'display_name', 'role', 'department', 'student_id', 'password_hash', 'salt', 'active', 'last_login', 'created_at', 'updated_at'],
    Settings: ['key', 'value', 'updated_at', 'updated_by'],
    UploadLog: ['_id', 'time', 'user', 'file', 'dataset', 'mode', 'received', 'inserted', 'updated', 'skipped', 'duplicates'],
    ActivityLog: ['_id', 'timestamp', 'user', 'role', 'action', 'dataset', 'record_id', 'details'],
    AccountRequests: ['_id', 'requested_at', 'username', 'display_name', 'email', 'role', 'department', 'student_id', 'note', 'password_hash', 'salt', 'status', 'decided_at', 'decided_by', 'decision_note']
  },

  ROLES: ['admin', 'director', 'hod', 'student'],

  DEFAULT_SETTINGS: {
    minAttendance: 75,
    passMark: 40,
    bands: { att: [75, 80], pass: [75, 85], place: [55, 70], marks: [55, 62] }
  },

  ENUMS: {
    result: ['Pass', 'Backlog', 'Awaited'],
    placement_status: ['', 'Placed', 'Unplaced', 'Not eligible', 'Opted out'],
    gender: ['', 'M', 'F', 'Other'],
    designation: ['Professor', 'Associate Professor', 'Assistant Professor', 'Lecturer', 'Visiting Faculty']
  }
};

/**
 * Field rule keys:
 *   type: 'string' | 'number' | 'int' | 'enum' | 'dept' | 'term'
 *   req: required on create          min / max: numeric range
 *   pattern: RegExp source string     maxLen: max characters
 *   values: enum values               label: form label
 */
const DATASETS = {
  students: {
    sheet: 'Students', label: 'Students', idPrefix: 'STU',
    key: ['student_id'],
    fields: {
      student_id: { type: 'string', req: true, pattern: '^[A-Za-z0-9][A-Za-z0-9_\\-/]{2,29}$', label: 'Roll number' },
      name: { type: 'string', maxLen: 80, label: 'Full name' },
      department: { type: 'dept', req: true, label: 'Department' },
      program: { type: 'string', maxLen: 30, label: 'Program' },
      year: { type: 'int', min: 1, max: 6, label: 'Year of study' },
      semester: { type: 'int', req: true, min: 1, max: 12, label: 'Semester' },
      gender: { type: 'enum', values: CONFIG.ENUMS.gender, label: 'Gender' },
      admission_year: { type: 'int', min: 1990, max: 2100, label: 'Admission year' },
      attendance_pct: { type: 'number', req: true, min: 0, max: 100, label: 'Attendance %' },
      avg_marks: { type: 'number', min: 0, max: 100, label: 'Average marks' },
      result: { type: 'enum', values: CONFIG.ENUMS.result, label: 'Result' },
      placement_status: { type: 'enum', values: CONFIG.ENUMS.placement_status, label: 'Placement status' },
      company: { type: 'string', maxLen: 80, label: 'Company' },
      package_lpa: { type: 'number', min: 0, max: 500, label: 'Package (LPA)' }
    }
  },
  results: {
    sheet: 'Results', label: 'Exam results', idPrefix: 'RES',
    key: ['student_id', 'semester', 'subject_code|subject'],
    fields: {
      student_id: { type: 'string', req: true, pattern: '^[A-Za-z0-9][A-Za-z0-9_\\-/]{2,29}$', label: 'Roll number' },
      department: { type: 'dept', req: true, label: 'Department' },
      semester: { type: 'int', min: 1, max: 12, label: 'Semester' },
      subject_code: { type: 'string', maxLen: 20, pattern: '^[A-Za-z0-9\\-_ ]*$', label: 'Subject code' },
      subject: { type: 'string', req: true, maxLen: 100, label: 'Subject' },
      marks: { type: 'number', req: true, min: 0, max: 100, label: 'Marks' }
    }
  },
  faculty: {
    sheet: 'Faculty', label: 'Faculty', idPrefix: 'FAC',
    key: ['faculty_id'],
    fields: {
      faculty_id: { type: 'string', req: true, pattern: '^[A-Za-z0-9][A-Za-z0-9_\\-/]{2,29}$', label: 'Faculty ID' },
      name: { type: 'string', maxLen: 80, label: 'Full name' },
      department: { type: 'dept', req: true, label: 'Department' },
      designation: { type: 'string', req: true, maxLen: 60, label: 'Designation' },
      qualification: { type: 'string', maxLen: 40, label: 'Qualification' },
      experience_years: { type: 'int', min: 0, max: 60, label: 'Experience (years)' }
    }
  },
  admissions: {
    sheet: 'Admissions', label: 'Admissions', idPrefix: 'ADM',
    key: ['year', 'department'],
    fields: {
      year: { type: 'int', req: true, min: 1990, max: 2100, label: 'Year' },
      department: { type: 'dept', req: true, label: 'Department' },
      applications: { type: 'int', min: 0, max: 1000000, label: 'Applications' },
      admitted: { type: 'int', req: true, min: 0, max: 100000, label: 'Admitted' }
    }
  },
  placements: {
    sheet: 'Placements', label: 'Placements', idPrefix: 'PLC',
    key: ['batch', 'department'],
    fields: {
      batch: { type: 'int', req: true, min: 1990, max: 2100, label: 'Batch' },
      department: { type: 'dept', req: true, label: 'Department' },
      eligible: { type: 'int', req: true, min: 0, max: 100000, label: 'Eligible' },
      placed: { type: 'int', req: true, min: 0, max: 100000, label: 'Placed' },
      avg_package_lpa: { type: 'number', min: 0, max: 500, label: 'Average package (LPA)' },
      highest_package_lpa: { type: 'number', min: 0, max: 1000, label: 'Highest package (LPA)' }
    }
  },
  attendance_history: {
    sheet: 'AttendanceHistory', label: 'Attendance history', idPrefix: 'ATT',
    key: ['term', 'department'],
    fields: {
      term: { type: 'term', req: true, label: 'Term (e.g. Odd 2025)' },
      department: { type: 'dept', req: true, label: 'Department' },
      attendance_pct: { type: 'number', req: true, min: 0, max: 100, label: 'Attendance %' }
    }
  }
};

const DATASET_KEYS = Object.keys(DATASETS);

/** Column order in the sheet: system id, dataset columns, then timestamps. */
function datasetColumns_(ds) {
  return ['_id'].concat(Object.keys(DATASETS[ds].fields), ['created_at', 'updated_at', 'updated_by']);
}

/** Schema sent to the browser (patterns as strings, no server-only info). */
function publicSchema_() {
  const out = {};
  DATASET_KEYS.forEach(function (k) {
    const d = DATASETS[k];
    out[k] = { label: d.label, key: d.key, cols: Object.keys(d.fields), fields: d.fields };
  });
  return out;
}

/** Opened once per request (opening a spreadsheet is one of the slowest Apps Script calls). */
function getSpreadsheet_() {
  if (REQ_.ss) return REQ_.ss;
  const id = PropertiesService.getScriptProperties().getProperty(CONFIG.PROP_SPREADSHEET_ID);
  const ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw apiError_('NOT_CONFIGURED', 'Spreadsheet is not configured. Run setup() once from the Apps Script editor.');
  REQ_.ss = ss;
  return ss;
}
