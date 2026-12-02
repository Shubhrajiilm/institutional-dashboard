"""
Live QA against the REAL Google Apps Script deployment.

  LIVE_API_URL=https://script.google.com/macros/s/.../exec node tests/dev-server.js   (serves frontend → live API)
  LIVE_API_URL=... python3 tests/live_test.py --original path/to/original/frontend

Assumes the sample data is already loaded. Creates one TEST-QA-LIVE record and deletes it again.
Results: tests/results/live-results.json
"""
import asyncio, json, os, sys, time, urllib.request
from playwright.async_api import async_playwright

URL = os.environ['LIVE_API_URL']
BASE = 'http://127.0.0.1:8080/app.html'
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'results'); SHOTS = os.path.join(OUT, 'screenshots-live')
os.makedirs(SHOTS, exist_ok=True)
ORIGINAL = sys.argv[sys.argv.index('--original') + 1] if '--original' in sys.argv else None
results, console_errors, timings = [], [], {}


def record(area, feature, expected, actual, passed, details=''):
    results.append({'area': area, 'feature': feature, 'expected': expected, 'actual': str(actual), 'result': 'PASS' if passed else 'FAIL', 'details': details})
    print(('PASS ' if passed else 'FAIL ') + area + ' | ' + feature + ' | ' + str(actual)[:150])


def api(action, payload=None, token=None):
    r = urllib.request.Request(URL, data=json.dumps({'action': action, 'payload': payload or {}, 'token': token}).encode(), headers={'Content-Type': 'text/plain'})
    return json.loads(urllib.request.urlopen(r, timeout=300).read())


async def login(pg, u, p):
    await pg.goto(BASE)
    await pg.wait_for_selector('#lg-user')
    await pg.fill('#lg-user', u); await pg.fill('#lg-pass', p)
    t = time.time()
    await pg.click('#lg-submit')
    await pg.wait_for_selector('#vt', timeout=90000)
    await pg.wait_for_selector('#busy', state='detached', timeout=90000)
    timings['sign-in to dashboard (' + u + ')'] = round(time.time() - t, 1)
    await pg.wait_for_timeout(500)


async def view(pg, v, wait=800):
    await pg.evaluate("v => location.hash = v", v)
    await pg.wait_for_function("v => location.hash === '#' + v", arg=v)
    await pg.wait_for_timeout(wait)


async def text_of(pg, v):
    if v == 'my_results':
        return await pg.locator('.kpis').inner_text() + '\n' + await pg.locator('table.data').inner_text()
    return await pg.evaluate("""() => { const c = document.querySelector('#view').cloneNode(true); c.querySelectorAll('svg').forEach(s => s.remove()); return c.innerText || c.textContent; }""")


def norm(t):
    return '\n'.join(l.strip() for l in t.splitlines() if l.strip())


