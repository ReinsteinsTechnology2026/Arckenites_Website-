/* ============================================================
   ARCKENITES PORTAL — APP LAUNCHER REGISTRY
   Static, centralized list of external applications shown on app.html.
   This is NAVIGATION ONLY: it never collects credentials, never proxies
   traffic and never grants access in the target service.

   To add an application: append one entry to APPS below, and add its
   hostname to APPROVED_HOSTS. Entries that are disabled, have a role the
   viewer lacks, or whose URL is not an https URL on an approved host are
   never returned by getVisibleApps().

   Roles use the portal's real identifiers: 'student' and 'staff'
   (staff = trainer).
   ============================================================ */
(function (root) {
  'use strict';

  // Only these hostnames may ever be linked to. Exact match, no wildcards.
  const APPROVED_HOSTS = Object.freeze(['console.aws.amazon.com']);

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
  ]);

  /** True only for an https URL, no embedded credentials, on an approved host. */
  function isApprovedUrl(value, hosts) {
    if (typeof value !== 'string') return false;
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

  const api = Object.freeze({ APPS, APPROVED_HOSTS, isApprovedUrl, getVisibleApps });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ArckApps = api;
})(typeof window !== 'undefined' ? window : globalThis);
