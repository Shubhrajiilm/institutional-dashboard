"""
End-to-end QA for the Institutional Dashboard against the emulated Apps Script backend.

  1. node tests/dev-server.js        (fresh: delete tests/.data first)
  2. python3 tests/e2e_test.py [--original path/to/original/frontend]

Drives the real frontend in Chrome. Every check is recorded with expected / actual / pass-fail
in tests/results/e2e-results.json. Test records use the TEST-QA prefix and are deleted at the end.
"""
import asyncio, json, os, sys, time, urllib.request
from playwright.async_api import async_playwright

BASE = 'http://127.0.0.1:8080/app.html'
API = 'http://127.0.0.1:8787/exec'
CTL = 'http://127.0.0.1:8787/__control'
HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, '..', 'frontend', 'data')
OUT = os.path.join(HERE, 'results')
SHOTS = os.path.join(OUT, 'screenshots')
os.makedirs(SHOTS, exist_ok=True)
ORIGINAL = sys.argv[sys.argv.index('--original') + 1] if '--original' in sys.argv else None
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')

results = []
console_errors = []


def record(area, feature, expected, actual, passed, details='', fix=''):
    results.append({'area': area, 'feature': feature, 'expected': expected, 'actual': str(actual), 'result': 'PASS' if passed else 'FAIL', 'details': details, 'fix': fix})
    print(('PASS ' if passed else 'FAIL ') + area + ' | ' + feature + ' | ' + str(actual)[:140])


