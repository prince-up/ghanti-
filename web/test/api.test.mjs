// Runs against a throwaway built-in database, or against TEST_DATABASE_URL (an empty Postgres).
import assert from 'node:assert/strict';
import { after, test } from 'node:test';

if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
else {
  delete process.env.DATABASE_URL;
  process.env.GHANTI_DATA = 'memory://';
}
delete process.env.SETUP_KEY;
const { handle } = await import('../lib/api.js');
const { asSchool, asSystem, closeDb } = await import('../lib/db.js');
after(closeDb);

const post = (path, body, token, more = {}) => handle({ method: 'POST', path, body, token, local: true, ...more });
const state = async (token) => (await handle({ method: 'GET', path: 'state', token, local: true })).data;
const refused = (p, status) => assert.rejects(p, (e) => (assert.equal(e.status, status, e.stack), true));
async function join({ login, password }) {
  const { token } = await post('login', { login, password });
  assert.equal((await state(token)).classes, undefined, 'nothing is shown before the first password change');
  await refused(post('classes/add', { name: 'x' }, token), 403);
  await post('password', { old: password, password: password + 'NEW' }, token);
  return token;
}
const school = async (owner, name, login) => {
  const { data } = await post('schools/add', { name, city: 'Kanpur', plan: 'Basic', principal: 'P ' + name, login }, owner);
  return { id: data.id, login: data.logins[0], head: await join(data.logins[0]) };
};

