/*
 * Frontend configuration. This is the ONLY file to edit when you deploy.
 *
 * API_URL is the Apps Script Web App URL (ends in /exec). It is an address, not a secret:
 * every data request also needs a login token, which the server checks. Never put passwords,
 * API keys or the spreadsheet ID in this file.
 */
window.APP_CONFIG = {
  // Paste your deployment URL here, e.g. 'https://script.google.com/macros/s/AKfy.../exec'
  API_URL: 'https://script.google.com/macros/s/AKfycbx4Oi5NeEZ8Y2FSrTDybmj7jOwfHG9ICNhMOp2_MQh9PNJVsMm_5McNsZT07x99jZjL/exec',

  // Long CSV imports can take a while on Apps Script.
  REQUEST_TIMEOUT_MS: 60000,
  IMPORT_TIMEOUT_MS: 300000,

  // Show the demo accounts table on the sign-in page. Set to false once real passwords are set.
  SHOW_DEMO_ACCOUNTS: false,
  DEMO_STUDENT_ID: '2610030001'
};
