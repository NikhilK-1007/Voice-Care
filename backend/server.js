const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const summaryRoutes = require('./routes/summary');
const transcribeRoutes = require('./routes/transcribe');
const followUpRoutes = require('./routes/followup');
const translateRoutes = require('./routes/translate');
const visitsRoutes = require('./routes/visits');
const privacyRoutes = require('./routes/privacy');
const chatRoutes = require('./routes/chat');
const {
  getModelChain,
  getLastGeminiFailure,
  getPoolMetrics,
  getProviderMetrics,
  hasConfiguredKeys
} = require('./services/geminiService');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

function parseTrustProxy(raw) {
  const value = String(raw ?? '').trim().toLowerCase();
  if (!value) return 1;
  if (value === 'true') return true;
  if (value === 'false') return false;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : 1;
}

app.disable('x-powered-by');
// Trust Render/Docker reverse proxy so req.ip reflects the real client IP
app.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY));

// Security headers with strict CSP compatible with Capacitor & Supabase
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://cdn.jsdelivr.net'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: [
          "'self'",
          'https://voice-care-v2-backend.onrender.com',
          'https://voice-care-t4gz.onrender.com',
          'https://jrszguszetsejyxpcncw.supabase.co',
          'wss://jrszguszetsejyxpcncw.supabase.co'
        ],
        mediaSrc: ["'self'", 'blob:', 'https://voice-care-v2-backend.onrender.com'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"]
      }
    },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    crossOriginEmbedderPolicy: false
  })
);

// Configure CORS for web browser, Render, and Capacitor Android/iOS origins
const rawAllowed = process.env.ALLOWED_ORIGINS?.trim();
const DEFAULT_SAFE_ORIGINS = [
  'https://localhost',
  'capacitor://localhost',
  'https://voice-care-v2-backend.onrender.com',
  'https://voice-care-t4gz.onrender.com'
];

app.use(
  cors({
    origin(origin, callback) {
      // Allow native mobile / curl / same-origin requests with no Origin header
      if (!origin) return callback(null, true);
      if (rawAllowed && rawAllowed !== '*') {
        const list = rawAllowed.split(',').map((o) => o.trim());
        return callback(null, list.includes(origin));
      }
      if (
        DEFAULT_SAFE_ORIGINS.includes(origin) ||
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
      ) {
        return callback(null, true);
      }
      return callback(new Error('Origin not allowed by CORS'));
    },
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Client-Id']
  })
);

// Voice notes are far larger than text requests, so that one endpoint gets its
// own body limit before the general JSON parser runs.
app.use('/api/transcribe', express.json({ limit: '12mb' }));
// Larger body limit for optional bug report screenshot payloads (max 5 MB image)
app.use('/api/chat', express.json({ limit: '7mb' }));
app.use(express.json({ limit: '100kb' }));

// Rate limit API endpoints by anonymous X-Client-Id (when valid) or IP,
// plus a global ceiling so spoofed IDs cannot bypass server capacity.
const RATE_LIMIT_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS) || 60 * 1000;
const CLIENT_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

// Rate limits still follow the client header or req.ip. The address helpers in
// services/clientAddress.js own every trust decision, so a spoofed
// X-Forwarded-For header can never unlock admin or another guest's scope.
function extractClientKey(req) {
  const raw = req.get('x-client-id');
  if (typeof raw === 'string' && CLIENT_ID_RE.test(raw.trim())) {
    return `cid:${raw.trim()}`;
  }
  return `ip:${req.ip || 'unknown'}`;
}

function createRateLimitHandler(defaultMessage) {
  return (_req, res, _next, options) => {
    const retryAfter = Math.max(1, Math.ceil((options.windowMs || RATE_LIMIT_WINDOW_MS) / 1000));
    res.set('Retry-After', String(retryAfter));
    res.status(429).json({
      success: false,
      error: defaultMessage,
      retryable: true,
      retryAfter
    });
  };
}

const globalLimiter = rateLimit({
  windowMs: RATE_LIMIT_WINDOW_MS,
  max: () => Number(process.env.GLOBAL_RATE_LIMIT) || 300,
  keyGenerator: () => 'global',
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path === '/health' || req.path === '/status',
  handler: createRateLimitHandler('Server is busy across all users. Please wait a moment and try again.')
});

const apiLimiter = rateLimit({
  windowMs: RATE_LIMIT_WINDOW_MS,
  max: () => Number(process.env.API_RATE_LIMIT) || 60,
  keyGenerator: extractClientKey,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path === '/health' || req.path === '/status',
  handler: createRateLimitHandler('Too many requests from this device. Please wait a moment and try again.')
});

