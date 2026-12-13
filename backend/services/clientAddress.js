/**
 * BharatCare client address helpers
 *
 * Security note: `req.ip` follows X-Forwarded-For when `trust proxy` is on.
 * A caller can put any value in that header. Use `socketAddress()` for any
 * decision about identity or trust, because the operating system sets the
 * socket address and the caller cannot change it.
 */

function socketAddress(req) {
  const raw =
    (req && req.socket && req.socket.remoteAddress) ||
    (req && req.connection && req.connection.remoteAddress) ||
    '';
  return String(raw)
    .replace(/^::ffff:/i, '')
    .trim();
}

function isLoopbackIp(ip) {
  const value = String(ip || '')
    .replace(/^::ffff:/i, '')
    .trim();
  return value === '127.0.0.1' || value === '::1';
}

function isLoopbackRequest(req) {
  return isLoopbackIp(socketAddress(req));
}

module.exports = { socketAddress, isLoopbackIp, isLoopbackRequest };
