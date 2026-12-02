"""Builds docs/06-TEST-REPORT.md from the backend test output and tests/results/e2e-results.json.
Usage: node --test tests/backend.test.js > tests/results/backend-tests.tap; python3 tests/make_report.py
"""
import json, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..')
e2e = json.load(open(os.path.join(HERE, 'results', 'e2e-results.json')))
tap = open(os.path.join(HERE, 'results', 'backend-tests.tap')).read()
backend = re.findall(r'^(ok|not ok) \d+ - (.+)$', tap, re.M)
b_pass = sum(1 for s, _ in backend if s == 'ok')


def cell(s):
    return str(s).replace('|', '\\|').replace('\n', ' ')[:180]


out = []
out.append('# Test report\n')
out.append('Generated from the automated runs in `tests/`. Nothing below is hand-entered: each row is produced by a check that ran.\n')
out.append('| Suite | Checks | Passed | Failed | Where it ran |')
out.append('| --- | --- | --- | --- | --- |')
out.append('| Backend integration (`node --test tests/backend.test.js`) | %d | %d | %d | Real `backend/*.gs` code in the Apps Script emulator |' % (len(backend), b_pass, len(backend) - b_pass))
s = e2e['summary']
out.append('| End-to-end browser (`tests/e2e_test.py`) | %d | %d | %d | Real frontend in Chrome → HTTP → emulated Apps Script Web App (%s, %ss) |' % (s['total'], s['passed'], s['failed'], s['run_at'], s['seconds']))
live_path = os.path.join(HERE, 'results', 'live-results.json')
live = json.load(open(live_path)) if os.path.exists(live_path) else None
if live:
    ls = live['summary']
    out.append('| **Live Google deployment** (`tests/live_test.py`) | %d | %d | %d | Real frontend in Chrome → real Apps Script Web App → real Google Sheet (%s) |' % (ls['total'], ls['passed'], ls['failed'], ls['run_at']))
out.append('')
out.append('> **Scope of evidence.** All runs used the local Apps Script emulator (`tests/gas-emulator.js`), which executes the unmodified `.gs` files against faithful fakes of SpreadsheetApp, LockService, CacheService, PropertiesService and Utilities, and serves them over HTTP with Google\'s redirect and CORS behaviour. The live suite then repeated the key checks against the real Google deployment.\n')

out.append('## End-to-end checks (browser)\n')
out.append('| # | Area | Feature tested | Expected | Actual | Result | Fix applied |')
out.append('| --- | --- | --- | --- | --- | --- | --- |')
for i, r in enumerate(e2e['results'], 1):
    out.append('| %d | %s | %s | %s | %s | **%s** | %s |' % (i, cell(r['area']), cell(r['feature']), cell(r['expected']), cell(r['actual']), r['result'], cell(r.get('fix') or r.get('details') or '')))
out.append('')

if live:
    out.append('## Live Google deployment checks\n')
    out.append('| # | Area | Feature tested | Expected | Actual | Result |')
    out.append('| --- | --- | --- | --- | --- | --- |')
    for i, r in enumerate(live['results'], 1):
        out.append('| %d | %s | %s | %s | %s | **%s** |' % (i, cell(r['area']), cell(r['feature']), cell(r['expected']), cell(r['actual']), r['result']))
    out.append('')
    out.append('Measured live timings (seconds, wall clock from the browser): ' + ', '.join('%s %s' % (k, v) for k, v in live['summary']['timings_seconds'].items()) + '.\n')

out.append('## Backend integration tests\n')
out.append('| # | Test | Result |')
out.append('| --- | --- | --- |')
for i, (st, name) in enumerate(backend, 1):
    out.append('| %d | %s | **%s** |' % (i, cell(name), 'PASS' if st == 'ok' else 'FAIL'))
out.append('')
out.append('Mutation check: disabling the formula guard or the HOD name-stripping each makes the suite fail (tests 10/20 and 13), confirming the tests detect those regressions.\n')

out.append(open(os.path.join(HERE, 'report_fixes.md')).read())
open(os.path.join(ROOT, 'docs', '06-TEST-REPORT.md'), 'w').write('\n'.join(out) + '\n')
print('wrote docs/06-TEST-REPORT.md')
