const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
// Only the local SQLite preview and a freshly created fictional application.
function review(id, action) {
  assert.match(id, /^[a-f0-9-]{36}$/);
  const cwd = path.resolve(__dirname, '../../backend');
  let database = 'sqlite+aiosqlite:///./preview.db';
  if (process.env.MS_RELAY_PIN) {
    const temp = path.resolve(process.env.MS_LOCAL_TEST_DIR);
    assert.equal(path.dirname(temp), path.resolve(require('node:os').tmpdir()));
    assert.match(path.basename(temp), /^baymax-relay-[\w-]+$/);
    database = 'sqlite+aiosqlite:///' + path.join(temp, 'relay.db').replaceAll('\\', '/');
  }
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
    env: {
      ...process.env,
      DATABASE_URL: database,
      FIREBASE_ENABLED: 'false',
      DOCTRACE_API_KEY: '',
      DOCTOR_REGISTRY_FILE: '',
    },
  });
}

module.exports = review;
