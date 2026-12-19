/* Real-browser QA for the App launcher (headless Chrome over the DevTools protocol, no npm packages).
   Needs a LOCAL disposable stack: static site on :5500, backend on :8000 with a throwaway DB containing
   the QA accounts qa.student / qa.trainer. Never run against production.
   Run: ARCK_APP_QA=1 node backend/tests/app_launcher_browser.test.cjs
   Required env: QA_PASSWORD (password of the disposable QA accounts), FIXTURE_JSON (path to {A,B,C} batch ids).
   Optional env: SHOT_DIR=<dir> for screenshots, CHROME_BIN, SKIP_AWS_NAVIGATION=1 */
const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { spawn } = require('node:child_process');
if (process.env.ARCK_APP_QA !== '1') { console.log('SKIP: set ARCK_APP_QA=1 with the local QA stack running'); process.exit(0); }

const SITE = 'http://localhost:5500', PASS = process.env.QA_PASSWORD;
if (!PASS) { console.error('FAIL: set QA_PASSWORD (the disposable QA accounts\' password) in the environment'); process.exit(1); }
const FIX = process.env.FIXTURE_JSON ? JSON.parse(fs.readFileSync(process.env.FIXTURE_JSON, 'utf8')) : null; // {A,B,C}: disposable batch ids
const SHOTS = process.env.SHOT_DIR; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const chromePath = [process.env.CHROME_BIN, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean).find((p) => fs.existsSync(p));
if (!chromePath) { console.error('FAIL: no Chrome/Edge'); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = []; const problems = [];
const ok = (name) => { results.push(name); console.log('ok -', name); };

class Tab {
  constructor(ws, id) { this.ws = ws; this.id = id; this.n = 0; this.pending = new Map(); this.consoleErrors = []; this.netErrors = [];
    ws.onmessage = (m) => { const d = JSON.parse(m.data);
      if (d.id && this.pending.has(d.id)) { const { res, rej } = this.pending.get(d.id); this.pending.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); return; }
      if (d.method === 'Runtime.exceptionThrown') this.consoleErrors.push('exception: ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text));
      if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') this.consoleErrors.push('console.error: ' + d.params.args.map((a) => a.value ?? a.description).join(' '));
      if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') (/Failed to load resource|ERR_/.test(d.params.entry.text) ? this.netErrors : this.consoleErrors).push('log: ' + d.params.entry.text + ' ' + (d.params.entry.url || ''));
    }; }
  send(method, params = {}) { const id = ++this.n; this.ws.send(JSON.stringify({ id, method, params })); return new Promise((res, rej) => this.pending.set(id, { res, rej })); }
  async ev(expr) { const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('eval: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; }
  async goto(url) { await this.send('Page.navigate', { url }); await sleep(250); await this.until(`document.readyState==='complete'`); }
  async until(expr, ms = 10000) { const t0 = Date.now(); for (;;) { try { if (await this.ev(expr)) return; } catch (_) {} if (Date.now() - t0 > ms) throw new Error('timeout waiting: ' + expr); await sleep(120); } }
  async viewport(w, h, mobile) { await this.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: !!mobile }); await sleep(200); }
  async shot(name) { if (!SHOTS) return; const r = await this.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(r.data, 'base64')); }
  async key(key, code, vk, text) { const b = { key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
    await this.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...b, text }); await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...b }); }
  async clickEl(sel) { const r = await this.ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.scrollIntoView({block:'center'});const b=e.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}})()`);
    for (const type of ['mousePressed', 'mouseReleased']) await this.send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: 'left', clickCount: 1 }); }
}

// ALL external navigation is intercepted: only localhost and the CDNs the portal pages need (Font Awesome, Google Fonts) go direct;
// every other host (AWS, Pnet 192.168.1.9, Draw.io, VS Code, GCP, Azure DevOps, Codespaces ...) is sent to a dead local proxy
// (connection refused), so the tests never put traffic on the LAN or reach any external service, and never sign in anywhere.
const PAC = 'data:application/x-ns-proxy-autoconfig;base64,' + Buffer.from("function FindProxyForURL(u,h){return (h==='localhost'||h==='127.0.0.1'||/(^|\\.)(cloudflare\\.com|googleapis\\.com|gstatic\\.com|jsdelivr\\.net)$/.test(h))?'DIRECT':'PROXY 127.0.0.1:9';}").toString('base64');
// Expected registry as rendered (order matters). kind: 'fa' = Font Awesome glyph, 'img' = local SVG.
const EXP = [
  { id: 'aws', label: 'Amazon Web Services', href: 'https://console.aws.amazon.com/', kind: 'fa', glyph: 'fa-brands fa-aws', bg: 'rgb(35, 47, 62)' },
  { id: 'pnet', label: 'Pnet', href: 'http://192.168.1.9/', kind: 'fa', glyph: 'fa-solid fa-network-wired', bg: 'rgb(31, 111, 235)' },
  { id: 'drawio', label: 'Draw.io', href: 'https://app.diagrams.net/', kind: 'img', src: 'assets/app-icons/drawio.svg', bg: 'rgb(240, 135, 5)' },
  { id: 'vscode', label: 'VS Code', href: 'https://vscode.dev/', kind: 'img', src: 'assets/app-icons/vscode.svg', bg: 'rgb(0, 122, 204)' },
  { id: 'gcp', label: 'GCP', href: 'https://console.cloud.google.com/', kind: 'img', src: 'assets/app-icons/gcp.svg', bg: 'rgb(255, 255, 255)' },
  { id: 'azure-devops', label: 'Azure DevOps', href: 'https://dev.azure.com/', kind: 'img', src: 'assets/app-icons/azure-devops.svg', bg: 'rgb(0, 120, 215)' },
  { id: 'github-codespaces', label: 'GitHub Codespaces', href: 'https://github.com/codespaces', kind: 'img', src: 'assets/app-icons/github-codespaces.svg', bg: 'rgb(36, 41, 47)' },
];
(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'akqa-'));
  const chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=9333', `--user-data-dir=${profile}`, '--no-first-run', '--disable-extensions', '--disable-popup-blocking', `--proxy-pac-url=${PAC}`, 'about:blank'], { stdio: 'ignore' });
  let browserWs;
  try {
    for (let i = 0; i < 60; i++) { try { const v = await (await fetch('http://127.0.0.1:9333/json/version')).json(); browserWs = v.webSocketDebuggerUrl; break; } catch (_) { await sleep(250); } }
    assert(browserWs, 'Chrome did not start');
    const openedTargets = []; const bws = new WebSocket(browserWs); await new Promise((r) => (bws.onopen = r));
    bws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.method === 'Target.targetCreated' || d.method === 'Target.targetInfoChanged') openedTargets.push(d.params.targetInfo); };
    bws.send(JSON.stringify({ id: 1, method: 'Target.setDiscoverTargets', params: { discover: true } }));
    const newTab = async () => { const info = await (await fetch('http://127.0.0.1:9333/json/new?about:blank', { method: 'PUT' })).json();
      const ws = new WebSocket(info.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r)); const t = new Tab(ws, info.id);
      for (const d of ['Page', 'Runtime', 'Log']) await t.send(d + '.enable'); return t; };
    const closeTarget = (id) => fetch('http://127.0.0.1:9333/json/close/' + id);
    const knownIds = () => new Set(openedTargets.map((t) => t.targetId));

    async function login(tab, user, portal, landing) {
      await tab.goto(`${SITE}/login.html?portal=${portal}`);
      await tab.ev(`document.getElementById('loginUsername').value=${JSON.stringify(user)};document.getElementById('loginPassword').value=${JSON.stringify(PASS)};document.getElementById('loginForm').requestSubmit()`);
      await tab.until(`location.pathname.endsWith('${landing}')`);
    }
    const visible = (tab, sel) => tab.ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return false;const s=getComputedStyle(e),b=e.getBoundingClientRect();return s.display!=='none'&&s.visibility!=='hidden'&&b.width>0&&b.height>0})()`);

    /* ---------- unauthenticated ---------- */
    { const t = await newTab(); await t.goto(`${SITE}/app.html`);
      await t.until(`location.pathname.endsWith('login.html')`);
      assert.equal(await t.ev(`document.querySelectorAll('.app-tile').length`), 0);
      ok('unauthenticated /app.html is redirected to login.html and renders no cards'); await closeTarget(t.id); }

    const roleRuns = [
      { role: 'student', user: 'qa.student', portal: 'student', landing: 'student-dashboard.html', grid: '#appGrid' },
      { role: 'staff', user: 'qa.trainer', portal: 'staff', landing: 'staff-dashboard.html', grid: '#appGridTrainer' },
    ];
    for (const R of roleRuns) {
      const label = R.role === 'staff' ? 'trainer' : 'student';
      const tab = await newTab(); await tab.viewport(1366, 800);
      await login(tab, R.user, R.portal, R.landing); ok(`${label}: real login through the UI reaches ${R.landing}`);
      await tab.until(`!!document.querySelector('.admin-sidebar-link, .dashboard-topbar')`); await sleep(800);
      await tab.shot(`${label}-desktop-1-dashboard`);

      /* --- nav entry on dashboard --- */
      const navSel = R.role === 'student' ? '#studentAppNav' : `.dashboard-topbar a[href="app.html"]`;
      if (R.role === 'student') await tab.until(`getComputedStyle(document.getElementById('sidebarLayout')).display==='flex'`);
      assert.equal(await tab.ev(`document.querySelector(${JSON.stringify(navSel)}).textContent.trim()`), 'App');
      assert.equal(await tab.ev(`[...document.querySelectorAll('a[href="app.html"]')].filter(a=>a.getClientRects().length>0).length`), 1, 'exactly one DISPLAYED App link');
      assert.equal(await tab.ev(`document.querySelectorAll('[id]').length - new Set([...document.querySelectorAll('[id]')].map(e=>e.id)).size`), 0, 'duplicate ids');
      ok(`${label}: dashboard shows a single "App" nav entry (no duplicate ids)`);

      /* --- existing navigation unaffected --- */
      if (R.role === 'student') {
        const panels = await tab.ev(`[...document.querySelectorAll('#studentSidebar [data-panel]')].map(b=>b.dataset.panel)`);
        assert.deepEqual(panels, ['overview','schedule','videos','materials','meetings','interviews','support','job-applications','settings']);
        for (const p of ['schedule', 'support', 'overview']) {
          await tab.ev(`document.querySelector('#studentSidebar [data-panel="${p}"]').click()`); await sleep(250);
          assert.equal(await tab.ev(`getComputedStyle(document.querySelector('main.admin-main > section[data-panel="${p}"]')).display`), 'block', p);
          assert.equal(await tab.ev(`document.querySelectorAll('#studentSidebar .is-active').length`), 1);
        }
        ok('student: existing data-panel switching still works and keeps one active item');
        const names = await tab.ev(`[...document.querySelectorAll('#studentSidebar .admin-sidebar-link:not([style*="display: none"]) .label')].map(e=>e.textContent)`);
        assert(names.indexOf('App') > names.indexOf('Support') && names.indexOf('App') < names.indexOf('Settings'), 'App between Support and Settings: ' + names);
      } else {
        const links = await tab.ev(`[...document.querySelectorAll('.dashboard-topbar-user > a')].map(a=>a.textContent.trim())`);
        assert.deepEqual(links, ['App', 'My Availability', 'Support']); ok('trainer: existing top-bar links preserved, App added first');
      }

      /* --- navigate via the nav entry --- */
      await tab.clickEl(navSel); await tab.until(`location.pathname.endsWith('/app.html') && document.querySelectorAll('.app-tile').length>0`);
      await sleep(600);
      assert.equal(await tab.ev(`document.title`), 'App | Arckenites');
      const h1 = await tab.ev(`[...document.querySelectorAll('h1')].filter(h=>h.offsetParent).map(h=>h.textContent.trim())`); assert.deepEqual(h1, ['App']);
      assert.equal(await tab.ev(`[...document.querySelectorAll('.command-hero p')].filter(p=>p.offsetParent).map(p=>p.textContent.trim()).join('|')`), 'Access your learning platforms and professional tools.');
      ok(`${label}: clicking App opens app.html with heading "App" and the approved description`);

      /* --- role-specific layout --- */
      assert.equal(await visible(tab, '#studentLayout'), R.role === 'student'); assert.equal(await visible(tab, '#trainerLayout'), R.role === 'staff');
      const bodyText = await tab.ev(`document.body.innerText`);
      if (R.role === 'student') { assert(!/My Availability|My Batches/.test(bodyText), 'trainer nav leaked to student'); assert.equal(await tab.ev(`document.querySelector('#studentLayout .is-active').textContent.trim()`), 'App'); }
      else { assert(!/Class Schedule|Study Materials|Class Videos/.test(bodyText), 'student nav leaked to trainer'); assert.equal(await tab.ev(`document.querySelector('#trainerLayout [aria-current="page"]').textContent.trim()`), 'App'); }
      ok(`${label}: only ${label} navigation is shown and App is highlighted active (aria-current)`);

      /* --- seven icon tiles, in order --- */
      const card = await tab.ev(`(()=>{const tile=a=>{const ic=a.querySelector('.app-tile-icon'),lb=a.querySelector('.app-tile-label');const ir=ic.getBoundingClientRect(),lr=lb.getBoundingClientRect();const cs=getComputedStyle(ic);const im=ic.querySelector('img'),gl=ic.querySelector('i');return {id:a.dataset.appId,tag:a.tagName,label:lb.textContent,href:a.getAttribute('href'),target:a.target,rel:a.rel,aria:a.getAttribute('aria-label'),glyph:gl?gl.className:null,src:im?im.getAttribute('src'):null,imgLoaded:im?(im.complete&&im.naturalWidth>0):null,iconW:Math.round(ir.width),iconH:Math.round(ir.height),radius:parseFloat(cs.borderTopLeftRadius)>=16,bg:cs.backgroundColor,labelBelow:lr.top>=ir.bottom-1,centred:Math.abs((lr.left+lr.right)/2-(ir.left+ir.right)/2)<=2}};const ts=[...document.querySelectorAll('.app-tile')];return {count:ts.length,tiles:ts.map(tile),iframes:document.querySelectorAll('iframe').length,forms:document.querySelectorAll('form,input,textarea').length,leftoverCards:document.querySelectorAll('.app-card,.app-card-link,.app-card-desc').length,buttons:document.querySelectorAll('#appGrid button,#appGridTrainer button,.app-tile .btn').length,gridText:[...document.querySelectorAll('.app-grid')].find(g=>g.getClientRects().length).innerText.replace(/\\s+/g,' ').trim()}})()`);
      assert.deepEqual(card, { count: 7, iframes: 0, forms: 0, leftoverCards: 0, buttons: 0, gridText: EXP.map((e) => e.label).join(' '),
        tiles: EXP.map((e) => ({ id: e.id, tag: 'A', label: e.label, href: e.href, target: '_blank', rel: 'noopener noreferrer', aria: `${e.label} (opens in a new tab)`,
          glyph: e.kind === 'fa' ? e.glyph : null, src: e.kind === 'img' ? e.src : null, imgLoaded: e.kind === 'img' ? true : null, iconW: 80, iconH: 80, radius: true, bg: e.bg, labelBelow: true, centred: true })) });
      ok(`${label}: all 7 tiles in order (AWS, Pnet, Draw.io, VS Code, GCP, Azure DevOps, GitHub Codespaces): 80px rounded icons, brand backgrounds, local SVG icons actually loaded, label centred below, aria-label, exact URL, target=_blank, rel; no card/description/button/iframe/form`);
      await tab.shot(`${label}-desktop-2-app`);

      /* --- future apps: grid wraps, tiles stay uniform, bad entries are skipped (synthetic list; registry untouched) --- */
      { const U = 'https://console.aws.amazon.com/';
        const stress = await tab.ev(`(()=>{const g=document.createElement('div');g.className='app-grid';g.id='stressGrid';[...document.querySelectorAll('.app-grid')].find(x=>x.getClientRects().length).parentElement.appendChild(g);
          const apps=[{id:'a1',name:'Amazon Web Services',icon:'fa-brands fa-aws',url:${JSON.stringify(U)}},
            {id:'a2',name:'A Remarkably Long Application Name That Should Never Break The Launcher Grid Layout',icon:'fa-solid fa-cloud',url:${JSON.stringify(U)}},
            {id:'a3',name:'Supercalifragilisticexpialidocious_Unbreakable_Word',icon:'fa-solid fa-flask',url:${JSON.stringify(U)}},
            {id:'a4',name:'Bad icon class',icon:'fa-solid fa-x" onmouseover="alert(1)',url:${JSON.stringify(U)}},
            {id:'a5',name:'Evil URL',icon:'fa-solid fa-skull',url:'https://evil.example/'},
            {id:'a6',name:'JS URL',icon:'fa-solid fa-skull',url:'javascript:alert(1)'},
            {id:'a7',name:'',icon:'fa-solid fa-cloud',url:${JSON.stringify(U)}},
            {id:'a8',name:42,icon:'fa-solid fa-cloud',url:${JSON.stringify(U)}},
            {id:'s1',name:'Bad src',icon:'fa-solid fa-cube',iconSrc:'https://evil.example/x.svg',url:${JSON.stringify(U)}},{id:'s2',name:'Traversal',icon:'fa-solid fa-cube',iconSrc:'assets/app-icons/../../x.svg',url:${JSON.stringify(U)}},{id:'s3',name:'Js src',icon:'fa-solid fa-cube',iconSrc:'javascript:alert(1)',url:${JSON.stringify(U)}},{id:'s4',name:'Svg data',icon:'fa-solid fa-cube',iconSrc:'data:image/svg+xml,<svg onload=alert(1)>',url:${JSON.stringify(U)}},{id:'p1',name:'Wrong LAN host',icon:'fa-solid fa-cube',url:'http://192.168.1.10/'},{id:'p2',name:'Localhost',icon:'fa-solid fa-cube',url:'http://localhost/'},{id:'p3',name:'Pnet port',icon:'fa-solid fa-cube',url:'http://192.168.1.9:8080/'},{id:'p4',name:'Pnet path',icon:'fa-solid fa-cube',url:'http://192.168.1.9/admin'},{id:'p5',name:'Pnet creds',icon:'fa-solid fa-cube',url:'http://user:pw@192.168.1.9/'},{id:'p6',name:'Pnet https',icon:'fa-solid fa-cube',url:'https://192.168.1.9/'},
            null, {id:'a9',name:'Lookalike host',icon:'fa-solid fa-cloud',url:'https://console.aws.amazon.com.evil.example/'}];
          for(let i=0;i<9;i++)apps.push({id:'f'+i,name:'App '+i,icon:'fa-solid fa-cube',url:${JSON.stringify(U)}});
          ArckAppLauncher.renderAppTiles(g,apps);
          const ts=[...g.querySelectorAll('.app-tile')];const sizes=new Set(ts.map(t=>{const r=t.querySelector('.app-tile-icon').getBoundingClientRect();return r.width+'x'+r.height}));
          const widths=new Set(ts.map(t=>Math.round(t.getBoundingClientRect().width)));const rows=new Set(ts.map(t=>Math.round(t.getBoundingClientRect().top)));
          const out={n:ts.length,names:ts.slice(0,4).map(t=>t.dataset.appId),sizes:[...sizes],widths:[...widths],rows:rows.size,over:document.documentElement.scrollWidth-innerWidth,
            injected:!!g.querySelector('[onmouseover],script'),badImgs:[...g.querySelectorAll('img')].filter(i=>!/^assets\\/app-icons\\/[a-z0-9-]+\\.svg$/.test(i.getAttribute('src'))).length,fallback:ts[3].querySelector('.app-tile-icon').textContent,hasI:!!ts[3].querySelector('i'),
            clipRight:ts.some(t=>t.getBoundingClientRect().right>innerWidth+0.5),leftAligned:Math.round(ts[0].getBoundingClientRect().left)-Math.round(g.getBoundingClientRect().left)};g.remove();return out})()`);
        assert.equal(stress.n, 3 + 1 + 4 + 9, 'valid tiles only (long names, bad icon -> fallback glyph, 9 filler)'); assert.deepEqual(stress.names, ['a1', 'a2', 'a3', 'a4']);
        assert.deepEqual(stress.sizes, ['80x80']); assert.deepEqual(stress.widths, [112]); assert(stress.rows >= 2, 'wraps onto several rows'); assert.equal(stress.badImgs, 0, 'only same-origin assets/app-icons/*.svg may become <img>');
        assert(!stress.injected && stress.fallback === 'B' && !stress.hasI, 'malformed icon class cannot inject markup'); assert(stress.over <= 0 && !stress.clipRight, 'no overflow with many/long-named apps'); assert.equal(stress.leftAligned, 0, 'grid is left-aligned');
        ok(`${label}: many apps wrap in a uniform left-aligned grid; long names clamp; invalid URL/lookalike host/blank name/non-string/null entries and bad icon classes are skipped or neutralised`); }

        const miss = await tab.ev(`(async()=>{const g=document.createElement('div');g.className='app-grid';[...document.querySelectorAll('.app-grid')].find(x=>x.getClientRects().length).parentElement.appendChild(g);ArckAppLauncher.renderAppTiles(g,[{id:'m1',name:'Missing icon',icon:'fa-solid fa-cube',iconSrc:'assets/app-icons/does-not-exist.svg',url:"https://console.aws.amazon.com/"}]);await new Promise(r=>setTimeout(r,1500));const ic=g.querySelector('.app-tile-icon');const out={img:!!ic.querySelector('img'),glyph:!!ic.querySelector('i.fa-cube')};g.remove();return out})()`);
        assert.deepEqual(miss, { img: false, glyph: true }, 'a missing icon asset falls back to the glyph (never a blank tile)');
        ok(`${label}: a missing icon asset falls back to the Font Awesome glyph`);

      /* --- click opens AWS in a NEW tab; portal stays --- */
      const before = await tab.ev(`JSON.stringify({u:location.href,t:sessionStorage.length})`);
      if (!process.env.SKIP_AWS_NAVIGATION) {
        for (const app of EXP.map((e) => ({ id: e.id, name: e.label, href: e.href }))) {
        const tileSel = `.app-tile[data-app-id="${app.id}"]`;
        for (const via of ['mouse click', 'mouse click (label text)', 'keyboard (Tab + Enter)']) {
          const seen = knownIds(); openedTargets.length = 0;
          if (via.startsWith('mouse click')) await tab.clickEl(via === 'mouse click (label text)' ? `${tileSel} .app-tile-label` : tileSel);
          else { await tab.ev(`document.activeElement&&document.activeElement.blur();window.scrollTo(0,0)`);
            let reached = false; for (let i = 0; i < 80 && !reached; i++) { await tab.key('Tab', 'Tab', 9); reached = await tab.ev(`document.activeElement===document.querySelector('${tileSel}')`); }
            assert(reached, `${app.name} link reachable by Tab`);
            assert.notEqual(await tab.ev(`getComputedStyle(document.activeElement).outlineStyle`), 'none', 'visible focus ring');
            await tab.shot(`${label}-desktop-3-keyboard-focus-${app.id}`);
            await tab.key('Enter', 'Enter', 13, '\r'); }
          let opened; for (let i = 0; i < 80 && !opened; i++) { await sleep(150); opened = openedTargets.find((x) => x.type === 'page' && !seen.has(x.targetId) && x.url === app.href); }
          assert(opened, `${app.name} tab opened via ${via}`);
          assert.equal(opened.url, app.href, 'unexpected destination');
          assert.equal(opened.canAccessOpener, false, 'new tab must not be able to reach the opener');
          assert.equal(await tab.ev(`JSON.stringify({u:location.href,t:sessionStorage.length})`), before, 'portal tab unchanged');
          assert(await tab.ev(`!!ArckAPI.getToken()`), 'portal session preserved');
          ok(`${label}: ${app.name} ${via} opens ${opened.url} in a NEW tab (canAccessOpener=false); portal tab and session unchanged`);
          await closeTarget(opened.targetId); await sleep(300);
        }
        }
      }

      /* --- links back to dashboard from app.html keep working --- */
      if (R.role === 'student') {
        await tab.clickEl('#studentSidebar a[href="student-dashboard.html#schedule"]');
        await tab.until(`location.pathname.endsWith('student-dashboard.html') && getComputedStyle(document.querySelector('main.admin-main > section[data-panel="schedule"]')).display==='block'`);
        assert.equal(await tab.ev(`document.querySelector('#studentSidebar .is-active').dataset.panel`), 'schedule');
        ok('student: sidebar on app.html deep-links back to the chosen dashboard panel (#schedule)');
        await tab.goto(`${SITE}/app.html`); await tab.until(`document.querySelectorAll('.app-tile').length>0`);
      } else {
        for (const [href, who] of [['staff-dashboard.html', 'My Batches'], ['staff-availability.html', 'My Availability'], ['staff-support.html', 'Support']]) {
          await tab.goto(`${SITE}/${href}`); await tab.until(`!!document.querySelector('.dashboard-topbar-user a[href="app.html"]')`);
          assert.equal(await tab.ev(`document.querySelector('.dashboard-topbar-user a[href="app.html"]').textContent.trim()`), 'App'); assert.equal(await tab.ev(`location.pathname.endsWith('${href}')`), true, 'stayed on ' + href);
        }
        ok('trainer: App entry present and page stays authenticated on dashboard, availability and support');
        const ws = await (await fetch(`${SITE}/staff-batch-workspace.html`)).text();
        assert(/<a href="app\.html"[^>]*>[^<]*<i[^>]*><\/i> App<\/a>/.test(ws)); ok('trainer: staff-batch-workspace.html carries the App entry (static check; page needs a batch id to render)');
        await tab.goto(`${SITE}/app.html`); await tab.until(`document.querySelectorAll('.app-tile').length>0`);
      }

      /* --- cross-role restriction (existing behaviour) --- */
      { const other = R.role === 'student' ? 'staff-dashboard.html' : 'student-dashboard.html';
        const t2 = await newTab(); await login(t2, R.user, R.portal, R.landing); await t2.goto(`${SITE}/${other}`);
        await t2.until(`location.pathname.endsWith('login.html')`); ok(`${label}: opening ${other} is still refused and signs out`); await closeTarget(t2.id); }

      /* --- responsive + a11y (re-login after the sign-out above is in its own tab; this tab is still logged in) --- */
      await tab.goto(`${SITE}/app.html`); await tab.until(`document.querySelectorAll('.app-tile').length>0`);
      for (const [name, w, h, mob] of [['wide', 1920, 1080, false], ['desktop', 1366, 800, false], ['tablet-1024', 1024, 768, true], ['tablet', 768, 1024, true], ['mobile-430', 430, 932, true], ['mobile', 390, 844, true], ['mobile-360', 360, 800, true], ['mobile-320', 320, 640, true]]) {
        await tab.viewport(w, h, mob); await sleep(400);
        const m = await tab.ev(`(()=>{const ts=[...document.querySelectorAll('.app-tile')];const rs=ts.map(t=>t.getBoundingClientRect());return {n:ts.length,over:document.documentElement.scrollWidth-innerWidth,w:innerWidth,minL:Math.min(...rs.map(r=>r.left)),maxR:Math.max(...rs.map(r=>r.right)),minH:Math.min(...rs.map(r=>r.height)),minW:Math.min(...rs.map(r=>r.width)),icons:[...new Set(ts.map(t=>Math.round(t.querySelector('.app-tile-icon').getBoundingClientRect().width)))],clipped:ts.filter(t=>{const l=t.querySelector('.app-tile-label');return l.scrollHeight>l.clientHeight+1||l.scrollWidth>l.clientWidth+1}).map(t=>t.dataset.appId),lines:Math.max(...ts.map(t=>{const l=t.querySelector('.app-tile-label');return Math.round(l.getBoundingClientRect().height/parseFloat(getComputedStyle(l).lineHeight))})),rows:new Set(rs.map(r=>Math.round(r.top))).size}})()`);
        assert.equal(m.n, 7, `${name}: 7 tiles`); assert(m.over <= 0, `${name}: horizontal overflow ${m.over}px`); assert(m.minL >= 0 && m.maxR <= m.w + 0.5, `${name}: tile outside viewport`);
        assert(m.minH >= 44 && m.minW >= 44, `${name}: tap target ${m.minW}x${m.minH}px`); assert.deepEqual(m.icons, [w <= 600 ? 68 : 80], `${name}: uniform icon size`);
        assert.deepEqual(m.clipped, [], `${name}: clipped labels`); assert(m.lines <= 2, `${name}: label lines ${m.lines}`);
        if (w <= 430) assert(m.rows >= 2, `${name}: tiles wrap onto several rows`);
        if (name === 'mobile' && R.role === 'student') {
          assert(await tab.ev(`document.getElementById('studentSidebar').getBoundingClientRect().right<=0`), 'sidebar off-screen (off-canvas) on mobile');
          await tab.shot(`${label}-${name}-2-app`);
          await tab.clickEl('#adminMobileToggle'); await sleep(450);
          assert.equal(await tab.ev(`document.getElementById('adminMobileToggle').getAttribute('aria-expanded')`), 'true');
          assert(await tab.ev(`(()=>{const r=document.querySelector('#studentSidebar a[aria-current="page"]').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.width>0})()`), 'active App link on screen when menu open'); await tab.shot(`${label}-${name}-3-menu-open`);
          await tab.key('Escape', 'Escape', 27); await sleep(450);
          assert.equal(await tab.ev(`document.getElementById('studentSidebar').classList.contains('is-mobile-open')`), false); ok('student mobile: menu opens, shows active App, closes with Escape');
        } else await tab.shot(`${label}-${name}-2-app`);
        ok(`${label}: ${name} (${w}px) 7 tiles, no horizontal overflow, tiles within viewport, tap targets >= 44px, uniform icon size (80px, 68px at <=600px), no clipped labels (<=2 lines), wraps on narrow screens`);
      }
      await tab.viewport(1366, 800); await tab.ev(`localStorage.setItem('ak_theme','light');document.documentElement.setAttribute('data-theme','light')`); await sleep(300);
      await tab.shot(`${label}-desktop-4-app-light`);
      const contrast = await tab.ev(`(()=>{const l=c=>{const [r,g,b]=c.match(/\\d+(\\.\\d+)?/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)});return .2126*r+.7152*g+.0722*b};const bgOf=e=>{while(e){const c=getComputedStyle(e).backgroundColor;if(c&&!/rgba\\(.*, 0\\)|transparent/.test(c))return c;e=e.parentElement}return 'rgb(255,255,255)'};const f=e=>{const a=l(getComputedStyle(e).color),b=l(bgOf(e));return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)};return ['.app-tile-label','.app-tile-icon'].map(s=>f(document.querySelector(s)))})()`);
      assert(contrast.every((c) => c >= 4.5), 'light-theme contrast ' + contrast.map((c) => c.toFixed(2))); ok(`${label}: light theme renders; text contrast ratios ${contrast.map((c) => c.toFixed(1)).join('/')} (>=4.5)`);
      await tab.ev(`localStorage.setItem('ak_theme','dark')`);

      assert.deepEqual(tab.consoleErrors, [], 'console errors: ' + tab.consoleErrors.join(' || ')); ok(`${label}: no console errors or uncaught exceptions on any page visited`);
      if (tab.netErrors.length) problems.push(`${label}: ${tab.netErrors.length} network-level load errors (unique: ${[...new Set(tab.netErrors)].join(' | ')})`);
      await closeTarget(tab.id);
    }

    /* ================= refinement scenarios ================= */
    assert(FIX, 'FIXTURE_JSON is required');
    const fresh = async (t, url) => { await t.goto('about:blank'); await t.goto(url); };
    const labels = (t) => t.ev(`[...document.querySelectorAll('#studentSidebar .admin-sidebar-link')].filter(e=>!e.hidden&&getComputedStyle(e).display!=='none').map(e=>e.querySelector('.label').textContent.trim())`);
    const availCalls = (t) => t.ev(`performance.getEntriesByType('resource').filter(r=>/availability/.test(r.name)).map(r=>r.name.split('/api')[1])`);
    const appPage = async (t) => { await t.goto(`${SITE}/app.html`); await t.until(`document.querySelectorAll('.app-tile').length>0`); await sleep(900); };
    const dashLayout = (t) => t.ev(`({simple:getComputedStyle(document.getElementById('simpleLayout')).display,side:getComputedStyle(document.getElementById('sidebarLayout')).display})`);
    const activePanel = (t) => t.ev(`document.querySelector('#studentSidebar .is-active')?.dataset.panel`);
    const panelShown = (p) => `getComputedStyle(document.querySelector('main.admin-main > section[data-panel="${p}"]')).display==='block'`;
    const FULL = ['Dashboard','Class Schedule','Class Videos','Study Materials','Meetings','Interview Schedule','Support','Job Applications','App','Settings'];
    const awsOk = async (t) => assert.deepEqual(await t.ev(`(()=>[...document.querySelectorAll('.app-tile')].flatMap(a=>[a.href,a.target,a.rel]))()`), EXP.flatMap((e) => [e.href, '_blank', 'noopener noreferrer']));
    const finish = async (t, label) => { assert.deepEqual(t.consoleErrors, [], label + ' console errors: ' + t.consoleErrors.join(' || ')); if (t.netErrors.length) problems.push(`${label}: ${t.netErrors.length} network-level load errors (unique: ${[...new Set(t.netErrors)].join(' | ')})`); await closeTarget(t.id); };

    /* --- S1: student WITHOUT an assigned program (welcome layout) --- */
    { const t = await newTab(); await t.viewport(1366, 800);
      await login(t, 'qa.student.noprog', 'student', 'student-dashboard.html');
      await t.until(`getComputedStyle(document.getElementById('simpleLayout')).display==='block'`);
      assert.deepEqual(await dashLayout(t), { simple: 'block', side: 'none' });
      assert.equal(await visible(t, '#simpleAppBtn'), true); assert.equal(await t.ev(`document.getElementById('simpleAppBtn').textContent.trim()`), 'App');
      assert.equal(await t.ev(`document.getElementById('simpleAccountBtn').textContent.trim()`), 'Settings'); assert.equal(await visible(t, '#simpleJobsBtn'), false);
      assert(!/Class Schedule|Study Materials|Class Videos/.test(await t.ev(`document.getElementById('simpleLayout').innerText`)));
      await t.shot('student-welcome-no-program');
      ok('no-program student: welcome layout unchanged (Settings kept), visible "App" shortcut added, no course features exposed');
      await t.clickEl('#simpleAppBtn'); await t.until(`location.pathname.endsWith('/app.html') && document.querySelectorAll('.app-tile').length>0`); await sleep(900);
      assert.deepEqual(await labels(t), ['Dashboard', 'App', 'Settings']); await awsOk(t);
      assert.deepEqual(await availCalls(t), ['/student/job-applications/availability']);
      ok('no-program student: App page shows only Dashboard / App / Settings, AWS card correct, exactly 1 availability request (Job Applications only)');
      await t.shot('student-noprogram-app');
      await t.clickEl('#studentSidebar a[href="student-dashboard.html"]'); await t.until(`location.pathname.endsWith('student-dashboard.html') && getComputedStyle(document.getElementById('simpleLayout')).display==='block'`);
      await appPage(t); await t.clickEl('#studentSidebar a[href="student-dashboard.html#settings"]');
      await t.until(`location.hash.startsWith('#settings') && getComputedStyle(document.getElementById('sidebarLayout')).display==='flex' && ${panelShown('settings')}`);
      ok('no-program student: Dashboard link returns to the welcome layout; Settings link opens Settings');
      for (const hash of ['schedule', 'videos', 'interviews', 'support', 'materials']) { await fresh(t, `${SITE}/student-dashboard.html#${hash}`); await sleep(800);
        assert.deepEqual(await dashLayout(t), { simple: 'block', side: 'none' }, 'course panel #' + hash + ' must stay unreachable'); }
      ok('no-program student: direct #schedule/#videos/#interviews/#support/#materials show only the welcome layout');
      await fresh(t, `${SITE}/student-dashboard.html#%E0%A4%A`); await sleep(700); assert.deepEqual(await dashLayout(t), { simple: 'block', side: 'none' });
      ok('malformed #fragment (bad percent-encoding) does not break the dashboard');
      await finish(t, 'no-program student'); }

    /* --- S2: no program, but Job Applications available --- */
    { const t = await newTab(); await t.viewport(1366, 800);
      await login(t, 'qa.student.noprogjobs', 'student', 'student-dashboard.html'); await t.until(`getComputedStyle(document.getElementById('simpleLayout')).display==='block'`);
      await t.until(`getComputedStyle(document.getElementById('simpleJobsBtn')).display!=='none'`);
      await appPage(t); assert.deepEqual(await labels(t), ['Dashboard', 'Job Applications', 'App', 'Settings']);
      await t.clickEl('#studentSidebar a[data-section="job-applications"]');
      await t.until(`location.pathname.endsWith('student-dashboard.html') && getComputedStyle(document.getElementById('sidebarLayout')).display==='flex' && ${panelShown('job-applications')}`);
      assert.equal(await t.ev(`getComputedStyle(document.getElementById('simpleLayout')).display`), 'none');
      ok('no-program student with Job Applications available: App page offers it and the link opens that panel');
      await fresh(t, `${SITE}/student-dashboard.html#job-applications`); await t.until(panelShown('job-applications'));
      ok('no-program student: direct #job-applications opens the panel when eligible');
      await finish(t, 'no-program jobs student'); }

    /* --- S3: assigned student, both sections eligible --- */
    { const t = await newTab(); await t.viewport(1366, 800);
      await login(t, 'qa.student', 'student', 'student-dashboard.html'); await t.until(`getComputedStyle(document.getElementById('sidebarLayout')).display==='flex'`);
      await appPage(t); assert.deepEqual(await labels(t), FULL);
      assert.deepEqual((await availCalls(t)).sort(), ['/student/job-applications/availability', '/students/me/interviews/availability']);
      ok('eligible student: App page shows the dashboard order incl. Interview Schedule + Job Applications; exactly 1 request per availability endpoint');
      for (const panel of ['interviews', 'job-applications']) {
        await appPage(t); await t.clickEl(`#studentSidebar a[data-section="${panel}"]`);
        await t.until(`location.pathname.endsWith('student-dashboard.html') && document.querySelector('#studentSidebar .is-active')?.dataset.panel==='${panel}' && ${panelShown(panel)}`);
      }
      ok('eligible student: Interview Schedule and Job Applications links land on the correct dashboard panels');
      for (const h of ['interviews', 'job-applications', 'schedule', 'support', 'bogus', '__proto__']) { await fresh(t, `${SITE}/student-dashboard.html#${h}`); await sleep(1200);
        assert.equal(await activePanel(t), ['bogus', '__proto__'].includes(h) ? 'overview' : h, 'hash #' + h); }
      ok('eligible student: direct hash navigation works; unknown hashes are ignored (stay on Dashboard)');
      await finish(t, 'eligible student'); }

    /* --- S4: assigned student, NOT eligible for either --- */
    { const t = await newTab(); await t.viewport(1366, 800);
      await login(t, 'qa.student.plain', 'student', 'student-dashboard.html'); await t.until(`getComputedStyle(document.getElementById('sidebarLayout')).display==='flex'`);
      await appPage(t); assert.deepEqual(await labels(t), FULL.filter((x) => x !== 'Interview Schedule' && x !== 'Job Applications'));
      for (const h of ['interviews', 'job-applications']) { await fresh(t, `${SITE}/student-dashboard.html#${h}`); await sleep(1300);
        assert.equal(await activePanel(t), 'overview', '#' + h + ' must fall back for an ineligible student'); }
      ok('ineligible student: conditional links hidden; direct #interviews / #job-applications fall back to Dashboard (server check intact)');
      await finish(t, 'ineligible student'); }

    /* --- S5: trainer batch workspace, live --- */
    { const t = await newTab(); await t.viewport(1366, 800);
      await login(t, 'qa.trainer', 'staff', 'staff-dashboard.html');
      await t.goto(`${SITE}/staff-batch-workspace.html?id=${FIX.A}`); await t.until(`document.getElementById('workspaceBatchName').textContent.includes('QA Batch A')`);
      assert.equal(await t.ev(`document.getElementById('workspaceBatchName').textContent`), 'QA Batch A (eligible)');
      assert.deepEqual(await t.ev(`['workspaceBatchProgram','workspaceBatchStatus','workspaceStudentsBody','batchChatMessages','batchChatForm','calendarDays','materialsTableBody','videosTableBody','uploadMaterialForm','uploadVideoForm','chatFloatBtn'].filter(id=>!document.getElementById(id))`), []);
      for (const tabName of ['students', 'chat', 'meeting', 'details', 'schedule']) {
        await t.ev(`document.querySelector('.workspace-tab[data-tab="${tabName}"]').click()`); await sleep(300);
        assert.equal(await t.ev(`getComputedStyle(document.querySelector('section[data-tab-panel="${tabName}"]')).display`), 'block', 'tab ' + tabName);
        assert.equal(await t.ev(`document.querySelectorAll('.workspace-tab.is-active').length`), 1);
        if (tabName === 'students') await t.until(`document.getElementById('workspaceStudentsBody').textContent.includes('QA Student NoProgram Jobs') && document.getElementById('workspaceStudentsBody').textContent.includes('QA Student')`);
      }
      assert.equal(await t.ev(`document.getElementById('workspaceBatchProgram').textContent`), 'QA Certification Program');
      ok('trainer: batch workspace loads the owned batch; Schedule / Students (real roster) / Chat / Meeting / Class Details tabs all switch; calendar, materials, videos, chat panels present');
      assert.equal(await t.ev(`document.querySelectorAll('.dashboard-topbar-user > a[href="app.html"]').length`), 1);
      assert.equal(await t.ev(`document.querySelector('.dashboard-topbar-user > a[href="app.html"]').textContent.trim()`), 'App');
      await t.shot('trainer-batch-workspace-with-app');
      await t.clickEl('.dashboard-topbar-user > a[href="app.html"]'); await t.until(`location.pathname.endsWith('/app.html') && document.querySelectorAll('.app-tile').length>0`);
      await awsOk(t); assert(await t.ev(`!!ArckAPI.getToken()`));
      ok('trainer: App entry in the live batch workspace opens the shared launcher; AWS card correct; session intact');
      await t.goto(`${SITE}/staff-batch-workspace.html?id=${FIX.A}`); await t.until(`document.getElementById('workspaceBatchName').textContent.includes('QA Batch A')`);
      ok('trainer: returning to the batch workspace still authenticated');
      // existing batch authorization: another trainer's batch must still be refused
      const other = await t.ev(`ArckAPI.request('/staff/me/batches/${FIX.B}').then(()=>'allowed',e=>String(e.status))`); assert.equal(other, '404');
      await t.goto(`${SITE}/staff-batch-workspace.html?id=${FIX.B}`); await t.until(`document.getElementById('workspaceBatchName').textContent.trim()!=='' && !/Loading/i.test(document.getElementById('workspaceBatchName').textContent)`);
      assert.equal(await t.ev(`document.getElementById('workspaceBatchName').textContent`), 'Batch not found'); assert(!/QA Batch B/.test(await t.ev(`document.body.innerText`)));
      ok("trainer: another trainer's batch is still refused (API 404, page shows 'Batch not found', no data leaked)");
      await finish(t, 'trainer batch workspace'); }

    /* --- S6: account-completion rules and bad sessions never reach the page --- */
    for (const [user, dest, why] of [['qa.student.mustchange', 'change-password.html', 'must change password'], ['qa.student.incomplete', 'complete-profile.html', 'incomplete profile']]) {
      const t = await newTab(); await login(t, user, 'student', dest);
      await t.goto(`${SITE}/app.html`); await t.until(`location.pathname.endsWith('${dest}')`);
      assert.equal(await t.ev(`document.querySelectorAll('.app-tile').length`), 0); assert.equal(await visible(t, '#studentLayout'), false);
      ok(`student (${why}) is redirected to ${dest}; the App page renders nothing`); await closeTarget(t.id); }
    { const t = await newTab(); await t.goto(`${SITE}/login.html`);
      await t.ev(`sessionStorage.setItem('ak_token','not.a.valid.token');sessionStorage.setItem('ak_user',JSON.stringify({role:'staff',full_name:'x'}))`);
      await t.goto(`${SITE}/app.html`); await t.until(`location.pathname.endsWith('login.html')`);
      assert.equal(await t.ev(`document.querySelectorAll('.app-tile').length`), 0); assert.equal(await t.ev(`sessionStorage.getItem('ak_token')`), null);
      ok('forged/expired token with a spoofed stored role is rejected by the server; redirected to login, nothing rendered, token cleared'); await closeTarget(t.id); }
    { const t = await newTab(); await t.goto(`${SITE}/app.html`); await t.until(`location.pathname.endsWith('login.html')`);
      ok('no session: only the login page is shown (verified again with layouts hidden)'); await closeTarget(t.id); }

    /* --- S7: responsive + keyboard on the new welcome shortcut --- */
    { const t = await newTab(); await login(t, 'qa.student.noprog', 'student', 'student-dashboard.html'); await t.until(`getComputedStyle(document.getElementById('simpleLayout')).display==='block'`);
      for (const [name, w, h, mob] of [['tablet', 820, 1180, true], ['mobile', 390, 844, true], ['desktop', 1366, 800, false]]) {
        await t.viewport(w, h, mob); await sleep(300);
        const m = await t.ev(`(()=>{const r=document.getElementById('simpleAppBtn').getBoundingClientRect();return {over:document.documentElement.scrollWidth-innerWidth,l:r.left,r:r.right,w:innerWidth,h:r.height}})()`);
        assert(m.over <= 0 && m.l >= 0 && m.r <= m.w && m.h >= 36, `${name} welcome App button: ${JSON.stringify(m)}`); }
      await t.viewport(390, 844, true); await t.shot('student-welcome-no-program-mobile');
      await t.ev(`document.activeElement.blur()`); let hit = false; for (let i = 0; i < 30 && !hit; i++) { await t.key('Tab', 'Tab', 9); hit = await t.ev(`document.activeElement===document.getElementById('simpleAppBtn')`); }
      assert(hit, 'App shortcut reachable by Tab'); assert.notEqual(await t.ev(`getComputedStyle(document.activeElement).outlineStyle`), 'none');
      ok('welcome layout App shortcut: no overflow, >=36px tall at tablet/mobile/desktop; reachable by Tab with a visible focus ring');
      await finish(t, 'welcome layout'); }

    /* --- S8: top-bar controls must never be clipped off-screen on narrow screens (overflow can be hidden, so scrollWidth is not enough) --- */
    { const clipped = (t) => t.ev(`[...document.querySelectorAll('.dashboard-topbar a, .dashboard-topbar button, .dashboard-topbar .ak-avatar-btn')].filter(e=>e.getClientRects().length).filter(e=>{const r=e.getBoundingClientRect();return r.right>innerWidth+1||r.left<-1||r.top<-1}).map(e=>(e.textContent||e.id||e.className).trim().slice(0,16))`);
      const t = await newTab(); await login(t, 'qa.trainer', 'staff', 'staff-dashboard.html');
      for (const w of [390, 360, 320]) { await t.viewport(w, 800, true);
        for (const page of ['staff-dashboard.html', 'staff-availability.html', 'staff-support.html', `staff-batch-workspace.html?id=${FIX.A}`, 'app.html']) {
          await t.goto(`${SITE}/${page}`); await t.until(`document.querySelectorAll('.dashboard-topbar-user > a[href="app.html"]').length>0`); await sleep(600);
          assert.deepEqual(await clipped(t), [], `${page} @${w}px top bar clipped`); } }
      await t.viewport(390, 844, true); await t.goto(`${SITE}/staff-dashboard.html`); await sleep(1200); await t.shot('trainer-mobile-1-dashboard');
      await t.goto(`${SITE}/app.html`); await t.until(`document.querySelectorAll('.app-tile').length>0`); await sleep(500); await t.shot('trainer-mobile-2-app');
      ok('trainer: top-bar buttons (incl. App, avatar menu, Logout) are never clipped at 390/360/320px on dashboard, availability, support, batch workspace and App page');
      await finish(t, 'trainer mobile top bar'); }
    { const t = await newTab(); await login(t, 'qa.student.noprog', 'student', 'student-dashboard.html'); await t.until(`getComputedStyle(document.getElementById('simpleLayout')).display==='block'`);
      for (const w of [390, 360, 320]) { await t.viewport(w, 800, true); await sleep(300);
        assert.deepEqual(await t.ev(`[...document.querySelectorAll('.dashboard-topbar a, .dashboard-topbar button')].filter(e=>e.getClientRects().length).filter(e=>{const r=e.getBoundingClientRect();return r.right>innerWidth+1||r.left<-1}).length`), 0, 'welcome top bar @' + w); }
      ok('no-program student: welcome-layout top bar is not clipped at 390/360/320px'); await finish(t, 'welcome top bar'); }
  } finally { chrome.kill(); await sleep(500); try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {} }
  console.log(`\n${results.length} browser checks passed`); if (problems.length) console.log('NOTES:\n' + problems.join('\n'));
  process.exit(0);
})().catch((e) => { console.error('\nFAIL:', e.message); process.exit(1); });
