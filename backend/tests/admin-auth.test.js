const test = require('node:test');
const assert = require('node:assert/strict');
const { getAdminEmails, isAdminEmail } = require('../middleware/requireAdmin');
const app = require('../server');

test('Admin allowlist matches emails case-insensitively and rejects others', () => {
  const prev = process.env.ADMIN_EMAILS;
  process.env.ADMIN_EMAILS = ' Admin@VoiceCare.in , sec-ops@clinic.org ';
  try {
    assert.deepEqual(getAdminEmails(), ['admin@voicecare.in', 'sec-ops@clinic.org']);
    assert.equal(isAdminEmail('admin@voicecare.in'), true);
    assert.equal(isAdminEmail('ADMIN@VOICECARE.IN'), true);
    assert.equal(isAdminEmail('doctor@clinic.org'), false);
    assert.equal(isAdminEmail(''), false);
  } finally {
    if (prev === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = prev;
  }
});

test('GET /api/admin/me refuses missing token when ADMIN_EMAILS is configured', async () => {
  const prev = process.env.ADMIN_EMAILS;
  process.env.ADMIN_EMAILS = 'admin@voicecare.in';
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/admin/me`);
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.success, false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (prev === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = prev;
  }
});
