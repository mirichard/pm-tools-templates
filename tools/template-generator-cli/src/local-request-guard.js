// Local-only application surfaces: prevent untrusted browser origins and DNS
// rebinding from reaching the CLI services, including their WebSocket API.
const LOOPBACK_HOST = '127.0.0.1';

function allowLocalRequest(req) {
  const port = req.socket?.localPort;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return false;
  const host = typeof req.headers.host === 'string' ? req.headers.host.toLowerCase() : '';
  const suffix = port === 80 ? '' : `:${port}`;
  const hosts = [`localhost${suffix}`, `127.0.0.1${suffix}`, `localhost:${port}`, `127.0.0.1:${port}`];
  if (!hosts.includes(host)) return false;
  const origin = req.headers.origin;
  if (origin !== undefined && origin !== `http://${host}`) return false;
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin' && site !== 'none') return false;
  return true;
}

function localRequestGuard(req, res, next) {
  if (!allowLocalRequest(req)) return res.status(403).json({ error: 'Local same-origin requests only' });
  return next();
}

module.exports = { LOOPBACK_HOST, allowLocalRequest, localRequestGuard };
