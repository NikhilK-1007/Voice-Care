const test = require('node:test');
const assert = require('node:assert/strict');
const { getAdminEmails, isAdminEmail, getAdminUserIds, isAdminUserId } = require('../middleware/requireAdmin');
const app = require('../server');

test('Admin allowlist matches Supabase user IDs and emails safely', () => {
  const prevEmails = process.env.ADMIN_EMAILS;
  const prevIds = process.env.ADMIN_USER_IDS;
  process.env.ADMIN_EMAILS = ' Admin@VoiceCare.in , sec-ops@clinic.org ';
  process.env.ADMIN_USER_IDS = ' 063d81ff-a2d3-45a6-a0ef-708a01168ebe ';
  try {
    assert.deepEqual(getAdminEmails(), ['admin@voicecare.in', 'sec-ops@clinic.org']);
    assert.equal(isAdminEmail('admin@voicecare.in'), true);
    assert.equal(isAdminEmail('ADMIN@VOICECARE.IN'), true);
    assert.equal(isAdminEmail('doctor@clinic.org'), false);
    assert.deepEqual(getAdminUserIds(), ['063d81ff-a2d3-45a6-a0ef-708a01168ebe']);
    assert.equal(isAdminUserId('063d81ff-a2d3-45a6-a0ef-708a01168ebe'), true);
    assert.equal(isAdminUserId('00000000-0000-0000-0000-000000000000'), false);
  } finally {
    if (prevEmails === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = prevEmails;
    if (prevIds === undefined) delete process.env.ADMIN_USER_IDS;
    else process.env.ADMIN_USER_IDS = prevIds;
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
