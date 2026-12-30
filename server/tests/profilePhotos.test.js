const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');

const { canChangePhoto, canSeePhoto, photoFromDataUrl } = require('../src/services/profilePhotos');
const { loadShared } = require('../src/config/env');

const person = (role, extra = {}) => ({ _id: `${role}-1`, role, ...extra });
const admin = (permissions, extra = {}) => person('Admin', { _id: 'admin-9', adminType: 'SubAdmin', permissions, ...extra });

test('a photo is changed by its owner, the office that manages the account, or the Super Admin', () => {
  const [student, teacher, staff] = ['Student', 'Teacher', 'Admin'].map((role) => person(role));
  assert.equal(canChangePhoto(student, student), true);
  assert.equal(canChangePhoto(student, teacher), false);
  assert.equal(canChangePhoto(teacher, student), false);
  assert.equal(canChangePhoto(admin(['admin.students.manage']), student), true);
  assert.equal(canChangePhoto(admin(['admin.students.manage']), teacher), false);
  assert.equal(canChangePhoto(admin(['admin.teachers.manage']), teacher), true);
  assert.equal(canChangePhoto(admin(['admin.users.edit']), staff), false);
  assert.equal(canChangePhoto(admin([], { adminType: 'SuperAdmin' }), staff), true);
  const coordinator = admin(['dept.students.manage'], { adminType: 'DepartmentCoordinator', departmentId: 'cs' });
  assert.equal(canChangePhoto(coordinator, { ...student, departmentId: 'cs' }), true);
  assert.equal(canChangePhoto(coordinator, { ...student, departmentId: 'math' }), false);
});

test('students do not see the photos of other students', () => {
  const me = person('Student');
  assert.equal(canSeePhoto(me, me), true);
  assert.equal(canSeePhoto(me, person('Student', { _id: 'other' })), false);
  assert.equal(canSeePhoto(me, person('Teacher')), true);
  assert.equal(canSeePhoto(person('Teacher'), me), true);
});

test('a form photo must really be a picture', () => {
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0]);
  assert.deepEqual(photoFromDataUrl(`data:image/png;base64,${png.toString('base64')}`), png);
  assert.equal(photoFromDataUrl('/uploads/profiles/x.png'), null);
  assert.equal(photoFromDataUrl(undefined), null);
  assert.throws(() => photoFromDataUrl(`data:image/png;base64,${Buffer.from('<script>').toString('base64')}`), /must be a PNG/);
  assert.throws(() => photoFromDataUrl('data:text/html;base64,PGI+'), /must be a PNG/);
});

test('fyp/.env only fills Cloudinary names that the server has not set', (t) => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'feham-env-')), '.env');
  t.after(() => fs.rmSync(path.dirname(file), { recursive: true, force: true }));
  fs.writeFileSync(file, 'CLOUDINARY_CLOUD_NAME=shared\nCLOUDINARY_API_KEY=123\nJWT_SECRET=not-from-here\n');
  const env = { CLOUDINARY_CLOUD_NAME: 'own', CLOUDINARY_API_KEY: '' };
  assert.equal(loadShared(file, env), 1);
  assert.deepEqual(env, { CLOUDINARY_CLOUD_NAME: 'own', CLOUDINARY_API_KEY: '123' });
  assert.equal(loadShared(path.join(path.dirname(file), 'missing'), env), 0);
});