const transcribeLimiter = rateLimit({
  windowMs: RATE_LIMIT_WINDOW_MS,
  max: () => Number(process.env.VOICE_RATE_LIMIT) || 25,
  keyGenerator: extractClientKey,
  standardHeaders: true,
  legacyHeaders: false,
  handler: createRateLimitHandler('Too many voice recordings from this device. Please wait a moment and try again.')
});

// Per-IP limiter runs BEFORE the global ceiling so a single attacker rotating
// spoofed X-Client-Id headers cannot exhaust the global bucket and lock out other doctors.
const ipLimiter = rateLimit({
  windowMs: RATE_LIMIT_WINDOW_MS,
  max: () => Number(process.env.IP_RATE_LIMIT) || Number(process.env.API_RATE_LIMIT) || 60,
  keyGenerator: (req) => `ip:${req.ip || 'unknown'}`,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path === '/health' || req.path === '/status',
  handler: createRateLimitHandler('Too many requests from this network. Please wait a moment and try again.')
});

app.use('/api', ipLimiter);
app.use('/api', apiLimiter);
app.use('/api', globalLimiter);
app.use('/api/transcribe', transcribeLimiter);

function buildHealthPayload() {
  const geminiConfigured = hasConfiguredKeys();
  const chain = getModelChain();
  return {
    status: 'ok',
    service: 'BharatCare Backend',
    geminiConfigured,
    demoMode: process.env.DEMO_MODE === 'true',
    demoFallbackEnabled: process.env.ALLOW_DEMO_FALLBACK !== 'false',
    model: chain[0] || process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite',
    modelChain: chain,
    queue: getPoolMetrics(),
    providers: getProviderMetrics(),
    lastGeminiFailure: getLastGeminiFailure(),
    timestamp: new Date().toISOString()
  };
}

// Health & lightweight status endpoints (never expose secrets or PHI)
app.get('/api/health', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(buildHealthPayload());
});

app.get('/api/status', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(buildHealthPayload());
});

app.use('/api', summaryRoutes);
app.use('/api', transcribeRoutes);
app.use('/api', followUpRoutes);
app.use('/api', translateRoutes);
app.use('/api', visitsRoutes);
app.use('/api', privacyRoutes);
app.use('/api', chatRoutes);

// Serve only the public mobile web frontend (deny dotfiles like .env)
const frontendDir = path.join(__dirname, '..', 'frontend', 'www');

// Serve the full VoiceCare web app at / (and keep /classic redirecting cleanly).
app.get('/', (_req, res) => res.sendFile(path.join(frontendDir, 'index.html')));
app.get('/classic', (_req, res) => res.redirect('/index.html'));

app.use(express.static(frontendDir, { dotfiles: 'deny' }));

// Return JSON 404 for all unknown /api/* endpoints regardless of HTTP verb
app.all('/api/*', (_req, res) => {
  return res.status(404).json({ success: false, error: 'API endpoint not found.' });
});

// Fallback to index.html for unknown app routes only. A missing file (for
// example `/js/app.js` after a bad deploy, or `/.env`) must be a real 404,
// not the app shell with a 200, so the browser can report the real problem.
app.get('*', (req, res) => {
  const looksLikeFile = /\.[a-z0-9]+$/i.test(req.path) || /(^|\/)\./.test(req.path);
  if (looksLikeFile) {
    res.set('Cache-Control', 'no-store');
    return res.status(404).type('text/plain').send('Not found');
  }
  return res.sendFile(path.join(frontendDir, 'index.html'));
});

// Production error handler (never leak stack traces or internal details)
app.use((err, _req, res, _next) => {
  if (err && err.message === 'Origin not allowed by CORS') {
    return res.status(403).json({ success: false, error: 'Origin not allowed.' });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, error: 'Invalid JSON request body.' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ success: false, error: 'Request body is too large.' });
  }
  console.error('[VoiceCare Server Error]:', err?.message || 'Unknown error');
  return res.status(500).json({ success: false, error: 'Internal server error.' });
});

if (require.main === module) {
  // Bind to all interfaces so a phone on the same Wi-Fi can reach the API.
  const HOST = process.env.HOST?.trim() || '0.0.0.0';

  const server = app.listen(PORT, HOST, () => {
    console.log(`VoiceCare backend running at http://localhost:${PORT}`);
    if (HOST === '0.0.0.0') {
      console.log(
        `Phone testing: use this computer's Wi-Fi IP, e.g. http://192.168.1.9:${PORT} (run ipconfig to confirm)`
      );
    }
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `Port ${PORT} is already in use. Either VoiceCare is already running, or another app is using port ${PORT}.`
      );
      console.error(
        'Stop the other Node process (or change PORT in backend/.env) and try again.'
      );
      process.exit(1);
    }
    throw err;
  });
}

module.exports = app;
