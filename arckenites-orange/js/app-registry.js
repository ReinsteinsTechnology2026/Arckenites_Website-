/* ============================================================
   ARCKENITES PORTAL — APP LAUNCHER REGISTRY
   Static, centralized list of external applications shown on app.html.
   This is NAVIGATION ONLY: it never collects credentials, never proxies
   traffic and never grants access in the target service.

   To add an application: append one entry to APPS below, and add its
   hostname to APPROVED_HOSTS. Entries that are disabled, have a role the
   viewer lacks, or whose URL is not an https URL on an approved host are
   never returned by getVisibleApps().

   SINGLE EXCEPTION TO "HTTPS + APPROVED HOST": Pnet is served over plain HTTP from a private LAN address.
   Only the one exact string in APPROVED_EXACT_HTTP_URLS (http://192.168.1.9/) is allowed. It is matched as a
   whole string, never by pattern, so other HTTP URLs, other private/loopback addresses, other ports, paths,
   query strings, fragments, embedded credentials and lookalike hosts are all rejected.
   Pnet notes: it is reachable ONLY from a network (or VPN) that can route to 192.168.1.9 and traffic to it is
   NOT encrypted. The portal only links to it: no iframe, no proxy, no credential collection, no port forwarding.

   EXACT HTTPS DESTINATIONS: the other new applications are allowed only by exact whole-string match
   (APPROVED_EXACT_HTTPS_URLS), re-verified after parsing. No other path, query, fragment, port or credential on
   those hosts is accepted (for example only https://github.com/codespaces on github.com, never the whole host).
   AWS keeps its original rule (https on console.aws.amazon.com, any path).

   Application notes (links only: no iframe, no proxy, no SSO, no credential collection, no auto-provisioning):
   - Draw.io (app.diagrams.net): browser diagramming. No installation.
   - VS Code (vscode.dev): browser code editor. VS Code for the Web cannot run a local terminal, compile, run or debug
     native code; use GitHub Codespaces for that. It is never linked to a desktop download or a vscode:// handler.
   - GCP / Azure DevOps: users sign in directly at Google / Microsoft; the portal never sees those credentials.
   - GitHub Codespaces: needs a GitHub sign-in; GitHub usage limits and possible charges apply. The portal never
     creates Codespaces, repositories or any paid resource.
   - Visual Studio: intentionally NOT registered. It cannot run in a browser; it will be added only when a real remote
     lab endpoint exists (see the external architecture report). Never link its download page.

   Icons: iconSrc must be a same-origin file under assets/app-icons/ (strict pattern); `icon` is a Font Awesome fallback.
   The icons are simplified original glyphs, not the vendors' official logos (trademarks belong to their owners).

   Roles use the portal's real identifiers: 'student' and 'staff'
   (staff = trainer).
   ============================================================ */
