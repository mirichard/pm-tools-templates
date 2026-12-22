// The default deployment is local-only. A separately deployed frontend or
// reverse proxy must explicitly configure its exact origin and Host value.
function requestBoundary(env = process.env) {
  const port = Number(env.PORT || 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid API port');
  const hosts = new Set(['localhost','127.0.0.1','[::1]']);
  const allowedHosts = new Set();
  const allowedOrigins = new Set();
  for (const host of hosts) {
    for (const listenPort of [80, 3000, port]) {
      allowedHosts.add(host + (listenPort === 80 ? '' : ':' + listenPort));
      allowedOrigins.add('http://' + host + (listenPort === 80 ? '' : ':' + listenPort));
    }
    allowedHosts.add(host + ':80');
  }
  for (const raw of (env.TEMPLATE_SELECTOR_ALLOWED_ORIGINS || '').split(',').filter(Boolean)) {
    const origin = raw.trim();
    const url = new URL(origin);
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin) {
      throw new Error('Expected exact configured HTTP(S) origin');
    }
    allowedOrigins.add(origin);
    allowedHosts.add(url.host.toLowerCase());
  }
  for (const raw of (env.TEMPLATE_SELECTOR_ALLOWED_HOSTS || '').split(',').filter(Boolean)) {
    const host = raw.trim().toLowerCase();
    if (!/^(?:[a-z0-9.-]+|\[[0-9a-f:]+\])(?::[0-9]{1,5})?$/.test(host)) {
      throw new Error('Expected exact configured Host');
    }
    allowedHosts.add(host);
  }
  function permits(headers, method = 'GET') {
    const { host, origin } = headers;
    if (typeof host !== 'string' || !allowedHosts.has(host.toLowerCase())) return false;
    if (origin !== undefined && (typeof origin !== 'string' || !allowedOrigins.has(origin))) return false;
    const fetchSite = headers['sec-fetch-site'];
    if (fetchSite !== undefined && !['same-origin', 'same-site', 'cross-site', 'none'].includes(fetchSite)) return false;
    if (fetchSite === 'cross-site' && origin === undefined) return false;
    // Same-site is not the same as same-origin (ports, sibling hosts). For
    // state changes, require an explicitly allowed Origin from that browser.
    // Direct non-browser clients remain supported and safe read navigation
    // is unaffected.
    if (fetchSite === 'same-site' && origin === undefined &&
        !['GET', 'HEAD', 'OPTIONS'].includes(method)) return false;
    return true;
  }
  return { port, host: env.HOST || '127.0.0.1', allowedOrigins: [...allowedOrigins], permits };
}
module.exports = { requestBoundary };
