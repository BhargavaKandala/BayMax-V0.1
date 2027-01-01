const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
// Only the local SQLite preview and a freshly created fictional application.
function review(id, action) {
  assert.match(id, /^[a-f0-9-]{36}$/);
  const cwd = path.resolve(__dirname, '../../backend');
  const python = path.join(
    cwd,
    '.venv',
    process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
  );
  const args = ['review_doctor.py', action, id, '--reviewer', 'browser-test'];
  if (action === 'correct') args.push('--field', 'registration');
  if (action === 'approve')
    args.push(
      '--identity-checked',
      '--register-checked',
      '--source',
      'Fictional register',
      '--until',
      new Date(Date.now() + 10 * 86400000).toISOString(),
    );
  execFileSync(python, args, {
    cwd,
    env: { ...process.env, DATABASE_URL: 'sqlite+aiosqlite:///./preview.db', FIREBASE_ENABLED: 'false' },
  });
}

module.exports = review;
