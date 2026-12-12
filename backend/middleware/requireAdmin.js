/**
 * VoiceCare Admin Role Middleware
 *
 * Verifies the caller's Supabase JWT against Supabase Auth using their own
 * Bearer token (no service-role key needed) and checks that their email is
 * listed in ADMIN_EMAILS (comma-separated env var).
 *
 * When ADMIN_EMAILS is NOT configured in local dev (NODE_ENV !== 'production'),
 * requests pass through with req.isAdmin = true so offline/local demos work.
 * As soon as ADMIN_EMAILS is set (or in production), access is strictly
 * enforced server-side.
 */

function getAdminEmails() {
  return String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function isAdminEmail(email) {
  const admins = getAdminEmails();
  if (!admins.length) return false;
  return admins.includes(String(email || '').trim().toLowerCase());
}

async function resolveSupabaseUser(req) {
  const authHeader = String(req.get('authorization') || '');
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) {
    return { error: 'Missing Bearer token.', status: 401 };
  }
  const token = match[1].trim();
  const supabaseUrl = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const supabaseKey = String(process.env.SUPABASE_ANON_KEY || '').trim();
  if (!supabaseUrl || !supabaseKey) {
    return { error: 'Admin auth is not configured on the server (missing SUPABASE_URL / SUPABASE_ANON_KEY).', status: 503 };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: supabaseKey
      },
      signal: controller.signal
    });
    if (!res.ok) {
      return { error: 'Invalid or expired session token.', status: 401 };
    }
    const user = await res.json();
    return { user };
  } catch {
    return { error: 'Could not verify session with Supabase Auth.', status: 502 };
  } finally {
    clearTimeout(timer);
  }
}

async function requireAdmin(req, res, next) {
  const admins = getAdminEmails();
  const isProd = process.env.NODE_ENV === 'production';

  // Local dev / test ergonomics: allow when no allowlist is configured outside production
  if (!admins.length && !isProd) {
    req.isAdmin = true;
    req.adminEmail = 'local-dev';
    return next();
  }

  if (!admins.length && isProd) {
    return res.status(403).json({
      success: false,
      error: 'Admin access is disabled (ADMIN_EMAILS is not configured).'
    });
  }

  const resolved = await resolveSupabaseUser(req);
  if (resolved.error) {
    return res.status(resolved.status).json({ success: false, error: resolved.error });
  }

  const email = resolved.user && resolved.user.email;
  if (!isAdminEmail(email)) {
    return res.status(403).json({
      success: false,
      error: 'Admin account required for this action.'
    });
  }

  req.isAdmin = true;
  req.adminEmail = String(email).toLowerCase();
  return next();
}

module.exports = {
  getAdminEmails,
  isAdminEmail,
  requireAdmin
};
