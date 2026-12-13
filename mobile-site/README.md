# VoiceCare phone site

This folder is a static copy of the new UI. It is hosted so the app can be opened
on a phone without a computer.

- `public/` - the same pages as `frontend/www/new`, with relative asset paths.
- `worker.js` - serves `public/` from the site assets.
- `manifest.json` - the hosting manifest.
- `SITE_ID.txt` - the site id in the hosting panel.

The pages use sample data only. They do not call the backend.

To rebuild after a change in `frontend/www/new`, copy the files again and keep
relative paths (`./app.css`, `./vendor/lucide.min.js`, `./img/...`).
