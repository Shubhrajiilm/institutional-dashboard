# Deployment guide (about 15 minutes)

You need a Google account and somewhere to host static files (GitHub Pages, Netlify, or any web server).

## 1. Create the spreadsheet and the Apps Script project

1. Go to <https://sheets.new> and name the spreadsheet, e.g. **Institutional Dashboard DB**.
2. In the sheet: **Extensions → Apps Script**. A script project bound to this spreadsheet opens.
3. Rename the project (top left), e.g. **Institutional Dashboard API**.

## 2. Add the backend code

1. In the editor, delete everything in `Code.gs` and paste the contents of `backend/Code.gs`.
2. Click **+ → Script** and create each of these files, pasting the matching file from `backend/` (the editor adds `.gs` itself):
   `Config`, `Database`, `Validation`, `Auth`, `Analytics`, `API`, `Setup`.
   File order does not matter.
3. **Project settings (gear icon)** → tick **Show "appsscript.json" manifest file in editor**. Open `appsscript.json` and replace it with `backend/appsscript.json`. Set your time zone there if it is not `Asia/Kolkata`.
4. Save (Ctrl/Cmd + S).

## 3. Create the database

1. In the function dropdown at the top, choose **setup**, then click **Run**.
2. Google asks for permission the first time: **Review permissions → choose your account → Advanced → Go to Institutional Dashboard API (unsafe) → Allow**. The "unsafe" warning appears for every personal script that has not been through Google's verification; it is your own code.
3. The execution log should end with `Setup complete …`. Back in the spreadsheet you will see 11 tabs.

## 4. Deploy the Web App

1. **Deploy → New deployment → gear icon → Web app**.
2. Description: `v1`. **Execute as: Me**. **Who has access: Anyone**. (Why "Anyone": see `05-SECURITY.md`.)
3. **Deploy**, then copy the **Web app URL** (ends in `/exec`).
4. Check it: open `<URL>?action=health` in a browser. You should see `"status":"ok"` and `"sheets":true`.

## 5. Connect the frontend

1. Open `frontend/js/config.js` and set `API_URL: 'https://script.google.com/macros/s/…/exec'`.
2. Host the `frontend/` folder:
   - **GitHub Pages**: push the folder to a repository → Settings → Pages → deploy from branch.
   - **Netlify**: drag the `frontend` folder onto <https://app.netlify.com/drop>.
   - Opening `index.html` directly from disk also works for a quick check.
3. Open the site, confirm the sign-in page shows **Connected to the Google Sheets backend**, and sign in as `admin` / `admin123`.

## 6. Load the data

**Admin → Upload data**: either drop the six files from `frontend/data/` (or your own exports), or click **Load sample data into Google Sheets**. The 7,480-row results file takes the longest (allow up to a minute on Apps Script).

## 7. Before real use

1. **Admin → Users**: give every account a new password (8+ characters) and change the shared student password.
2. Set `SHOW_DEMO_ACCOUNTS: false` in `frontend/js/config.js`.
3. Share the spreadsheet with nobody, or only with people who should see raw data. The app does not need it shared.

## Updating the backend later

Edit the code, then **Deploy → Manage deployments → pencil → Version: New version → Deploy**. The URL stays the same. (Saving code alone does not change what the live URL runs.)

## Running it locally without Google (development and tests)

```bash
node tests/dev-server.js            # emulated Apps Script API on :8787, frontend on :8080
node --test tests/backend.test.js                  # 24 backend integration tests
python3 tests/e2e_test.py           # 67 browser checks (needs the dev server and Chrome + Playwright)
```

The emulator runs the exact `backend/*.gs` files against an in-memory copy of the Google services they use. It is a test harness, not a substitute for the real deployment.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Sign-in page: "did not return JSON" | URL must end in `/exec`, and access must be **Anyone** |
| "Missing sheets … Run setup()" | Run `setup` again from the editor |
| Changes to code have no effect | Deploy a **New version** (see above) |
| "The database is busy" | Another import is running; wait and retry. Nothing was saved |
| Sign-in takes 6–10 s | Normal on Apps Script with ~10,000 rows: most time is Google Sheets reads. Hash cost is set by `PASSWORD_HASH_ROUNDS` (existing hashes upgrade automatically) |
