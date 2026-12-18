/* App launcher page controller (app.html). App cards are built with DOM APIs only (no innerHTML) and link
   straight to the approved URL from ArckApps. The only innerHTML is the avatar, via the portal's existing
   ArckAPI.avatarHtml helper (the same call the dashboards make). */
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

  apps.forEach((app) => {
    const card = document.createElement('article');
    card.className = 'app-card';
    card.setAttribute('aria-labelledby', `app-${app.id}-name`);
    card.dataset.appId = app.id;

    const logo = document.createElement('div');
    logo.className = 'app-card-logo';
    logo.setAttribute('aria-hidden', 'true');
    const icon = document.createElement('i');
    icon.className = app.icon;
    logo.appendChild(icon);

    const category = document.createElement('span');
    category.className = 'app-card-category';
    category.textContent = app.category;

    const name = document.createElement('h2');
    name.id = `app-${app.id}-name`;
    name.className = 'app-card-name';
    name.textContent = app.name;

    const desc = document.createElement('p');
    desc.className = 'app-card-desc';
    desc.textContent = app.description;

    const link = document.createElement('a');
    link.className = 'btn btn-accent app-card-link';
    link.href = app.url; // already validated by getVisibleApps
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.setAttribute('aria-label', `${app.buttonLabel} (opens in a new tab)`);
    link.appendChild(document.createTextNode(app.buttonLabel + ' '));
    const ext = document.createElement('i');
    ext.className = 'fa-solid fa-arrow-up-right-from-square';
    ext.setAttribute('aria-hidden', 'true');
    link.appendChild(ext);

    card.append(logo, category, name, desc, link);
    grid.appendChild(card);
  });
});