test('a whole school day, and nothing leaks between schools', async () => {
  assert.equal((await state()).setup, true);
  await refused(post('setup', { name: 'O', login: 'o@x.in', password: 'longenough' }, null, { local: false }), 403);
  const { token: owner } = await post('setup', { name: 'Owner', login: 'owner@x.in', password: 'longenough' });
  await refused(post('setup', { name: 'B', login: 'b@x.in', password: 'longenough' }), 409);
  const A = await school(owner, 'A', '9000000001'), B = await school(owner, 'B', '+91 90000 00002');

  const { data: c5 } = await post('classes/add', { name: '5B' }, A.head);
  const { data: cb } = await post('classes/add', { name: '5B' }, B.head);
  await refused(post('classes/add', { name: '5B' }, A.head), 409);

  const add = await post('students/import', { class: c5.id, lines: '1,Aarav,Ravi,9000000011\n2\tDiya\tRavi\t9000000011\n3,Kabir,Imran,9000000012' }, A.head);
  assert.equal(add.data.logins.length, 2, 'brother and sister share a parent login');
  await refused(post('students/import', { class: c5.id, lines: '4,Ok,Pa,9000000013\n1,Clash,Pa,9000000014' }, A.head), 409);
  assert.equal((await state(A.head)).students.length, 3, 'a bad line adds nothing');
  await post('students/add', { class: cb.id, roll: 1, name: 'Zoya', parent: 'Ali', phone: '9000000021' }, B.head);
  await refused(post('students/add', { class: cb.id, roll: 2, name: 'X', parent: 'Y', phone: '9000000011' }, B.head), 409);

  // School B cannot touch or see school A
  const a = await state(A.head), b = await state(B.head);
  assert.deepEqual(b.students.map((s) => s.name), ['Zoya']);
  await refused(post('students/add', { class: c5.id, roll: 9, name: 'X', parent: 'Y', phone: '9000000099' }, B.head), 404);
  await post('students/remove', { id: a.students[0].id }, B.head);
  await refused(post('users/reset', { id: a.students[0].parent_id }, B.head), 404);
  assert.equal((await state(A.head)).students.length, 3);
  const raw = await asSchool(B.id, async (db) => ({
    students: (await db.rows('SELECT * FROM students')).length, schools: (await db.rows('SELECT * FROM schools')).length,
    users: (await db.rows('SELECT DISTINCT school_id FROM users')).map((u) => u.school_id),
  }));
  assert.deepEqual(raw, { students: 1, schools: 1, users: [B.id] }, 'the database hides other schools even from a bare query');
  await assert.rejects(asSchool(B.id, (db) => db.rows(`INSERT INTO classes (school_id, name) VALUES ($1, 'evil')`, A.id)), /row-level security/);
  await assert.rejects(asSchool(B.id, (db) => db.rows(`INSERT INTO students (school_id, class_id, name, roll) VALUES ($1, $2, 'evil', 77)`, B.id, c5.id)), /foreign key/);
  await assert.rejects(asSchool(B.id, (db) => db.rows('SELECT * FROM sessions')), /permission denied/);

  // Teacher
  const t1 = (await post('staff/add', { name: 'Tara', login: 'tara@a.in', role: 'teacher' }, A.head)).data.logins[0];
  const t2 = (await post('staff/add', { name: 'Uma', login: 'uma@a.in', role: 'teacher' }, A.head)).data.logins[0];
  const tara = await join(t1), uma = await join(t2);
  await post('classes/teacher', { class: 1, id: c5.id, teacher: (await state(A.head)).staff.find((s) => s.name === 'Tara').id }, A.head);
  const kabir = a.students.find((s) => s.name === 'Kabir').id;
  await refused(post('attendance', { class: c5.id, absent: [kabir] }, uma), 403);
  await refused(post('attendance', { class: c5.id, absent: [b.students[0].id] }, tara), 400);
  await post('attendance', { class: c5.id, absent: [] }, tara);
  await post('attendance', { class: c5.id, absent: [kabir] }, tara);
  assert.equal((await state(A.head)).classes[0].absent, 1);
  await post('notices', { class: c5.id, kind: 'Homework', body: 'Page 4' }, tara);
  assert.equal((await state(tara)).dues, undefined, 'teachers do not see fees');
  await refused(post('fees/add', { title: 'x', amount: 1, due_on: '2027-01-10' }, tara), 403);

  // Fees
  await post('fees/add', { title: 'Term 1', amount: '4500', due_on: '2027-01-10' }, A.head);
  await refused(post('fees/add', { title: 'Term 1', amount: 4500, due_on: '2027-01-10' }, A.head), 409);
  await refused(post('fees/add', { title: 'T', amount: 4500, due_on: '2027-02-30' }, A.head), 400);
  const fee = (await state(A.head)).dues.find((d) => d.name === 'Kabir').id;
  await refused(post('payments/add', { fee, amount: 100, method: 'Cash' }, B.head), 404);
  const paid = await Promise.allSettled([1, 2].map(() => post('payments/add', { fee, amount: 3000, method: 'UPI' }, A.head)));
  assert.deepEqual(paid.map((p) => p.status).sort(), ['fulfilled', 'rejected'], 'the same money cannot be taken twice');
  assert.equal((await state(A.head)).payments[0].receipt, 1);

  // Parent
  const imran = await join(add.data.logins.find((l) => l.name === 'Imran'));
  const p = await state(imran);
  assert.deepEqual(p.children.map((c) => [c.name, c.present]), [['Kabir', false]]);
  assert.deepEqual([p.fees.length, p.fees[0].paid, p.payments.length, p.notices.length], [1, 3000, 1, 1]);
  await refused(post('attendance', { class: c5.id, absent: [] }, imran), 403);
  await post('payments/cancel', { id: (await state(A.head)).payments[0].id }, A.head);
  assert.equal((await state(imran)).fees[0].paid, 0);

  // Owner
  const seen = await state(owner);
  assert.deepEqual(seen.schools.map((s) => [s.name, s.students, s.bill]), [['A', 3, 30], ['B', 1, 10]]);
  assert.equal(JSON.stringify(seen).includes('Kabir'), false);
  await refused(post('schools/records', { id: A.id }, owner), 403);
  await refused(post('access', { value: true }, A.head), 409);
  await post('schools/ask', { id: A.id, value: true }, owner);
  await post('access', { value: true }, A.head);
  assert.equal((await post('schools/records', { id: A.id }, owner)).data.students.length, 3);
  assert.ok((await state(A.head)).last_look);
  await post('access', { value: false }, A.head);
  await refused(post('schools/records', { id: A.id }, owner), 403);
  await refused(post('schools/on', { id: A.id, value: false }, B.head), 403);

  // Paused school, reset and signed-out logins
  await post('schools/on', { id: A.id, value: false }, owner);
  assert.equal((await state(tara)).me.paused, true);
  await refused(post('attendance', { class: c5.id, absent: [] }, tara), 403);
  await refused(post('login', { login: t1.login, password: t1.password + 'NEW' }), 403);
  await post('schools/on', { id: A.id, value: true }, owner);
  await post('staff/on', { id: (await state(A.head)).staff.find((s) => s.name === 'Tara').id, value: false }, A.head);
  assert.equal((await state(tara)).me, null);
  const again = (await post('schools/reset', { id: B.id }, owner)).data.logins[0];
  assert.equal((await state(B.head)).me, null, 'a reset signs the old session out');
  await join(again);
  await post('logout', {}, owner);
  assert.equal((await state(owner)).me, null);
  assert.equal((await asSystem((db) => db.one('SELECT count(*)::int AS n FROM users WHERE password_hash LIKE $1', '%' + t1.password + '%'))).n, 0);
});

test('guessing passwords gets blocked, even all at once', async () => {
  const tries = await Promise.allSettled(Array.from({ length: 14 }, () => post('login', { login: 'owner@x.in', password: 'wrong' })));
  assert.equal(tries.filter((t) => t.reason?.status === 401).length, 8);
  await refused(post('login', { login: 'owner@x.in', password: 'longenough' }), 429);
});
