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

   Roles use the portal's real identifiers: 'student' and 'staff'
   (staff = trainer).
   ============================================================ */
(function (root) {
  'use strict';

  // Only these hostnames may ever be linked to. Exact match, no wildcards.
  const APPROVED_HOSTS = Object.freeze(['console.aws.amazon.com']);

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
  ]);

  /** The single allowed HTTP exception: the exact string, re-verified field by field after parsing. */
  function isApprovedExactHttpUrl(value) {
    if (typeof value !== 'string' || !APPROVED_EXACT_HTTP_URLS.includes(value)) return false;
    let u;
    try { u = new URL(value); } catch (_) { return false; }
    return u.protocol === 'http:' && u.hostname === '192.168.1.9' && u.port === '' && !u.username && !u.password &&
      u.pathname === '/' && !u.search && !u.hash;
  }

  /** True for the one exact Pnet HTTP URL, or an https URL (no credentials, no port) on an approved host. */
  function isApprovedUrl(value, hosts) {
    if (typeof value !== 'string') return false;
    if (isApprovedExactHttpUrl(value)) return true;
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

  const api = Object.freeze({ APPS, APPROVED_HOSTS, APPROVED_EXACT_HTTP_URLS, isApprovedUrl, getVisibleApps });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ArckApps = api;
})(typeof window !== 'undefined' ? window : globalThis);
