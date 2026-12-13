# VoiceCare — Security Check Report

Date: 29 November 2026
Scope: `backend/` (Express API), `frontend/www/` (web/PWA), `supabase/schema.sql`, Dockerfile/docker-compose.
Environment: local backend on `http://127.0.0.1:3000` in demo mode (`ALLOW_DEMO_FALLBACK=true`), plus the deployed Supabase project over HTTPS.

## Summary

| Area | Result |
| --- | --- |
| Dependency vulnerabilities (`npm audit`) | 0 (0 low, 0 moderate, 0 high, 0 critical) |
| Secrets in repository | No server secrets committed; one client Firebase key (expected) |
| HTTP security headers | Pass (CSP, X-Frame-Options, nosniff, Referrer-Policy, no `X-Powered-By`) |
| CORS policy | Pass (foreign origin 403, preflight not reflected) |
| Input validation / body limits | Pass after one fix (oversized body returned 500, now 413) |
| Rate limiting | Pass (30/min API, 15/min transcribe, 429 verified) |
| Error handling | Pass (generic messages, no stack traces) |
| Static file / path traversal | Pass (dotfiles not served; traversal falls back to `index.html`) |
| Supabase Row Level Security | Pass (anonymous read denied with 42501) |
| Output escaping (XSS) | Pass for summary, symptoms, patients, history and doctor view |
| Container hardening | Pass (non-root `node` user, `.env` stripped, production mode) |

26 automated probe checks passed; 6 initial "failures" were false positives (SPA fallback) or the 500 body-limit defect that has been fixed.

## Detailed results

### 1. Dependencies
`cd backend && npm audit` → `{"info":0,"low":0,"moderate":0,"high":0,"critical":0}`.
Dependencies are limited to `express`, `cors`, `helmet`, `express-rate-limit`, `dotenv`; the Gemini key is used server-side only.

### 2. Secrets
- `backend/.env` exists locally, is listed in `.gitignore`, and `git log --all -- backend/.env .env` is empty (never committed).
- No `AIza…` Gemini key, `sk-…` token, or Supabase `service_role` key in source, docs or config.
- `frontend/android/app/google-services.json` contains a Firebase Android API key. This is a client-side identifier by design, but it should be restricted in Google Cloud Console to the app package name and signing SHA-1.
- `/api/health` reports only booleans and model names; it never echoes the key.
- The Supabase URL + publishable key in `frontend/www/js/config.js` are public by design; safety depends on RLS (verified below).

