/**
 * Builds the web bundle that goes inside the Android app.
 *
 * The new UI lives in www/new/ and uses paths like /new/app.css when the
 * backend serves it. Inside the app the files sit at the bundle root, so we
 * copy them to www-app/ and rewrite "/new/" to "./".
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const srcDir = path.join(root, 'www', 'new');
const outDir = path.join(root, 'www-app');

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    // Source-only files are not needed in the app bundle.
    if (entry.name === 'input.css' || entry.name === 'tailwind.config.js') continue;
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

// The logo used by the welcome screen comes from the shared assets folder.
const logo = path.join(root, 'www', 'assets', 'logo.png');
if (fs.existsSync(logo)) {
  fs.mkdirSync(path.join(outDir, 'img'), { recursive: true });
  fs.copyFileSync(logo, path.join(outDir, 'img', 'logo.png'));
}

for (const file of ['index.html']) {
  const filePath = path.join(outDir, file);
  if (!fs.existsSync(filePath)) continue;
  const html = fs.readFileSync(filePath, 'utf8').replace(/"\/new\//g, '"./');
  fs.writeFileSync(filePath, html);
}

console.log('[VoiceCare] App web bundle ready in www-app/');