def api(action, payload=None, token=None):
    body = json.dumps({'action': action, 'payload': payload or {}, 'token': token}).encode()
    req = urllib.request.Request(API, data=body, headers={'Content-Type': 'text/plain'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read())


def ctl(**kw):
    req = urllib.request.Request(CTL, data=json.dumps(kw).encode(), method='POST')
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.loads(r.read())


def csv_rows(ds):
    with open(os.path.join(DATA, ds + '.csv'), encoding='utf-8') as f:
        return sum(1 for line in f if line.strip()) - 1


async def login(pg, u, p, expect_app=True):
    await pg.goto(BASE)
    await pg.wait_for_selector('#lg-user')
    await pg.fill('#lg-user', u)
    await pg.fill('#lg-pass', p)
    await pg.click('#lg-submit')
    if expect_app:
        await pg.wait_for_selector('#vt', timeout=30000)
        await pg.wait_for_timeout(800)


async def signout(pg):
    await pg.click('#signout')
    await pg.wait_for_selector('#lg-user')


async def goto_view(pg, v, wait=500):
    await pg.evaluate("v => location.hash = v", v)
    await pg.wait_for_function("v => location.hash === '#' + v && document.getElementById('vt')", arg=v)
    await pg.wait_for_timeout(wait)


async def toast_text(pg, timeout=20000):
    await pg.wait_for_selector('.toast', timeout=timeout)
    return ' | '.join(await pg.locator('.toast').all_inner_texts())


async def clear_toasts(pg):
    await pg.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")


async def kpi_texts(pg):
    return await pg.locator('.kpis').first.inner_text()


async def original_snapshot(p):
    """Numbers shown by the ORIGINAL frontend (seeded sample data) for the parity check."""
    if not ORIGINAL:
        return None
    b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    pg = await b.new_page(viewport={'width': 1366, 'height': 900})
    snap = {}
    await pg.goto('file://' + os.path.abspath(ORIGINAL) + '/index.html')
    for u, pw, views in [('director', 'director123', ['executive_summary', 'academics', 'admissions', 'dept_comparison']), ('hod.cse', 'hod123', ['my_department', 'students_at_risk']), ('2410030001', 'student123', ['my_attendance', 'my_results'])]:
        await pg.fill('#lg-user', u); await pg.fill('#lg-pass', pw); await pg.click('button[type=submit]')
        await pg.wait_for_timeout(400)
        for v in views:
            await pg.evaluate("v => location.hash = v", v); await pg.wait_for_timeout(400)
            snap[u + '/' + v] = await view_text(pg, v)
        await pg.click('#signout'); await pg.wait_for_timeout(200)
    await b.close()
    return snap


async def view_text(pg, v):
    # The original student results chart was broken (defect D2), so compare its KPIs and scorecard only.
    if v == 'my_results':
        return await pg.locator('.kpis').inner_text() + '\n' + await pg.locator('table.data').inner_text()
    return await pg.evaluate("""() => { const c = document.querySelector('#view').cloneNode(true); c.querySelectorAll('svg').forEach(s => s.remove()); return c.innerText || c.textContent; }""")


def normalise_view_text(t):
    # Names are hidden from the director by design; strip lines that differ only by data source labels.
    return '\n'.join(line.strip() for line in t.splitlines() if line.strip())


async def main():
    started = time.time()
    async with async_playwright() as p:
        orig = await original_snapshot(p)
        browser = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        ctx = await browser.new_context(viewport={'width': 1366, 'height': 900})
        pg = await ctx.new_page()
        pg.on('console', lambda m: console_errors.append(m.text) if m.type == 'error' and 'favicon' not in m.text and 'Failed to load resource' not in m.text else None)
        pg.on('pageerror', lambda e: console_errors.append('PAGEERROR ' + str(e)))
        await pg.route('**/favicon.ico', lambda r: r.fulfill(status=204, body=''))

        # ---------------------------------------------------------------- landing page
        await pg.goto(BASE.replace('app.html', ''))
        await pg.wait_for_selector('.hero h1')
        scenes = await pg.locator('svg.scene').count()
        record('Landing', 'Home page renders with its illustrations', '8 scenes', scenes, scenes == 8)
        await pg.click('#theme-toggle')
        theme = await pg.evaluate("document.documentElement.getAttribute('data-theme') + '/' + localStorage.getItem('iaed.theme.v1')")
        await pg.click('#theme-toggle')
        record('Landing', 'Sun/moon toggle switches and saves the theme', 'dark/"dark"', theme, theme == 'dark/"dark"')
        await pg.click('.role[data-tone="director"] .role-link')
        await pg.wait_for_selector('#lg-user')
        pre = await pg.input_value('#lg-user')
        record('Landing', '"Sign in as director" opens sign-in pre-filled', 'director', pre, pre == 'director')
        await pg.click('.back-home'); await pg.wait_for_selector('.hero h1')
        record('Landing', 'Sign-in page links back home', 'home page', pg.url, pg.url.endswith('/index.html') or pg.url.endswith(':8080/'))

        # ---------------------------------------------------------------- 1-3 load + connectivity
        t0 = time.time()
        await pg.goto(BASE)
        await pg.wait_for_selector('#login-form')
        record('Frontend', 'Frontend loads', 'Sign-in page renders', 'rendered in %.0f ms' % ((time.time() - t0) * 1000), True)
        await pg.wait_for_selector('#lg-srv.good', timeout=15000)
        record('Backend', 'Backend connectivity (health)', 'Login page shows connected', await pg.inner_text('#lg-srv'), True)
        h = api('health')
        record('Backend', 'Google Sheets accessible', 'health.sheets == true', h['data'], h['ok'] and h['data']['sheets'])

        await pg.fill('#lg-user', 'admin'); await pg.fill('#lg-pass', 'wrong-password'); await pg.click('#lg-submit')
        await pg.wait_for_function("document.getElementById('lg-err').textContent.length > 0")
        e = await pg.inner_text('#lg-err')
        record('Security', 'Invalid login rejected by server', 'Error shown, stays on sign-in', e, 'Invalid' in e and await pg.locator('#vt').count() == 0)

        # ---------------------------------------------------------------- empty database
        await login(pg, 'admin', 'admin123')
        tr = await pg.locator('.kpi').nth(1).inner_text()
        record('Empty state', 'Fresh database shows zero records, no crash', 'Total records 0', tr.replace('\n', ' '), '0' in tr)
        await goto_view(pg, 'records', 1200)
        et = await pg.inner_text('#rec-table')
        record('Empty state', 'Records page empty state', 'Message "no records yet"', et[:120], 'no records yet' in et)

        # ---------------------------------------------------------------- import (create in bulk)
        await goto_view(pg, 'upload_data')
        totals = {}
        for ds in ['students', 'results', 'faculty', 'admissions', 'placements', 'attendance_history']:
            await clear_toasts(pg)
            await pg.set_input_files('#file-' + ds, os.path.join(DATA, ds + '.csv'))
            t = await toast_text(pg, 120000)
            await pg.wait_for_selector('#busy', state='detached', timeout=120000)
            want = csv_rows(ds)
            totals[ds] = want
            ok = ('%s added' % format(want, ',').replace(',', ',') in t.replace(' ', '')) or ('{:,}'.format(want) in t) or (str(want) in t.replace(',', ''))
            record('Create', 'CSV import %s.csv → Sheets' % ds, '%d rows added' % want, t[:160], ok and 'Saved' in t)
            await goto_view(pg, 'upload_data', 200)
        tok = api('login', {'username': 'admin', 'password': 'admin123'})['data']['token']
        boot = api('bootstrap', {}, tok)['data']
        counts = {k: len(v['rows']) for k, v in boot['data'].items()}
        record('Create', 'Imported rows exist in the sheets', str(totals), str(counts), counts == totals)

        await clear_toasts(pg)
        await pg.set_input_files('#file-students', os.path.join(DATA, 'students.csv'))
        t = await toast_text(pg, 120000)
        await pg.wait_for_selector('#busy', state='detached', timeout=120000)
        record('Duplicates', 'Re-importing the same file adds nothing', '0 added, all unchanged', t[:160], '0 added' in t and 'unchanged' in t)
        c2 = len(api('bootstrap', {}, tok)['data']['data']['students']['rows'])
        record('Duplicates', 'Row count unchanged after re-import', str(totals['students']), c2, c2 == totals['students'])

        # ---------------------------------------------------------------- parity with the original frontend
        await signout(pg)
        if orig:
            for u, pw, views in [('director', 'director123', ['executive_summary', 'academics', 'admissions', 'dept_comparison']), ('hod.cse', 'hod123', ['my_department', 'students_at_risk']), ('2410030001', 'student123', ['my_attendance', 'my_results'])]:
                await login(pg, u, pw)
                for v in views:
                    await goto_view(pg, v, 700)
                    new = normalise_view_text(await view_text(pg, v))
                    old = normalise_view_text(orig[u + '/' + v])
                    same = new == old
                    diff = ''
                    if not same:
                        a, b = old.splitlines(), new.splitlines()
                        for i in range(max(len(a), len(b))):
                            if i >= len(a) or i >= len(b) or a[i] != b[i]:
                                diff = 'first difference at line %d: original=%r new=%r' % (i, a[i] if i < len(a) else None, b[i] if i < len(b) else None)
                                break
                    record('Analytics', 'Parity with original: %s %s' % (u, v), 'Identical figures to original frontend', 'identical' if same else diff, same, diff)
                await signout(pg)

        # ---------------------------------------------------------------- dashboards from real data
        await login(pg, 'director', 'director123')
        k = await kpi_texts(pg)
        record('Analytics', 'Director KPI "Total students" from Sheets', '{:,}'.format(totals['students']), k.split('\n')[1], '{:,}'.format(totals['students']) in k)
        svg = await pg.locator('#ov-adm svg rect.bar').count()
        record('Analytics', 'Charts render real data', 'Admissions chart has 7 bars', svg, svg == 7)
        await goto_view(pg, 'faculty', 700)
        sub = await pg.inner_text('#vs')
        dept_chart = await pg.locator('#fa-dept svg').count()
        record('Bug fix D1', 'Director Faculty page is institute-wide', 'Subtitle "all departments" + department chart', sub, 'all departments' in sub and dept_chart == 1, fix='hod.js registers HOD views separately and dispatches by role')
        await goto_view(pg, 'placements', 700)
        pl = await pg.locator('#pl-dept svg').count()
        record('Bug fix D1', 'Director Placements page has department charts', 'Placement-by-department chart present', pl, pl == 1)
        await goto_view(pg, 'academics', 700)
        names = await pg.evaluate("Array.from(document.querySelectorAll('#ac-scatter title')).slice(0,3).map(t=>t.textContent)")
        record('Security', 'Director never receives student names', 'Tooltips without names', names, all(n[0].isdigit() for n in names))
        await signout(pg)

        # ---------------------------------------------------------------- CRUD through the UI
        await login(pg, 'admin', 'admin123')
        await goto_view(pg, 'records', 1200)
        await pg.click('#rec-add')
        await pg.wait_for_selector('#rf')
        await pg.fill('#rf-student_id', 'TEST-QA-0001')
        await pg.fill('#rf-name', 'QA Test Student')
        await pg.select_option('#rf-department', 'CSE')
        await pg.fill('#rf-semester', '3')
        await pg.fill('#rf-attendance_pct', '150')
        before = len(api('bootstrap', {}, tok)['data']['data']['students']['rows'])
        await pg.click('#rf-save')
        await pg.wait_for_timeout(400)
        fe = await pg.inner_text('#rfe-attendance_pct')
        after = len(api('bootstrap', {}, tok)['data']['data']['students']['rows'])
        record('Validation', 'Client rejects attendance 150 before sending', 'Field error, nothing saved', fe + ' / rows %d→%d' % (before, after), 'between 0 and 100' in fe and before == after)

        await pg.fill('#rf-attendance_pct', '68.5')
        await pg.fill('#rf-company', 'Acme')
        await clear_toasts(pg)
        await pg.click('#rf-save')
        await pg.wait_for_function("document.getElementById('rf-msg') && document.getElementById('rf-msg').textContent.length > 0", timeout=15000)
        se = await pg.inner_text('#rf-msg')
        cerr = await pg.inner_text('#rfe-placement_status')
        record('Validation', 'Server rejects company without Placed status', 'Server field error shown', se + ' / ' + cerr, 'Placed' in cerr)

        await pg.fill('#rf-company', '')
        await clear_toasts(pg)
        await pg.click('#rf-save')
        t = await toast_text(pg)
        record('Create', 'Create record from form', 'Success toast after server confirms', t, 'Added to Google Sheets' in t)
        await pg.wait_for_function("document.querySelector('#rec-table') && document.querySelector('#rec-table').innerText.includes('TEST-QA-0001')", timeout=15000)
        srv = api('list', {'dataset': 'students', 'q': 'TEST-QA-0001'}, tok)['data']
        rec0 = srv['rows'][0] if srv['total'] else {}
        record('Create', 'Record appears in Students sheet with ID + timestamps', '1 row, _id, created_at', {k: rec0.get(k) for k in ['_id', 'student_id', 'attendance_pct', 'created_at']}, srv['total'] == 1 and rec0.get('_id', '').startswith('STU-') and rec0.get('created_at'))

        await pg.click('#rec-add')
        await pg.fill('#rf-student_id', '2610030001'); await pg.select_option('#rf-department', 'CSE'); await pg.fill('#rf-semester', '1'); await pg.fill('#rf-attendance_pct', '80')
        await clear_toasts(pg)
        await pg.click('#rf-save')
        await pg.wait_for_function("document.getElementById('rf-msg') && /already exists/.test(document.getElementById('rf-msg').textContent)", timeout=15000)
        record('Duplicates', 'Duplicate roll number rejected', '"already exists" message, no toast', await pg.inner_text('#rf-msg'), await pg.locator('.toast.ok').count() == 0)
        await pg.click('#rf-cancel')

        # dashboards update after create
        await goto_view(pg, 'data_health', 1200)
        await pg.wait_for_function("document.querySelector('#dh-stats .kpi b') && document.querySelector('#dh-stats .kpi b').textContent !== '…'", timeout=15000)
        tr = await pg.locator('.kpi').nth(1).inner_text()
        want_total = sum(totals.values()) + 1
        record('Analytics', 'Total records counter updates after create', '{:,}'.format(want_total), tr.replace('\n', ' '), '{:,}'.format(want_total) in tr)
        act = await pg.inner_text('#dh-activity')
        record('Analytics', 'Recent activity shows the create', 'admin create students', act.split('\n')[0], 'create' in act)

        # search / filter / sort / paginate
        await goto_view(pg, 'records', 1500)
        await pg.fill('#rec-q', 'TEST-QA')
        await pg.wait_for_function("document.querySelector('#rec-table .pager span') && /^1 record/.test(document.querySelector('#rec-table .pager span').textContent)", timeout=15000)
        record('Search', 'Search finds the test record', '1 record', await pg.inner_text('#rec-table .pager span'), True)
        await pg.fill('#rec-q', '')
        await pg.select_option('#rec-dept', 'ME')
        await pg.wait_for_timeout(1500)
        depts = await pg.evaluate("Array.from(document.querySelectorAll('#rec-table tbody tr')).map(r => r.children[2] && r.children[2].textContent)")
        record('Filters', 'Department filter (ME)', 'Every row ME', set(depts), set(depts) == {'ME'})
        await pg.click('[data-rsort="attendance_pct"]')
        await pg.wait_for_timeout(1500)
        vals = await pg.evaluate("Array.from(document.querySelectorAll('#rec-table tbody tr')).map(r => parseFloat(r.children[4].textContent))")
        record('Sorting', 'Sort by attendance ascending', 'Non-decreasing', vals[:5], all(vals[i] <= vals[i + 1] for i in range(len(vals) - 1)))
        p1 = await pg.inner_text('#rec-table .pager span')
        await pg.click('#rec-table [data-page="1"]')
        await pg.wait_for_function("p => document.querySelector('#rec-table .pager span').textContent !== p", arg=p1, timeout=15000)
        record('Pagination', 'Next page loads from server', 'page 2 of N', await pg.inner_text('#rec-table .pager span'), 'page 2' in await pg.inner_text('#rec-table .pager span'))

        # edit
        await pg.select_option('#rec-dept', '')
        await pg.fill('#rec-q', 'TEST-QA-0001')
        await pg.wait_for_function("document.querySelector('#rec-table').innerText.includes('TEST-QA-0001') && document.querySelectorAll('#rec-table tbody tr').length === 1", timeout=15000)
        await pg.click('#rec-table [data-edit]')
        await pg.wait_for_selector('#rf-attendance_pct')
        await pg.fill('#rf-attendance_pct', '91')
        await clear_toasts(pg)
        await pg.click('#rf-save')
        t = await toast_text(pg)
        rec1 = api('list', {'dataset': 'students', 'q': 'TEST-QA-0001'}, tok)['data']['rows'][0]
        record('Update', 'Edit record from form', 'Sheet value 91, updated_at changed, created_at kept', {k: rec1[k] for k in ['attendance_pct', 'created_at', 'updated_at']}, 'Updated in Google Sheets' in t and rec1['attendance_pct'] == 91 and rec1['updated_at'] != rec0['updated_at'] and rec1['created_at'] == rec0['created_at'])

        # conflict: change it behind the UI's back, then save a stale form
        await pg.wait_for_timeout(800)
        await pg.click('#rec-table [data-edit]')
        await pg.wait_for_selector('#rf-attendance_pct')
        api('update', {'dataset': 'students', 'id': rec1['_id'], 'record': {'attendance_pct': 77}}, tok)
        await pg.fill('#rf-attendance_pct', '55')
        await pg.click('#rf-save')
        await pg.wait_for_function("document.getElementById('rf-msg') && /Someone else/.test(document.getElementById('rf-msg').textContent)", timeout=15000)
        val = await pg.input_value('#rf-attendance_pct')
        record('Update', 'Concurrent edit detected (optimistic lock)', 'Conflict message, latest value reloaded', 'form now shows %s' % val, val == '77')
        await pg.click('#rf-cancel')

        # XSS
        x = api('create', {'dataset': 'faculty', 'record': {'faculty_id': 'TEST-QA-XSS', 'name': '<img src=x onerror="window.__xss=1">', 'department': 'CSE', 'designation': 'Lecturer'}}, tok)
        await pg.select_option('#rec-ds', 'faculty')
        await pg.wait_for_timeout(1500)
        await pg.fill('#rec-q', 'TEST-QA-XSS')
        await pg.wait_for_timeout(1500)
        xss = await pg.evaluate('window.__xss === 1')
        shown = await pg.inner_text('#rec-table')
        record('Security', 'User content is escaped (XSS)', 'Markup shown as text, script not run', shown.split('\n')[1][:60] if '\n' in shown else shown[:60], not xss and '<img' in shown)
        await pg.click('#rec-table [data-del]')
        await pg.click('#rec-table [data-del-yes]')
        await toast_text(pg)

        # delete
        await pg.select_option('#rec-ds', 'students')
        await pg.wait_for_timeout(1200)
        await pg.fill('#rec-q', 'TEST-QA-0001')
        await pg.wait_for_function("document.querySelector('#rec-table').innerText.includes('TEST-QA-0001')", timeout=15000)
        await pg.click('#rec-table [data-del]')
        conf = await pg.inner_text('#rec-table .confirm')
        await clear_toasts(pg)
        await pg.click('#rec-table [data-del-yes]')
        t = await toast_text(pg)
        gone = api('list', {'dataset': 'students', 'q': 'TEST-QA-0001'}, tok)['data']['total']
        record('Delete', 'Delete needs confirmation, then removes from sheet', 'Confirm prompt, toast, 0 rows left', conf + ' / ' + t + ' / remaining=%d' % gone, 'permanently' in conf and 'deleted' in t and gone == 0)
        c3 = len(api('bootstrap', {}, tok)['data']['data']['students']['rows'])
        record('Delete', 'No real data touched by tests', 'Students back to %d' % totals['students'], c3, c3 == totals['students'])

        # ---------------------------------------------------------------- settings shared for all users
        await goto_view(pg, 'settings')
        await pg.fill('#set-min-att', '80')
        await clear_toasts(pg)
        await pg.click('#set-save')
        t = await toast_text(pg)
        s = api('getSettings', {}, tok)['data']
        record('Settings', 'Settings saved to Settings sheet', 'minAttendance 80 on server', s['minAttendance'], 'saved' in t and s['minAttendance'] == 80)
        await pg.fill('#set-att-danger', '90'); await pg.fill('#set-att-warn', '80')
        await pg.click('#set-save'); await pg.wait_for_timeout(300)
        m = await pg.inner_text('#set-msg')
        record('Validation', 'Settings: danger above warning rejected', 'Inline error, nothing saved', m, 'must not be higher' in m and api('getSettings', {}, tok)['data']['bands']['att'][0] != 90)
        await signout(pg)
        await login(pg, 'hod.me', 'hod123')
        txt = await pg.inner_text('#hod-alerts')
        record('Settings', 'Other users see the new threshold', 'HOD alerts mention 80%', txt.split('\n')[0], '80%' in txt)
        await signout(pg)
        await login(pg, 'admin', 'admin123')
        await goto_view(pg, 'settings')
        await clear_toasts(pg)
        await pg.click('#set-reset')
        await toast_text(pg)
        record('Settings', 'Reset to defaults', 'minAttendance 75', api('getSettings', {}, tok)['data']['minAttendance'], api('getSettings', {}, tok)['data']['minAttendance'] == 75)

        # ---------------------------------------------------------------- upload log + users
        await goto_view(pg, 'upload_log', 1500)
        rows = await pg.locator('#log-tbl tbody tr').count()
        record('Logs', 'Upload log read from UploadLog sheet', '7 imports listed', rows, rows == 7)
        await goto_view(pg, 'users', 1500)
        rows = await pg.locator('#users-tbl tbody tr').count()
        hashes = 'password_hash' in await pg.content()
        record('Users', 'User list from Users sheet, no hashes exposed', '8 accounts', rows, rows == 8 and not hashes)

        # ---------------------------------------------------------------- persistence
        await goto_view(pg, 'data_health', 800)
        await pg.reload()
        await pg.wait_for_selector('#vt', timeout=30000)
        await pg.wait_for_timeout(500)
        tr = await pg.locator('.kpi').nth(1).inner_text()
        record('Persistence', 'Browser refresh keeps session and data', '{:,} records'.format(sum(totals.values())), tr.replace('\n', ' '), '{:,}'.format(sum(totals.values())) in tr)
        ls = await pg.evaluate("Object.keys(localStorage)")
        record('Persistence', 'No data stored in localStorage', 'Only the theme key', ls, set(ls) <= {'iaed.theme.v1'})

        # ---------------------------------------------------------------- network failure handling
        ctl(failNext=2)
        await clear_toasts(pg)
        await pg.click('#refresh-data')
        t = await toast_text(pg, 30000)
        record('Resilience', 'Read retries after 2 dropped connections', 'Refresh succeeds', t, 'refreshed' in t)
        ctl(failNext=20)
        await clear_toasts(pg)
        await pg.click('#refresh-data')
        t = await toast_text(pg, 30000)
        ctl(failNext=0)
        record('Resilience', 'Server unreachable shows an error, no fake success', 'Error toast', t, 'Could not reach the server' in t and 'refreshed' not in t)

        await goto_view(pg, 'records', 1500)
        await pg.click('#rec-add')
        await pg.fill('#rf-student_id', 'TEST-QA-0002'); await pg.select_option('#rf-department', 'CSE'); await pg.fill('#rf-semester', '1'); await pg.fill('#rf-attendance_pct', '80')
        ctl(failNext=2)   # request never reaches the backend (Chrome may re-send once on its own)
        await clear_toasts(pg)
        await pg.click('#rf-save')
        await pg.wait_for_function("document.getElementById('rf-msg') && document.getElementById('rf-msg').textContent.length > 0", timeout=30000)
        ctl(failNext=0)
        m = await pg.inner_text('#rf-msg')
        okt = await pg.locator('.toast.ok').count()
        exists = api('list', {'dataset': 'students', 'q': 'TEST-QA-0002'}, tok)['data']['total']
        record('Resilience', 'Write that never reached the server', 'Honest "could not confirm" message, no success toast, nothing saved', m + ' (rows=%d)' % exists, 'Could not confirm' in m and okt == 0 and exists == 0)

        await pg.wait_for_timeout(1500)
        ctl(dropAfterNext=1)   # saved on the server, response lost
        await clear_toasts(pg)
        await pg.click('#rf-save')
        await pg.wait_for_function("(document.getElementById('rf-msg') && document.getElementById('rf-msg').textContent.length > 0) || document.querySelector('.toast')", timeout=30000)
        ctl(dropAfterNext=0)
        await pg.wait_for_timeout(800)
        msg = (await pg.inner_text('#rf-msg')) if await pg.locator('#rf-msg').count() else ''
        toasts = ' | '.join(await pg.locator('.toast').all_inner_texts())
        exists = api('list', {'dataset': 'students', 'q': 'TEST-QA-0002'}, tok)['data']['total']
        honest = ('Added to Google Sheets' in toasts) or ('Could not confirm' in msg)
        record('Resilience', 'Write saved but response lost (browser re-sends)', 'Exactly 1 row; UI reports success or "could not confirm", never a false error', (toasts or msg)[:120] + ' (rows=%d)' % exists, exists == 1 and honest and 'already exists' not in msg)
        if await pg.locator('#rf-cancel').count(): await pg.click('#rf-cancel')
        t2 = api('list', {'dataset': 'students', 'q': 'TEST-QA-0002'}, tok)['data']['rows']
        for r in t2: api('delete', {'dataset': 'students', 'id': r['_id'], 'confirm': True}, tok)

        await pg.click('#rec-add')
        await pg.fill('#rf-student_id', 'TEST-QA-0003'); await pg.select_option('#rf-department', 'CSE'); await pg.fill('#rf-semester', '1'); await pg.fill('#rf-attendance_pct', '80')
        ctl(lockBusy=True)
        await clear_toasts(pg)
        await pg.click('#rf-save')
        await pg.wait_for_function("document.getElementById('rf-msg') && /busy/.test(document.getElementById('rf-msg').textContent)", timeout=30000)
        ctl(lockBusy=False)
        exists = api('list', {'dataset': 'students', 'q': 'TEST-QA-0003'}, tok)['data']['total']
        record('Resilience', 'Database busy (lock) reported, nothing written', 'Busy message, 0 rows', await pg.inner_text('#rf-msg') + ' (rows=%d)' % exists, exists == 0)
        await pg.click('#rf-cancel')

        # ---------------------------------------------------------------- session expiry
        await pg.evaluate("sessionStorage.setItem('iaed.token.v1', 'f'.repeat(64))")
        await pg.click('#refresh-data')
        await pg.wait_for_selector('#lg-user', timeout=20000)
        e = await pg.inner_text('#lg-err')
        record('Security', 'Expired session returns to sign-in', 'Session expired message', e, 'expired' in e)

        # ---------------------------------------------------------------- HOD + student scoping in the UI
        await login(pg, 'hod.cse', 'hod123')
        await goto_view(pg, 'students_at_risk', 800)
        row = await pg.locator('#risk-table tbody tr').first.inner_text()
        record('Roles', 'HOD sees own-department students by name', 'Named CSE rows', row.split('\t')[:2], len(row) > 10)
        await goto_view(pg, 'faculty', 700)
        sub = await pg.inner_text('#vs')
        record('Roles', 'HOD faculty page scoped to own department', 'Subtitle mentions CSE', sub, '(CSE)' in sub)
        await pg.evaluate("location.hash = 'records'")
        await pg.wait_for_timeout(600)
        record('Roles', 'HOD cannot open admin pages', 'Redirected to home', await pg.evaluate('location.hash'), await pg.evaluate('location.hash') == '#my_department')
        await signout(pg)

        await login(pg, '2410030001', 'student123')
        await goto_view(pg, 'my_results', 900)
        bars = await pg.locator('#st-marks-chart svg rect.bar').count()
        record('Bug fix D2', 'Student results chart renders without SVG errors', 'Bars drawn, 0 console errors', '%d bars' % bars, bars > 0 and not any('NaN' in c for c in console_errors), fix='fmt returns a string')
        rres = await pg.evaluate("1")
        await signout(pg)

        # ---------------------------------------------------------------- create account (request) → admin approval
        await pg.goto(BASE)
        await pg.wait_for_selector('#lg-signup')
        await pg.click('#lg-signup')
        await pg.wait_for_selector('#signup-form')
        await pg.select_option('#su-role', 'hod')
        await pg.wait_for_function("document.querySelectorAll('#su-dept option').length > 2", timeout=20000)
        await pg.click('#su-submit')
        n_err = await pg.locator('#signup-form .field-err:not(:empty)').count()
        record('Sign-up', 'Empty request form shows field errors and sends nothing', '>= 4 field errors', n_err, n_err >= 4)
        await pg.fill('#su-name', 'QA Test Head')
        await pg.fill('#su-user', 'admin')
        await pg.select_option('#su-dept', 'ME')
        await pg.fill('#su-email', 'qa.head@example.com')
        await pg.fill('#su-pass', 'qa-hod-pass1')
        await pg.fill('#su-pass2', 'qa-hod-pass2')
        await pg.click('#su-submit')
        mismatch = await pg.inner_text('#su-pass2-err')
        record('Sign-up', 'Passwords that differ are caught before sending', 'do not match', mismatch, 'do not match' in mismatch)
        await pg.fill('#su-pass2', 'qa-hod-pass1')
        await pg.click('#su-submit')
        await pg.wait_for_function("document.getElementById('su-user-err') && document.getElementById('su-user-err').textContent.length > 0", timeout=30000)
        taken = await pg.inner_text('#su-user-err')
        record('Sign-up', 'Server refuses a username already in use (shown on the field)', 'Already in use', taken, 'in use' in taken.lower())
        await pg.fill('#su-user', 'test-qa.hod')
        await pg.click('#su-submit')
        await pg.wait_for_selector('#su-done', timeout=30000)
        sent = await pg.inner_text('.login-form')
        record('Sign-up', 'Request sent confirmation only after the server saved it', 'Request sent + username', sent[:80], 'Request sent' in sent and 'test-qa.hod' in sent)
        await pg.screenshot(path=os.path.join(SHOTS, 'desktop_signup_sent.png'))
        await pg.click('#su-done')
        await login(pg, 'test-qa.hod', 'qa-hod-pass1', expect_app=False)
        await pg.wait_for_function("document.getElementById('lg-err').textContent.length > 0", timeout=30000)
        early = await pg.inner_text('#lg-err')
        record('Sign-up', 'Cannot sign in before an admin approves', 'Invalid username or password', early, 'Invalid' in early)
        r2 = api('signup', {'role': 'director', 'display_name': 'QA Reject Me', 'username': 'test-qa.reject', 'password': 'qa-reject-pass1'})
        record('Sign-up', 'Second request accepted by the API', 'ok', r2.get('ok'), r2.get('ok') is True)

        await login(pg, 'admin', 'admin123')
        await goto_view(pg, 'settings', 800)
        await pg.wait_for_selector('[data-rok]', timeout=30000)
        pill = await pg.inner_text('#req-count')
        record('Settings', 'Account requests list shows the waiting requests', '2 waiting', pill, pill.strip() == '2')
        await pg.screenshot(path=os.path.join(SHOTS, 'desktop_admin_settings_requests.png'), full_page=False)
        row = pg.locator('tr', has_text='test-qa.hod')
        await row.locator('[data-rok]').click()
        t = await toast_text(pg, 30000)
        record('Settings', 'Approve creates the account (toast after the server confirms)', 'can now sign in as Head of Department (ME)', t, 'can now sign in' in t and '(ME)' in t)
        await clear_toasts(pg)
        await pg.wait_for_selector('tr:has-text("test-qa.reject") [data-rrej]', timeout=30000)
        await pg.locator('tr', has_text='test-qa.reject').locator('[data-rrej]').click()
        await pg.click('[data-rno]')
        t = await toast_text(pg, 30000)
        record('Settings', 'Reject needs a second click and then refuses sign-in', 'rejected', t, 'rejected' in t)
        await clear_toasts(pg)
        await pg.wait_for_function("document.getElementById('req-count') && document.getElementById('req-count').hidden", timeout=30000)
        recent = await pg.locator('#req-box details summary').inner_text()
        record('Settings', 'Decided requests move to Recent decisions', 'Recent decisions (2)', recent, '(2)' in recent)
        await signout(pg)
        await login(pg, 'test-qa.hod', 'qa-hod-pass1')
        who = await pg.evaluate("[App.S.user.role, App.S.user.dept].join(' ')")
        record('Sign-up', 'Approved person signs in with the password they chose', 'hod ME', who, who == 'hod ME')
        await signout(pg)
        await login(pg, 'test-qa.reject', 'qa-reject-pass1', expect_app=False)
        await pg.wait_for_function("document.getElementById('lg-err').textContent.length > 0", timeout=30000)
        record('Sign-up', 'Rejected person cannot sign in', 'Invalid username or password', await pg.inner_text('#lg-err'), 'Invalid' in await pg.inner_text('#lg-err'))

        # ---------------------------------------------------------------- import from a Google Sheet link
        EXT = 'https://docs.google.com/spreadsheets/d/1ZZtestExternalSheetForImportAbCdEf012345/edit#gid=0'
        await login(pg, 'admin', 'admin123')
        await goto_view(pg, 'settings', 800)
        await pg.fill('#sh-url', 'https://example.com/not-a-sheet')
        await pg.click('#sh-check')
        await pg.wait_for_selector('#sh-box .msg.err', timeout=30000)
        record('Sheet import', 'A link that is not a Google Sheet is refused', 'Paste the full Google Sheets link', await pg.inner_text('#sh-box .msg.err'), 'Google Sheets link' in await pg.inner_text('#sh-box .msg.err'))
        await pg.fill('#sh-url', 'https://docs.google.com/spreadsheets/d/1NoAccessSheetIdAbCdEfGhIjKlMn/edit')
        await pg.click('#sh-check')
        await pg.wait_for_function("(document.querySelector('#sh-box .msg.err')||{}).textContent && document.querySelector('#sh-box .msg.err').textContent.indexOf('Could not open') >= 0", timeout=30000)
        record('Sheet import', 'A sheet the app cannot open explains how to share it', 'Could not open … share', 'shown', True)
        await pg.fill('#sh-url', EXT)
        await pg.click('#sh-check')
        await pg.wait_for_selector('#sh-tab', timeout=30000)
        ds_sel = await pg.eval_on_selector('#sh-ds', 'e => e.value')
        chips = await pg.locator('#sh-box .map-list li').all_inner_texts()
        record('Sheet import', 'Tabs listed; best dataset picked; headings matched', 'students; Roll No → Roll number; Hostel unused', '%s; %s' % (ds_sel, ', '.join(chips)), ds_sel == 'students' and 'Roll No → Roll number' in chips and 'Hostel' in chips)
        await pg.screenshot(path=os.path.join(SHOTS, 'desktop_admin_settings_sheet_import.png'), full_page=False)
        await pg.select_option('#sh-tab', 'Notes')
        dis = await pg.eval_on_selector('#sh-import', 'e => e.disabled')
        record('Sheet import', 'Import is blocked when required columns are missing', 'button disabled', dis, dis is True)
        await pg.select_option('#sh-tab', '2027 intake')
        await pg.click('#sh-import')
        await pg.wait_for_function("(document.querySelector('#sh-box .msg')||{}).textContent && /added/.test(document.querySelector('#sh-box .msg').textContent)", timeout=60000)
        res = await pg.inner_text('#sh-box .msg')
        record('Sheet import', 'Import saves valid rows and points at the bad row by its sheet row number', '3 added … Row 5', res[:160], '3 added' in res and 'Row 5' in res)
        lst = api('list', {'dataset': 'students', 'q': 'zzt27'}, api('login', {'username': 'admin', 'password': 'admin123'})['data']['token'])['data']
        record('Sheet import', 'Imported rows are in the Students sheet', '3 rows', lst['total'], lst['total'] == 3)
        await clear_toasts(pg)
        await pg.click('#sh-import')
        await pg.wait_for_function("(document.querySelector('#sh-box .msg')||{}).textContent && /3 unchanged/.test(document.querySelector('#sh-box .msg').textContent)", timeout=60000)
        record('Sheet import', 'Importing the same tab again adds no copies', '0 added, 3 unchanged', await pg.inner_text('#sh-box .msg'), '0 added' in await pg.inner_text('#sh-box .msg'))
        await signout(pg)
        tok = api('login', {'username': 'admin', 'password': 'admin123'})['data']['token']
        for r in lst['rows']:
            api('delete', {'dataset': 'students', 'id': r['_id'], 'confirm': True}, tok)
        ctl(deleteUsers=['test-qa.hod'])
        left = api('list', {'dataset': 'students', 'q': 'zzt27'}, tok)['data']['total']
        record('Sheet import', 'Test rows and test account removed after the check', '0 rows left', left, left == 0)

        # ---------------------------------------------------------------- mobile
        mob = await browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
        mp = await mob.new_page()
        mp.on('pageerror', lambda e: console_errors.append('PAGEERROR(mobile) ' + str(e)))
        overflow = []
        for u, pw, views in [('director', 'director123', ['executive_summary', 'dept_comparison']), ('admin', 'admin123', ['records', 'upload_data', 'data_health', 'settings']), ('hod.me', 'hod123', ['students_at_risk']), ('2410030001', 'student123', ['my_results'])]:
            await login(mp, u, pw)
            for v in views:
                await goto_view(mp, v, 1200)
                ov = await mp.evaluate("document.documentElement.scrollWidth - window.innerWidth")
                if ov > 2: overflow.append('%s/%s +%dpx' % (u, v, ov))
                await mp.screenshot(path=os.path.join(SHOTS, 'mobile_%s_%s.png' % (u.replace('.', '_'), v)), full_page=False)
            await signout(mp)
        await mp.goto(BASE.replace('app.html', ''))
        await mp.wait_for_timeout(800)
        ov = await mp.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        if ov > 2: overflow.append('landing +%dpx' % ov)
        await mp.goto(BASE + '?signup')
        await mp.wait_for_selector('#signup-form')
        await mp.select_option('#su-role', 'hod')
        await mp.wait_for_timeout(1500)
        ov = await mp.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        if ov > 2: overflow.append('signup +%dpx' % ov)
        await mp.screenshot(path=os.path.join(SHOTS, 'mobile_signup.png'), full_page=False)
        await mp.goto(BASE.replace('app.html', ''))
        await mp.wait_for_timeout(800)
        await mp.click('#menu-btn')
        record('Responsive', 'Landing hamburger menu opens on mobile', 'aria-expanded true', await mp.get_attribute('#menu-btn', 'aria-expanded'), await mp.get_attribute('#menu-btn', 'aria-expanded') == 'true')
        await mp.screenshot(path=os.path.join(SHOTS, 'mobile_landing_menu.png'))
        record('Responsive', 'Mobile 390px: no horizontal page overflow', 'No overflow', overflow or 'none', not overflow)
        await mob.close()

        # ---------------------------------------------------------------- desktop screenshots, dark mode
        for u, pw, views in [('admin', 'admin123', ['data_health', 'records', 'upload_data', 'users', 'upload_log']), ('director', 'director123', ['executive_summary', 'faculty']), ('hod.cse', 'hod123', ['my_department']), ('2410030001', 'student123', ['my_results'])]:
            await login(pg, u, pw)
            for v in views:
                await goto_view(pg, v, 1300)
                await pg.screenshot(path=os.path.join(SHOTS, 'desktop_%s_%s.png' % (u.replace('.', '_'), v)), full_page=True)
            await signout(pg)
        await pg.goto(BASE.replace('app.html', ''))
        await pg.wait_for_timeout(1500)
        await pg.screenshot(path=os.path.join(SHOTS, 'desktop_landing.png'), full_page=False)
        await login(pg, '2410030001', 'student123')
        await goto_view(pg, 'my_profile', 1500)
        wel = await pg.locator('.welcome').count()
        rings = await pg.locator('.welcome .ring').count()
        record('Student', 'Student welcome section with progress rings', 'welcome + 2 rings', '%d welcome, %d rings' % (wel, rings), wel == 1 and rings == 2)
        await pg.screenshot(path=os.path.join(SHOTS, 'desktop_student_profile.png'), full_page=True)
        await signout(pg)
        await pg.click('[data-set-theme="dark"]')
        await login(pg, 'director', 'director123')
        await pg.wait_for_timeout(600)
        await pg.screenshot(path=os.path.join(SHOTS, 'desktop_director_dark.png'))
        record('Responsive', 'Dark theme still works', 'data-theme=dark', await pg.evaluate("document.documentElement.getAttribute('data-theme')"), await pg.evaluate("document.documentElement.getAttribute('data-theme')") == 'dark')
        await pg.click('[data-set-theme="light"]')

        # ---------------------------------------------------------------- transport + console
        c = ctl()
        record('Backend', 'No CORS preflight sent (Apps Script cannot answer one)', '0 OPTIONS requests', c['preflights'], c['preflights'] == 0)
        record('Backend', 'No formula written to the sheet', 'formulaWrites 0', c['stats']['formulaWrites'], c['stats']['formulaWrites'] == 0)
        record('Frontend', 'Browser console has no errors', '0 errors', console_errors[:3] or 'none', not console_errors)
        await browser.close()

    passed = sum(1 for r in results if r['result'] == 'PASS')
    summary = {'run_at': time.strftime('%Y-%m-%d %H:%M:%S'), 'seconds': round(time.time() - started, 1), 'total': len(results), 'passed': passed, 'failed': len(results) - passed}
    with open(os.path.join(OUT, 'e2e-results.json'), 'w') as f:
        json.dump({'summary': summary, 'results': results}, f, indent=2)
    print(json.dumps(summary))
    sys.exit(0 if passed == len(results) else 1)


asyncio.run(main())