async def toast(pg, timeout=90000):
    await pg.wait_for_selector('.toast', timeout=timeout)
    return ' | '.join(await pg.locator('.toast').all_inner_texts())


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])

        orig = {}
        if ORIGINAL:
            op = await b.new_page(viewport={'width': 1366, 'height': 900})
            await op.goto('file://' + os.path.abspath(ORIGINAL) + '/index.html')
            for u, pw, vs in [('director', 'director123', ['executive_summary', 'admissions', 'dept_comparison']), ('hod.cse', 'hod123', ['my_department']), ('2410030001', 'student123', ['my_results'])]:
                await op.fill('#lg-user', u); await op.fill('#lg-pass', pw); await op.click('button[type=submit]'); await op.wait_for_timeout(400)
                for v in vs:
                    await op.evaluate("v => location.hash = v", v); await op.wait_for_timeout(400)
                    orig[u + '/' + v] = await text_of(op, v)
                await op.click('#signout'); await op.wait_for_timeout(200)
            await op.close()

        pg = await b.new_page(viewport={'width': 1366, 'height': 900})
        pg.set_default_timeout(90000)
        pg.on('console', lambda m: console_errors.append(m.text) if m.type == 'error' and 'favicon' not in m.text and 'Failed to load resource' not in m.text else None)
        pg.on('pageerror', lambda e: console_errors.append('PAGEERROR ' + str(e)))
        await pg.route('**/favicon.ico', lambda r: r.fulfill(status=204, body=''))

        await pg.goto(BASE)
        await pg.wait_for_selector('#lg-srv.good, #lg-srv.bad, #lg-srv.warn', timeout=60000)
        s = await pg.inner_text('#lg-srv')
        record('Live backend', 'Sign-in page reaches the Google deployment', 'Connected', s, 'Connected' in s)

        await login(pg, 'admin', 'admin123')
        await pg.wait_for_function("document.querySelector('#dh-stats .kpi b') && document.querySelector('#dh-stats .kpi b').textContent !== '…'", timeout=90000)
        tr = (await pg.locator('.kpi').nth(1).inner_text()).replace('\n', ' ')
        record('Live data', 'Admin sees all records from Google Sheets', '9,890 records', tr, '9,890' in tr)
        await pg.screenshot(path=os.path.join(SHOTS, 'live_admin_data_health.png'), full_page=True)

        tok = api('login', {'username': 'admin', 'password': 'admin123'})['data']['token']
        # CRUD through the UI against the real sheet
        await view(pg, 'records', 1500)
        await pg.wait_for_function("document.querySelector('#rec-table .pager span')", timeout=90000)
        await pg.click('#rec-add')
        await pg.fill('#rf-student_id', 'TEST-QA-LIVE'); await pg.fill('#rf-name', 'Live QA Student')
        await pg.select_option('#rf-department', 'CSE'); await pg.fill('#rf-semester', '3'); await pg.fill('#rf-attendance_pct', '70')
        t = time.time(); await pg.click('#rf-save'); msg = await toast(pg); timings['create record'] = round(time.time() - t, 1)
        found = api('list', {'dataset': 'students', 'q': 'TEST-QA-LIVE'}, tok)['data']
        record('Live CRUD', 'Create from form writes to the Students sheet', '1 row with _id', msg + ' / rows=%d' % found['total'], 'Added' in msg and found['total'] == 1)

        await pg.fill('#rec-q', 'TEST-QA-LIVE')
        await pg.wait_for_function("document.querySelector('#rec-table').innerText.includes('TEST-QA-LIVE') && document.querySelectorAll('#rec-table tbody tr').length === 1", timeout=90000)
        await pg.click('#rec-table [data-edit]')
        await pg.wait_for_selector('#rf-attendance_pct')
        await pg.fill('#rf-attendance_pct', '88')
        await pg.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        t = time.time(); await pg.click('#rf-save'); msg = await toast(pg); timings['update record'] = round(time.time() - t, 1)
        rec = api('list', {'dataset': 'students', 'q': 'TEST-QA-LIVE'}, tok)['data']['rows'][0]
        record('Live CRUD', 'Edit updates the sheet row', 'attendance 88', rec['attendance_pct'], 'Updated' in msg and rec['attendance_pct'] == 88)

        await pg.wait_for_function("document.querySelector('#rec-table [data-del]')", timeout=90000)
        await pg.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
        await pg.click('#rec-table [data-del]'); await pg.click('#rec-table [data-del-yes]')
        await pg.wait_for_function("Array.from(document.querySelectorAll('.toast')).some(t => /deleted/.test(t.textContent))", timeout=90000)
        msg = await toast(pg)
        gone = api('list', {'dataset': 'students', 'q': 'TEST-QA-LIVE'}, tok)['data']['total']
        record('Live CRUD', 'Delete removes the row (test data cleaned up)', '0 rows', gone, gone == 0)

        await pg.reload(); await pg.wait_for_selector('#vt', timeout=90000); await pg.wait_for_selector('#busy', state='detached', timeout=90000)
        record('Live data', 'Refresh keeps session and data', 'Still signed in', await pg.inner_text('#vt'), await pg.locator('#vt').count() == 1)
        await pg.click('#signout')

        for u, pw, vs in [('director', 'director123', ['executive_summary', 'admissions', 'dept_comparison']), ('hod.cse', 'hod123', ['my_department']), ('2410030001', 'student123', ['my_results'])]:
            await login(pg, u, pw)
            for v in vs:
                await view(pg, v, 900)
                await pg.screenshot(path=os.path.join(SHOTS, 'live_%s_%s.png' % (u.replace('.', '_'), v)), full_page=True)
                if orig:
                    a, n = norm(orig[u + '/' + v]), norm(await text_of(pg, v))
                    diff = ''
                    if a != n:
                        A, B = a.splitlines(), n.splitlines()
                        for i in range(max(len(A), len(B))):
                            if i >= len(A) or i >= len(B) or A[i] != B[i]:
                                diff = 'line %d: original=%r live=%r' % (i, A[i] if i < len(A) else None, B[i] if i < len(B) else None); break
                    record('Live parity', '%s %s identical to original frontend' % (u, v), 'identical', 'identical' if a == n else diff, a == n)
            await pg.click('#signout')

        record('Live frontend', 'No console errors', 'none', console_errors[:3] or 'none', not console_errors)
        await b.close()

    passed = sum(1 for r in results if r['result'] == 'PASS')
    summary = {'run_at': time.strftime('%Y-%m-%d %H:%M:%S'), 'api': URL, 'total': len(results), 'passed': passed, 'failed': len(results) - passed, 'timings_seconds': timings}
    json.dump({'summary': summary, 'results': results}, open(os.path.join(OUT, 'live-results.json'), 'w'), indent=2)
    print(json.dumps(summary, indent=1))


asyncio.run(main())
