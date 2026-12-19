/* App launcher page controller (app.html). App tiles are built with DOM APIs only (no innerHTML) and link
   straight to the approved URL from ArckApps. The only innerHTML is the avatar, via the portal's existing
   ArckAPI.avatarHtml helper (the same call the dashboards make). */
/* Builds the icon tiles. Each app is ONE native anchor (icon + label) that opens the approved URL straight in a
   new tab. getVisibleApps already filtered the entries (enabled, role, https + approved host); the checks here
   additionally skip malformed display fields so a bad entry can never break the grid. */
const APP_ICON_CLASS = /^fa-(brands|solid|regular) fa-[a-z0-9-]+$/;
const APP_ICON_SRC = /^assets\/app-icons\/[a-z0-9-]+\.svg$/; // same-origin local SVGs only
function renderAppTiles(grid, apps) {
  apps.forEach((app) => {
    if (!app || typeof app.name !== 'string' || !app.name.trim() || !ArckApps.isApprovedUrl(app.url)) return;
    const link = document.createElement('a');
    link.className = 'app-tile';
    link.dataset.appId = app.id;
    link.href = app.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.setAttribute('aria-label', `${app.name} (opens in a new tab)`);

    const icon = document.createElement('span');
    icon.className = 'app-tile-icon';
    icon.setAttribute('aria-hidden', 'true');
    const fallbackGlyph = () => {
      icon.textContent = '';
      if (typeof app.icon === 'string' && APP_ICON_CLASS.test(app.icon)) {
        const glyph = document.createElement('i');
        glyph.className = app.icon;
        icon.appendChild(glyph);
      } else {
        icon.textContent = app.name.trim().charAt(0).toUpperCase(); // safe fallback glyph
      }
    };
    if (typeof app.iconSrc === 'string' && APP_ICON_SRC.test(app.iconSrc)) {
      const img = document.createElement('img');
      img.src = app.iconSrc;
      img.alt = '';
      img.draggable = false;
      img.className = 'app-tile-img';
      img.addEventListener('error', fallbackGlyph, { once: true }); // missing asset: never leave a blank tile
      icon.appendChild(img);
    } else {
      fallbackGlyph();
    }

    const label = document.createElement('span');
    label.className = 'app-tile-label';
    label.textContent = app.name;

    link.append(icon, label);
    grid.appendChild(link);
  });
}
window.ArckAppLauncher = Object.freeze({ renderAppTiles });

document.addEventListener('DOMContentLoaded', async () => {
  const user = await ArckAuth.requireAnyRole(['student', 'staff']);
  if (!user) return; // helper already redirected

  const isStudent = user.role === 'student';
  document.getElementById(isStudent ? 'studentLayout' : 'trainerLayout').hidden = false;
  document.title = 'App | Arckenites';

  const avatar = document.getElementById('studentAvatarWrap');
  if (isStudent && avatar && ArckAPI.avatarHtml) avatar.innerHTML = ArckAPI.avatarHtml(user.full_name, user.photo_url, 36);

  const logout = () => ArckAuth.logout();
  document.querySelectorAll('[data-action="logout"]').forEach((b) => b.addEventListener('click', logout));

  // Student mobile off-canvas sidebar (same classes as student-dashboard.js).
  const sidebar = document.getElementById('studentSidebar');
  const backdrop = document.getElementById('adminSidebarBackdrop');
  const toggle = document.getElementById('adminMobileToggle');
  const close = () => { sidebar.classList.remove('is-mobile-open'); backdrop.classList.remove('is-visible'); toggle.setAttribute('aria-expanded', 'false'); };
  toggle.addEventListener('click', () => { sidebar.classList.add('is-mobile-open'); backdrop.classList.add('is-visible'); toggle.setAttribute('aria-expanded', 'true'); });
  backdrop.addEventListener('click', close);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

  // Student sidebar: course links need an assigned program (as on the dashboard); Interview Schedule and Job
  // Applications appear only when the server's own availability endpoints (the ones the dashboard uses) say so.
  if (isStudent) {
    const hasProgram = !!(user.program_name || user.program);
    document.querySelectorAll('#studentSidebar [data-requires-program]').forEach((el) => { if (!hasProgram) el.remove(); });
    const endpoints = { 'job-applications': '/student/job-applications/availability', interviews: '/students/me/interviews/availability' };
    Object.entries(endpoints).forEach(([section, path]) => {
      const link = document.querySelector(`#studentSidebar [data-section="${section}"]`);
      if (!link) return; // not offered to this student (e.g. interviews without a program)
      ArckAPI.request(path).then((r) => { if (r && r.enabled === true) link.hidden = false; }).catch(() => { /* stay hidden */ });
    });
  }

  const grid = document.getElementById(isStudent ? 'appGrid' : 'appGridTrainer');
  const apps = ArckApps.getVisibleApps(user.role);
  grid.textContent = '';
  if (!apps.length) {
    const empty = document.createElement('div');
    empty.className = 'admin-panel-empty';
    empty.textContent = 'No applications are available for your account yet.';
    grid.appendChild(empty);
    return;
  }

  renderAppTiles(grid, apps);
  if (!grid.children.length) {
    const empty = document.createElement('div');
    empty.className = 'admin-panel-empty';
    empty.textContent = 'No applications are available for your account yet.';
    grid.appendChild(empty);
  }
});
