/**
 * Builds the web bundle that goes inside the Android app.
 *
 * Uses the full working VoiceCare app in www/ (Auth, Sign-in/Sign-out, Admin
 * Privacy & Security Center, real Gemini AI summary, real Supabase cloud sync,
 * real mother-tongue voice recording & follow-up translation, jsPDF export,
 * and Emergent's Help & FAQs offline chatbot) — never the static mockup in
 * www/new/.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const srcDir = path.join(root, 'www');
const outDir = path.join(root, 'www-app');

const SKIP_DIRS = new Set(['new', 'chat']);

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (entry.isDirectory() && SKIP_DIRS.has(entry.name)) continue;
    const fromPath = path.join(from, entry.name);
    const toPath = path.join(to, entry.name);
    if (entry.isDirectory()) {
      copyDir(fromPath, toPath);
    } else {
      fs.copyFileSync(fromPath, toPath);
    }
  }
}

fs.rmSync(outDir, { recursive: true, force: true });
copyDir(srcDir, outDir);

console.log('[VoiceCare] Full real app bundle ready in www-app/');