(function (root) {
  'use strict';

  // Only these hostnames may ever be linked to. Exact match, no wildcards.
  const APPROVED_HOSTS = Object.freeze(['console.aws.amazon.com']);

  // Exact HTTPS destinations for the additional applications (whole-string match; see header).
  const APPROVED_EXACT_HTTPS_URLS = Object.freeze([
    'https://app.diagrams.net/',
    'https://vscode.dev/',
    'https://console.cloud.google.com/',
    'https://dev.azure.com/',
    'https://github.com/codespaces',
  ]);

  // The ONLY plain-HTTP destination ever allowed (Pnet, private LAN). Exact whole-string match, see header.
  const APPROVED_EXACT_HTTP_URLS = Object.freeze(['http://192.168.1.9/']);

  const APPS = Object.freeze([
    Object.freeze({
      id: 'aws',
      name: 'Amazon Web Services',
      shortName: 'AWS',
      description: 'Access the AWS Management Console for cloud computing, practical labs and cloud resource management.',
      category: 'Cloud Computing',
      icon: 'fa-brands fa-aws',
      url: 'https://console.aws.amazon.com/',
      buttonLabel: 'Open AWS Console',
      enabled: true,
      roles: Object.freeze(['student', 'staff']),
      order: 10,
    }),
    Object.freeze({
      id: 'pnet',
      name: 'Pnet',
      shortName: 'Pnet',
      description: 'Pnet application. Reachable only from an authorised network or VPN; the connection uses unencrypted HTTP.',
      category: 'Networking',
      icon: 'fa-solid fa-network-wired',
      url: 'http://192.168.1.9/',
      buttonLabel: 'Open Pnet',
      enabled: true,
      roles: Object.freeze(['student', 'staff']),
      order: 20,
    }),
    Object.freeze({
      id: 'drawio',
      name: 'Draw.io',
      shortName: 'Draw.io',
      description: 'Browser-based diagramming for network diagrams, architecture diagrams and flowcharts. No installation required.',
      category: 'Design',
      icon: 'fa-solid fa-diagram-project',
      iconSrc: 'assets/app-icons/drawio.svg',
      url: 'https://app.diagrams.net/',
      buttonLabel: 'Open Draw.io',
      enabled: true,
      roles: Object.freeze(['student', 'staff']),
      order: 30,
    }),
    Object.freeze({
      id: 'vscode',
      name: 'VS Code',
      shortName: 'VS Code',
      description: 'Browser-based source code editor (VS Code for the Web). It cannot run a local terminal, compile, execute or debug native code; use GitHub Codespaces for that.',
      category: 'Development',
      icon: 'fa-solid fa-code',
      iconSrc: 'assets/app-icons/vscode.svg',
      url: 'https://vscode.dev/',
      buttonLabel: 'Open VS Code',
      enabled: true,
      roles: Object.freeze(['student', 'staff']),
      order: 40,
    }),
    Object.freeze({
      id: 'gcp',
      name: 'GCP',
      shortName: 'GCP',
      description: 'Google Cloud console. Sign in directly with Google; the portal does not handle credentials or provision resources.',
      category: 'Cloud Computing',
      icon: 'fa-brands fa-google',
      iconSrc: 'assets/app-icons/gcp.svg',
      url: 'https://console.cloud.google.com/',
      buttonLabel: 'Open GCP Console',
      enabled: true,
      roles: Object.freeze(['student', 'staff']),
      order: 50,
    }),
    Object.freeze({
      id: 'azure-devops',
      name: 'Azure DevOps',
      shortName: 'Azure DevOps',
      description: 'Azure Repos, Boards and Pipelines. Sign in directly with Microsoft; the portal does not handle credentials.',
      category: 'DevOps',
      icon: 'fa-brands fa-microsoft',
      iconSrc: 'assets/app-icons/azure-devops.svg',
      url: 'https://dev.azure.com/',
      buttonLabel: 'Open Azure DevOps',
      enabled: true,
      roles: Object.freeze(['student', 'staff']),
      order: 60,
    }),
    Object.freeze({
      id: 'github-codespaces',
      name: 'GitHub Codespaces',
      shortName: 'Codespaces',
      description: 'Cloud development environment with terminal, code execution and debugging. Requires a GitHub sign-in; GitHub usage limits and possible charges apply.',
      category: 'Development',
      icon: 'fa-brands fa-github',
      iconSrc: 'assets/app-icons/github-codespaces.svg',
      url: 'https://github.com/codespaces',
      buttonLabel: 'Open GitHub Codespaces',
      enabled: true,
      roles: Object.freeze(['student', 'staff']),
      order: 70,
    }),
  ]);

  /** The single allowed HTTP exception: the exact string, re-verified field by field after parsing. */
  function isApprovedExactHttpUrl(value) {
    if (typeof value !== 'string' || !APPROVED_EXACT_HTTP_URLS.includes(value)) return false;
    let u;
    try { u = new URL(value); } catch (_) { return false; }
    return u.protocol === 'http:' && u.hostname === '192.168.1.9' && u.port === '' && !u.username && !u.password &&
      u.pathname === '/' && !u.search && !u.hash;
  }

  /** Exact HTTPS destination from the allow-list; re-verified field by field after parsing. */
  function isApprovedExactHttpsUrl(value) {
    if (typeof value !== 'string' || !APPROVED_EXACT_HTTPS_URLS.includes(value)) return false;
    let u;
    try { u = new URL(value); } catch (_) { return false; }
    return u.protocol === 'https:' && u.href === value && u.port === '' && !u.username && !u.password && !u.search && !u.hash;
  }

  /** True for the one exact Pnet HTTP URL, or an https URL (no credentials, no port) on an approved host. */
  function isApprovedUrl(value, hosts) {
    if (typeof value !== 'string') return false;
    if (isApprovedExactHttpUrl(value) || isApprovedExactHttpsUrl(value)) return true;
    let u;
    try { u = new URL(value); } catch (_) { return false; }
    return u.protocol === 'https:' && !u.username && !u.password && !u.port &&
      (hosts || APPROVED_HOSTS).includes(u.hostname);
  }

  /**
   * Apps the given role may see: enabled, role-allowed, approved URL,
   * unique id, sorted by display order. `apps`/`hosts` are injectable for tests.
   */
  function getVisibleApps(role, apps, hosts) {
    const seen = new Set();
    return (apps || APPS)
      .filter((a) => {
        if (!a || typeof a.id !== 'string' || !a.id || seen.has(a.id)) return false;
        if (a.enabled !== true) return false;
        if (!Array.isArray(a.roles) || !a.roles.includes(role)) return false;
        if (!isApprovedUrl(a.url, hosts)) return false;
        seen.add(a.id);
        return true;
      })
      .slice()
      .sort((x, y) => (x.order || 0) - (y.order || 0));
  }

  const api = Object.freeze({ APPS, APPROVED_HOSTS, APPROVED_EXACT_HTTP_URLS, APPROVED_EXACT_HTTPS_URLS, isApprovedUrl, getVisibleApps });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ArckApps = api;
})(typeof window !== 'undefined' ? window : globalThis);
