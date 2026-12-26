// Bundle an offline shell with the exact files emitted by this Expo export.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const dist = path.resolve(__dirname, '../dist');
const html = path.join(dist, 'index.html');
const tags =
  '<meta name="theme-color" content="#00574F"><link rel="manifest" href="/manifest.webmanifest"><script defer src="/register-worker.js"></script>';
const source = fs.readFileSync(html, 'utf8');
if (!source.includes('register-worker.js'))
  fs.writeFileSync(html, source.replace('</head>', tags + '</head>'));
const files = fs
  .readdirSync(dist, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name !== 'sw.js' && entry.name !== 'metadata.json')
  .map((entry) => path.relative(dist, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
  .sort();
const digest = createHash('sha256');
for (const f of files) digest.update(f).update(fs.readFileSync(path.join(dist, f)));
const worker = fs.readFileSync(path.join(__dirname, 'worker.js'), 'utf8');
const version = digest.update(worker).digest('hex').slice(0, 16);
fs.writeFileSync(
  path.join(dist, 'sw.js'),
  'const VERSION = "ms-static-' +
    version +
    '";\nconst FILES = ' +
    JSON.stringify(files.map((f) => '/' + f)) +
    ';\n' +
    worker,
);
console.log('Packaged', files.length, 'static assets for offline use.');
