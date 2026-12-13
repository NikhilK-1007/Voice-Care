/**
 * Checks that the Android bundle still matches `frontend/www`.
 *
 * `npm run cap:sync` copies `www-app/` into
 * `frontend/android/app/src/main/assets/public`. This script fails when a file
 * was edited in `www/` but the app bundle was never refreshed, so a phone build
 * cannot silently ship old code.
 *
 * Run: npm run check:bundle
 * Exit code 0 = in sync, 1 = different.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const sourceDir = path.join(root, 'www');
const bundleDir = path.join(root, 'android', 'app', 'src', 'main', 'assets', 'public');

// These exist only in the Android bundle.
const BUNDLE_ONLY = new Set(['cordova.js', 'cordova_plugins.js']);

function listFiles(dir, base = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listFiles(path.join(dir, entry.name), rel));
    else out.push(rel);
  }
  return out;
}

if (!fs.existsSync(bundleDir)) {
  console.error('[BharatCare] Android bundle is missing: ' + bundleDir);
  process.exit(1);
}

const source = listFiles(sourceDir);
const bundle = listFiles(bundleDir).filter((file) => !BUNDLE_ONLY.has(file));
const sourceSet = new Set(source);
const bundleSet = new Set(bundle);

const missing = source.filter((file) => !bundleSet.has(file));
const stale = [];
for (const file of source) {
  if (!bundleSet.has(file)) continue;
  const a = fs.readFileSync(path.join(sourceDir, file));
  const b = fs.readFileSync(path.join(bundleDir, file));
  if (!a.equals(b)) stale.push(file);
}
const extra = bundle.filter((file) => !sourceSet.has(file));

if (!missing.length && !stale.length && !extra.length) {
  console.log(`[BharatCare] Bundle in sync: ${source.length} files.`);
  process.exit(0);
}

if (missing.length) console.error('Missing in app bundle:\n  ' + missing.join('\n  '));
if (stale.length) console.error('Different content:\n  ' + stale.join('\n  '));
if (extra.length) console.error('Only in app bundle:\n  ' + extra.join('\n  '));
console.error('\nRun: cd frontend && npm run cap:sync');
process.exit(1);
