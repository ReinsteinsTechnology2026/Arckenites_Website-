/* Run from repository root: node backend/tests/app_launcher_unit.test.cjs
   Unit tests for the App launcher registry (js/app-registry.js) and the
   additive ArckAuth.requireAnyRole helper (js/auth.js). No browser, no network. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const site = path.resolve(__dirname, '../../arckenites-orange');
const R = require(path.join(site, 'js/app-registry.js'));

let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
const mk = (o = {}) => ({ id: 'x', name: 'X', shortName: 'X', description: 'd', category: 'c', icon: 'fa-x',
  url: 'https://console.aws.amazon.com/', enabled: true, roles: ['student', 'staff'], order: 1, ...o });

const EXPECTED = [
  ['aws', 'Amazon Web Services', 'https://console.aws.amazon.com/', 10],
  ['pnet', 'Pnet', 'http://192.168.1.9/', 20],
  ['drawio', 'Draw.io', 'https://app.diagrams.net/', 30],
  ['vscode', 'VS Code', 'https://vscode.dev/', 40],
  ['gcp', 'GCP', 'https://console.cloud.google.com/', 50],
  ['azure-devops', 'Azure DevOps', 'https://dev.azure.com/', 60],
  ['github-codespaces', 'GitHub Codespaces', 'https://github.com/codespaces', 70],
];
t('exactly seven enabled apps, in the approved order, with exact names, destinations and order values', () => {
  assert.equal(R.APPS.length, 7);
  assert.equal(R.APPS.filter((a) => a.enabled).length, 7);
  assert.deepEqual(R.APPS.map((a) => [a.id, a.name, a.url, a.order]), EXPECTED);
  for (let i = 1; i < R.APPS.length; i++) assert(R.APPS[i - 1].order < R.APPS[i].order);
  assert.equal(new Set(R.APPS.map((a) => a.id)).size, 7);
});
t('every app is for students and trainers, has a local SVG icon (strict path) and a Font Awesome fallback', () => {
  for (const a of R.APPS) {
    assert.deepEqual([...a.roles].sort(), ['staff', 'student'], a.id);
    assert(/^fa-(brands|solid) fa-[a-z0-9-]+$/.test(a.icon), a.id + ' fallback icon');
    if (a.id !== 'aws' && a.id !== 'pnet') {
      assert(/^assets\/app-icons\/[a-z0-9-]+\.svg$/.test(a.iconSrc), a.id + ' iconSrc');
      assert(fs.existsSync(path.join(site, a.iconSrc)), a.id + ' icon file exists');
      const svg = fs.readFileSync(path.join(site, a.iconSrc), 'utf8');
      assert(!/<script|on[a-z]+\s*=|href\s*=|xlink|<image|<foreignObject|https?:/i.test(svg.replace('http://www.w3.org/2000/svg', '')), a.id + ' svg is static and self-contained');
    }
  }
});
t('Visual Studio is NOT registered (needs a real remote lab endpoint); a disabled entry can never launch', () => {
  assert(!R.APPS.some((a) => /visual\s*studio|visualstudio|devenv/i.test(a.id + a.name + a.url + (a.description || ''))));
  assert.deepEqual(R.getVisibleApps('student', [mk({ id: 'visualstudio', name: 'Visual Studio', enabled: false, url: 'https://visualstudio.microsoft.com/downloads/' })]), []);
  assert.equal(R.isApprovedUrl('https://visualstudio.microsoft.com/downloads/'), false);
  for (const u of ['vscode://file/c:/x', 'vscode://vscode.git/clone?url=https://evil.example/r.git', 'ms-vscode://x', 'visualstudio://x']) assert.equal(R.isApprovedUrl(u), false, u);
});
t('documentation: VS Code web limits, Codespaces auth/limits/charges, Pnet HTTP are recorded', () => {
  const by = Object.fromEntries(R.APPS.map((a) => [a.id, a]));
  assert(/cannot run a local terminal, compile, execute or debug/.test(by.vscode.description));
  assert(/GitHub sign-in; GitHub usage limits and possible charges apply/.test(by['github-codespaces'].description));
  const src = fs.readFileSync(path.join(site, 'js/app-registry.js'), 'utf8');
  assert(/vscode:\/\/ handler/.test(src) && /intentionally NOT registered/.test(src) && /never creates Codespaces|never\s+creates Codespaces/.test(src.replace(/\s+/g, ' ')));
});
t('Pnet entry: exact name, destination, roles; reachable only via the single HTTP exception', () => {
  const p = R.APPS[1];
  assert.equal(p.id, 'pnet'); assert.equal(p.name, 'Pnet'); assert.equal(p.url, 'http://192.168.1.9/');
  assert.equal(p.icon, 'fa-solid fa-network-wired'); assert.deepEqual([...p.roles].sort(), ['staff', 'student']);
  assert.deepEqual([...R.APPROVED_EXACT_HTTP_URLS], ['http://192.168.1.9/']);
  assert.deepEqual([...R.APPROVED_HOSTS], ['console.aws.amazon.com'], 'HTTPS allow-list unchanged');
  assert(/unencrypted HTTP/.test(p.description) && /network or VPN/.test(p.description), 'description discloses VPN/HTTP limits');
});
t('AWS entry matches the approved specification exactly', () => {
  const a = R.APPS[0];
  assert.equal(a.id, 'aws'); assert.equal(a.name, 'Amazon Web Services'); assert.equal(a.shortName, 'AWS');
  assert.equal(a.category, 'Cloud Computing'); assert.equal(a.buttonLabel, 'Open AWS Console');
  assert.equal(a.description, 'Access the AWS Management Console for cloud computing, practical labs and cloud resource management.');
  assert.equal(a.url, 'https://console.aws.amazon.com/');
  assert.deepEqual([...a.roles].sort(), ['staff', 'student']);
});
t('registry is frozen (cannot be mutated at runtime)', () => {
  'use strict';
  assert.throws(() => { R.APPS[0].url = 'https://evil.example/'; }, TypeError);
  assert.throws(() => { R.APPS.push({}); }, TypeError);
  assert.throws(() => { R.APPROVED_HOSTS.push('evil.example'); }, TypeError);
});
t('All seven apps visible to student and staff, not to admin/community/unknown', () => {
  const ids = EXPECTED.map((e) => e[0]);
  assert.deepEqual(R.getVisibleApps('student').map((a) => a.id), ids);
  assert.deepEqual(R.getVisibleApps('staff').map((a) => a.id), ids);
  for (const r of ['admin', 'community', 'trainer', '', undefined, null]) assert.deepEqual(R.getVisibleApps(r), [], String(r));
});
t('disabled apps are filtered (strictly enabled === true)', () => {
  for (const e of [false, 0, 'true', 1, undefined, null]) assert.deepEqual(R.getVisibleApps('student', [mk({ enabled: e })]), [], String(e));
});
t('role filtering', () => {
  const apps = [mk({ id: 'a', roles: ['student'] }), mk({ id: 'b', roles: ['staff'] }), mk({ id: 'c', roles: [] }), mk({ id: 'd', roles: 'student' })];
  assert.deepEqual(R.getVisibleApps('student', apps).map((a) => a.id), ['a']);
  assert.deepEqual(R.getVisibleApps('staff', apps).map((a) => a.id), ['b']);
});
t('display order is respected and input is not mutated', () => {
  const apps = [mk({ id: 'b', order: 20 }), mk({ id: 'a', order: 5 }), mk({ id: 'c', order: 10 })];
  assert.deepEqual(R.getVisibleApps('student', apps).map((a) => a.id), ['a', 'c', 'b']);
  assert.deepEqual(apps.map((a) => a.id), ['b', 'a', 'c']);
});
t('duplicate ids: only the first is kept', () => {
  assert.equal(R.getVisibleApps('student', [mk({ id: 'a' }), mk({ id: 'a', name: 'Dup' })]).length, 1);
});
t('invalid or unapproved destinations are rejected', () => {
  const bad = ['http://console.aws.amazon.com/', 'javascript:alert(1)', 'data:text/html,hi', '//console.aws.amazon.com/',
    'https://console.aws.amazon.com.evil.example/', 'https://evil.example/console.aws.amazon.com/',
    'https://console.aws.amazon.com@evil.example/', 'https://user:pw@console.aws.amazon.com/',
    'https://console.aws.amazon.com:8443/', 'https://aws.amazon.com/', 'https://evilconsole.aws.amazon.com/',
    'ftp://console.aws.amazon.com/', '', 'console.aws.amazon.com', null, undefined, 42, {}];
  for (const u of bad) {
    assert.equal(R.isApprovedUrl(u), false, String(u));
    assert.deepEqual(R.getVisibleApps('student', [mk({ url: u })]), [], String(u));
  }
  assert.equal(R.isApprovedUrl('https://console.aws.amazon.com/'), true);
  assert.equal(R.isApprovedUrl('https://console.aws.amazon.com/console/home?region=us-east-1'), true);
});
t('Pnet exception allows ONLY the exact URL http://192.168.1.9/', () => {
  assert.equal(R.isApprovedUrl('http://192.168.1.9/'), true);
  const bad = ['http://192.168.1.9', 'http://192.168.1.9:80/', 'http://192.168.1.9:8080/', 'http://192.168.1.9/x', 'http://192.168.1.9//', 'http://192.168.1.9/?a=1',
    'http://192.168.1.9/#x', 'http://user@192.168.1.9/', 'http://user:pw@192.168.1.9/', 'https://192.168.1.9/', 'HTTP://192.168.1.9/', ' http://192.168.1.9/',
    'http://192.168.1.9/ ', 'http://192.168.1.10/', 'http://192.168.1.99/', 'http://192.168.1.0/', 'http://192.168.0.9/', 'http://10.0.0.1/', 'http://172.16.0.1/',
    'http://127.0.0.1/', 'http://localhost/', 'http://[::1]/', 'http://0.0.0.0/', 'http://192.168.001.009/', 'http://0xC0A80109/', 'http://3232235785/',
    'http://192.168.1.9.evil.example/', 'http://evil.example@192.168.1.9/', 'http://evil.example/192.168.1.9/', 'http://192.168.1.9@evil.example/',
    'http://console.aws.amazon.com/', 'http://example.com/', 'ftp://192.168.1.9/', 'javascript:alert(1)', '//192.168.1.9/', '192.168.1.9'];
  for (const u of bad) {
    assert.equal(R.isApprovedUrl(u), false, String(u));
    assert.deepEqual(R.getVisibleApps('student', [mk({ url: u })]), [], String(u));
  }
  assert.equal(R.isApprovedUrl('http://192.168.1.9/', ['console.aws.amazon.com']), true, 'exception is independent of the https host list');
  assert.equal(R.getVisibleApps('student', [mk({ id: 'p', url: 'http://192.168.1.9/' })]).length, 1);
});
t('new HTTPS apps: only the exact approved URLs pass; every other path/query/fragment/port/host is rejected', () => {
  for (const u of ['https://app.diagrams.net/', 'https://vscode.dev/', 'https://console.cloud.google.com/', 'https://dev.azure.com/', 'https://github.com/codespaces']) {
    assert.equal(R.isApprovedUrl(u), true, u);
    assert.equal(R.getVisibleApps('student', [mk({ url: u })]).length, 1, u);
  }
  const bad = ['https://github.com/', 'https://github.com/codespaces/', 'https://github.com/codespaces?x=1', 'https://github.com/codespaces#a', 'https://github.com/ReinsteinsTechnology2026',
    'https://github.com/login', 'https://gist.github.com/codespaces', 'https://app.diagrams.net', 'https://app.diagrams.net/?lightbox=1', 'https://app.diagrams.net:8443/', 'https://app.diagrams.net/x',
    'http://app.diagrams.net/', 'https://www.diagrams.net/', 'https://vscode.dev', 'https://vscode.dev/?vscode-lang=fr', 'https://vscode.dev/#/x', 'https://vscode.dev.evil.example/', 'https://evil.example/vscode.dev/',
    'https://user@vscode.dev/', 'https://user:pw@vscode.dev/', 'https://vscode.dev@evil.example/', 'https://insiders.vscode.dev/', 'https://console.cloud.google.com', 'https://console.cloud.google.com/home',
    'https://cloud.google.com/', 'https://accounts.google.com/', 'https://dev.azure.com', 'https://dev.azure.com/org', 'https://dev.azure.com:443/', 'https://portal.azure.com/', 'https://visualstudio.microsoft.com/downloads/',
    'HTTPS://VSCODE.DEV/', 'https://vscode.dev/ ', ' https://vscode.dev/', 'javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'file:///C:/Windows/System32/cmd.exe', 'ftp://vscode.dev/',
    'vscode://file/x', 'blob:https://vscode.dev/x', 'about:blank', '//vscode.dev/', 'vscode.dev'];
  for (const u of bad) { assert.equal(R.isApprovedUrl(u), false, u); assert.deepEqual(R.getVisibleApps('student', [mk({ url: u })]), [], u); }
  assert.deepEqual([...R.APPROVED_HOSTS], ['console.aws.amazon.com'], 'AWS HTTPS rule unchanged (no new broad hosts)');
  assert.deepEqual([...R.APPROVED_EXACT_HTTP_URLS], ['http://192.168.1.9/'], 'Pnet exception unchanged');
  assert.equal(R.isApprovedUrl('https://console.aws.amazon.com/console/home?region=us-east-1'), true, 'AWS path rule preserved');
  assert.equal(R.isApprovedUrl('http://192.168.1.10/'), false);
  assert.throws(() => { R.APPROVED_EXACT_HTTPS_URLS.push('https://evil.example/'); }, TypeError);
});
t('malformed entries never throw', () => {
  assert.deepEqual(R.getVisibleApps('student', [null, undefined, 5, {}, mk({ id: '' }), mk({ id: 7 })]), []);
});

/* ---- ArckAuth.requireAnyRole (real auth.js, stubbed API/location) ---- */
function authEnv(meResult) {
  const calls = { cleared: 0 };
  const ctx = vm.createContext({
    console, document: { querySelector: () => null, querySelectorAll: () => [], documentElement: { classList: { remove() {} } } },
    window: { location: { href: 'app.html' } },
    ArckAPI: {
      onUnauthorized: null, getToken: () => 'tok', setSession() {}, clearSession() { calls.cleared++; },
      request: async (p) => { if (p !== '/auth/me') throw new Error('unexpected ' + p);
        if (meResult instanceof Error) { if (meResult.status === 401 && ctx.ArckAPI.onUnauthorized) ctx.ArckAPI.onUnauthorized(); throw meResult; } return meResult; },
    },
  });
  ctx.location = ctx.window.location;
  vm.runInContext(fs.readFileSync(path.join(site, 'js/auth.js'), 'utf8') + '\nthis.__A = ArckAuth;', ctx);
  return { A: ctx.__A, ctx, calls };
}
(async () => {
  const roles = ['student', 'staff'];
  for (const [role, extra] of [['student', { profile_completed: true }], ['staff', {}]]) {
    const { A, ctx, calls } = authEnv({ role, must_change_password: false, ...extra });
    const u = await A.requireAnyRole(roles);
    assert.equal(u && u.role, role); assert.equal(calls.cleared, 0); assert.equal(ctx.window.location.href, 'app.html');
    n++; console.log('ok - requireAnyRole admits', role);
  }
  for (const role of ['admin', 'community', 'nonsense', undefined]) {
    const { A, ctx, calls } = authEnv({ role, must_change_password: false });
    assert.equal(await A.requireAnyRole(roles), null);
    assert.equal(calls.cleared, 1); assert.equal(ctx.window.location.href, 'login.html');
    n++; console.log('ok - requireAnyRole rejects + signs out', String(role));
  }
  { const { A, ctx } = authEnv({ role: 'student', must_change_password: true });
    assert.equal(await A.requireAnyRole(roles), null); assert.equal(ctx.window.location.href, 'change-password.html');
    n++; console.log('ok - existing must_change_password rule still enforced'); }
  { const { A, ctx } = authEnv({ role: 'student', must_change_password: false, profile_completed: false });
    assert.equal(await A.requireAnyRole(roles), null); assert.equal(ctx.window.location.href, 'complete-profile.html');
    n++; console.log('ok - existing student profile-completion rule still enforced'); }
  { const { A } = authEnv(Object.assign(new Error('401'), { status: 401 }));
    assert.equal(await A.requireAnyRole(roles), null); n++; console.log('ok - unauthenticated (/auth/me fails) returns null'); }
  { const { A } = authEnv({ role: 'staff', must_change_password: false });
    for (const bad of [undefined, null, 'staff', {}]) assert.equal(await A.requireAnyRole(bad), null);
    n++; console.log('ok - non-array allow-list fails closed'); }
  { const { A, ctx } = authEnv({ role: 'staff', must_change_password: false });
    assert.equal(await A.requireRole('staff') !== null, true);
    assert.equal(await A.requireRole('student'), null); assert.equal(ctx.window.location.href, 'login.html');
    n++; console.log('ok - requireRole unchanged (single role, mismatch signs out)'); }
  { const { A, ctx } = authEnv(Object.assign(new Error('expired'), { status: 401 }));
    assert.equal(await A.requireAnyRole(roles), null); assert.equal(ctx.window.location.href, 'login.html');
    n++; console.log('ok - expired/invalid session (401) is rejected and sent to login.html'); }
  for (const bad of [null, undefined, 'student', 42, [], [{}], '']) {
    const { A, ctx, calls } = authEnv(bad === '' ? '' : { role: 'student', must_change_password: false, profile_completed: true });
    if (bad === '') { assert.equal(await A.requireAnyRole(roles), null); continue; }
    const r = await A.requireAnyRole(bad);
    assert.equal(r, null, 'malformed allow-list ' + JSON.stringify(bad)); assert.equal(ctx.window.location.href, 'login.html'); assert.equal(calls.cleared, 1);
  }
  n++; console.log('ok - malformed role arguments fail closed (and a non-object /auth/me result is rejected)');
  for (const me of [null, undefined, 'student', 7, true]) {
    const { A, ctx } = authEnv(me); assert.equal(await A.requireAnyRole(roles), null); assert.equal(ctx.window.location.href, 'login.html');
  }
  n++; console.log('ok - null / non-object /auth/me never throws and never admits');
  for (const role of [['student'], { toString() { return 'student'; } }, 'Student', ' student', 'STAFF', 'constructor', '__proto__']) {
    const { A } = authEnv({ role, must_change_password: false, profile_completed: true });
    assert.equal(await A.requireAnyRole(roles), null, 'type/case confusion: ' + JSON.stringify(role));
  }
  n++; console.log('ok - role matching is exact (no case, array or prototype confusion)');
  { const src = fs.readFileSync(path.join(site, 'js/auth.js'), 'utf8');
    const rr = (x) => x.slice(x.indexOf('async requireRole('), x.indexOf('redirectToRoleEntryPoint(user)'));
    assert(/user\.role !== expectedRole/.test(rr(src)) && !/requireAnyRole/.test(rr(src).split('async requireAnyRole')[0]));
    n++; console.log('ok - requireRole body still compares against a single expectedRole'); }

  /* ---- static structure of the pages (what the browser suite then exercises live) ---- */
  const app = fs.readFileSync(path.join(site, 'app.html'), 'utf8');
  const links = [...app.matchAll(/<a class="admin-sidebar-link([^"]*)"([^>]*)>.*?<span class="label">([^<]+)<\/span>/g)].map((m) => ({ cls: m[1], attrs: m[2], label: m[3] }));
  const by = Object.fromEntries(links.map((l) => [l.label, l]));
  assert.deepEqual(links.map((l) => l.label), ['Dashboard', 'Class Schedule', 'Class Videos', 'Study Materials', 'Meetings', 'Interview Schedule', 'Support', 'Job Applications', 'App', 'Settings']);
  for (const k of ['Class Schedule', 'Class Videos', 'Study Materials', 'Meetings', 'Interview Schedule', 'Support']) assert(/data-requires-program/.test(by[k].attrs), k + ' must need a program');
  for (const k of ['Dashboard', 'App', 'Settings', 'Job Applications']) assert(!/data-requires-program/.test(by[k].attrs), k + ' must not need a program');
  for (const k of ['Interview Schedule', 'Job Applications']) assert(/\bhidden\b/.test(by[k].attrs) && /data-section=/.test(by[k].attrs), k + ' hidden until availability says yes');
  n++; console.log('ok - app.html student nav: same order as the dashboard; course links need a program; conditional links hidden by default');
  const dash = fs.readFileSync(path.join(site, 'student-dashboard.html'), 'utf8');
  assert(/id="simpleAppBtn" href="app\.html"/.test(dash) && dash.indexOf('simpleAccountBtn') < dash.indexOf('simpleAppBtn') && dash.indexOf('simpleAppBtn') < dash.indexOf('simpleJobsBtn'));
  assert(dash.split('id="simpleLayout"')[1].split('<!-- Sidebar layout')[0].includes('simpleAppBtn'), 'App shortcut lives inside the welcome layout');
  n++; console.log('ok - welcome layout has an App shortcut to app.html (Settings, App, Job Applications order)');
  const js = fs.readFileSync(path.join(site, 'js/student-dashboard.js'), 'utf8');
  assert(/try \{ wanted = decodeURIComponent/.test(js)); n++; console.log('ok - dashboard hash handler survives a malformed #fragment');
  const html = fs.readFileSync(path.join(site, 'app.html'), 'utf8');
  assert(html.includes('css/app-launcher.css?v=4') && html.includes('js/app-launcher.js?v=5') && html.includes('js/app-registry.js?v=3') && html.includes('js/auth.js?v=10') && html.includes('css/style.css?v=25'));
  n++; console.log('ok - app.html asset versions: app-launcher.css v=4, js v=5, registry v=3 (modified); auth v=10, style v=25 (unchanged)');
  const launcher = fs.readFileSync(path.join(site, 'js/app-launcher.js'), 'utf8');
  assert(!/app-card|buttonLabel|\.description|\.category/.test(launcher), 'no card/description/button remnants');
  assert(/createElement\('a'\)/.test(launcher) && /target = '_blank'/.test(launcher) && /rel = 'noopener noreferrer'/.test(launcher) && /isApprovedUrl\(app\.url\)/.test(launcher));
  assert.equal((launcher.match(/\.innerHTML\s*=/g) || []).length, 1, 'only the avatar helper assigns innerHTML');
  n++; console.log('ok - launcher renders one native anchor per app (_blank, noopener noreferrer, approved URL re-checked); no description/button remnants');
  const css = fs.readFileSync(path.join(site, 'css/app-launcher.css'), 'utf8');
  assert(/\.app-tile\[data-app-id="pnet"\] \.app-tile-icon\{ background:#1F6FEB; color:#FFFFFF;/.test(css) && /\.app-tile-icon\{[^}]*width:80px;[^}]*height:80px/.test(css) && /width:68px;\s*height:68px/.test(css) && /prefers-reduced-motion/.test(css) && /\.app-tile:focus-visible/.test(css));
  n++; console.log('ok - css: 80px icons (68px mobile), visible focus ring, reduced-motion support');
  console.log(`\n${n} checks passed`);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