### 3. HTTP headers (helmet)
Verified on `/`: `Content-Security-Policy` (default-src 'self', `frame-ancestors 'none'`, `object-src 'none'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options`, `Referrer-Policy: strict-origin-when-cross-origin`, no `X-Powered-By`.
Note: HSTS is only sent over HTTPS (not on the local HTTP server); it applies on Render.

### 4. CORS
- `Origin: https://evil.example` → **403** `Origin not allowed.`
- `Origin: http://localhost:3000` → allowed.
- Preflight from the evil origin does not reflect `Access-Control-Allow-Origin`.
- `ALLOWED_ORIGINS=*` does **not** open CORS: the code treats `*` as "use the safe default list" (localhost, Capacitor, Render).

### 5. Input validation and limits
- Missing, empty, whitespace-only and 2-character `patientText` → 400.
- Text longer than the allowed length → 400.
- Malformed JSON → 400 with a generic message.
- 200 KB body → **413** after the fix below (previously 500).
- `/api/transcribe`: short audio 400, non-base64 payload 400, unsupported MIME 415, >9 MB base64 413.
- `patientText` is trimmed and length-capped before reaching the model; `extraNotes` is capped at 1400 characters; follow-up answers are capped per item.

### 6. Rate limiting
- Global `/api` limiter: 30 requests/minute/IP → the 25th rapid request onwards returned 429.
- Transcribe limiter: 15 requests/minute/IP.
- `trust proxy` is set to 1 for Render, so client IPs are not collapsed behind the proxy.

### 7. Error handling
- Unknown `/api/*` routes and methods return JSON 404 `{"success":false}`.
- 500 responses contain no stack trace, file path or internal message.
- CORS rejection returns 403 rather than leaking through the generic handler.

### 8. Static file serving and traversal
- `/.env`, `/.git/config`, `/backend/.env`, `/%2e%2e/backend/.env` and `/..%2fbackend/.env` do not return file contents (the SPA fallback serves `index.html`); a content check for `GEMINI_API_KEY` returned 0 matches.
- `express.static` uses `dotfiles: 'deny'`.
- Normalized assets such as `/css/../js/config.js` still resolve correctly.

### 9. Supabase / RLS
- Anonymous REST read of `public.summaries` → **401**, `42501 permission denied for table summaries`.
- `schema.sql` enables RLS and defines exactly four policies (`select/insert/update/delete`) restricted to `auth.uid() = user_id`.
- Cloud writes use the signed-in session and always set `user_id` from the session, not from client input.
- Passwords, sessions and tokens are handled by Supabase Auth; the app stores only the resulting user object locally.

### 10. XSS / output escaping
- AI and patient text are inserted through `escapeHtml()` in: summary sections, possible symptoms, urgent flags, follow-up answers, patient cards, history list and doctor view.
- Free-text "patient's words" uses `textContent`.
- CSP additionally blocks inline scripts and only allows `self` + jsdelivr for scripts.

### 11. Container / deployment
- Dockerfile runs as the non-root `node` user, deletes any copied `.env`, sets `NODE_ENV=production`, and has a healthcheck.
- `docker-compose.yml` does not bake secrets; `GEMINI_API_KEY` is passed from the environment.
- The server binds `0.0.0.0` by default for phone testing. Keep that only on trusted networks; Render terminates TLS in front of it.

## Findings

### Fixed in this pass
1. **Oversized request body returned HTTP 500.** `express.json` raised `entity.too.large`, which fell through to the generic 500 handler. `backend/server.js` now maps it to **413** with `Request body is too large.` Verified with a 200 KB payload and the test suite still passes 9/9.

### Open / accepted risks (recommendations)
2. **No authentication on the AI endpoints.** `/api/summarize`, `/api/regenerate`, `/api/follow-up` and `/api/transcribe` are open to anyone who can reach the server; only rate limits protect the Gemini quota. For a public deployment, add an app token/App Check or put the API behind an authenticated gateway.
3. **Firebase Android API key** in `google-services.json` should be restricted by package name + signing certificate in Google Cloud Console.
4. **Health data at rest on the device** (localStorage: patients, prescriptions, summaries) is not encrypted and there is no app lock. On a shared phone this is the main privacy risk. Consider Android Keystore-backed encryption or a PIN lock if the app is used outside a clinic.
5. **No HSTS on plain HTTP** deployments; ensure production is HTTPS-only (Render provides this).
6. **Demo fallback is on by default** (`ALLOW_DEMO_FALLBACK=true`). Keep it off in production so failures are visible rather than silently returning local extractions.

## How to re-run

```bash
cd backend && npm audit
cd backend && npm test                       # 9/9
GEMINI_API_KEY= ALLOW_DEMO_FALLBACK=true PORT=3000 HOST=127.0.0.1 node server.js

# headers
curl -sI http://127.0.0.1:3000/ | grep -iE 'content-security|x-frame|x-content|referrer'
# CORS
curl -s -o /dev/null -w '%{http_code}\n' -H 'Origin: https://evil.example' http://127.0.0.1:3000/api/health   # 403
# validation + body limit
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:3000/api/summarize   # 400
# RLS
curl -s -H 'apikey: <publishable-key>' -H 'Authorization: Bearer <publishable-key>' \
  'https://<project>.supabase.co/rest/v1/summaries?select=id&limit=1'    # 401 / []
```
