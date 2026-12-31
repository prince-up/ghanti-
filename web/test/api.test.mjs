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

test('student, driver, librarian modes and all new school/college facilities', async () => {
  const { token: owner } = await post('login', { login: 'owner@x.in', password: 'longenough' });
  const S1 = await school(owner, 'Modern Academy', '9111111101');
  const S2 = await school(owner, 'Other Academy', '9111111102');

  const { data: c10 } = await post('classes/add', { name: '10A' }, S1.head);
  const { data: c11 } = await post('classes/add', { name: '11A' }, S1.head);
  const { data: c2 } = await post('classes/add', { name: '10A' }, S2.head);

  const stAdd = await post('students/import', {
    class: c10.id,
    lines: '1,Aanya,Meera,9222222201\n2,Rohan,Suresh,9222222202',
  }, S1.head);
  await post('students/add', { class: c11.id, roll: 1, name: 'OldSenior', parent: 'Gaurav', phone: '9222222203' }, S1.head);
  await post('students/add', { class: c2.id, roll: 1, name: 'OtherKid', parent: 'OtherPa', phone: '9222222204' }, S2.head);

  const s1State = await state(S1.head);
  const aanya = s1State.students.find((s) => s.name === 'Aanya');
  const rohan = s1State.students.find((s) => s.name === 'Rohan');
  const otherKid = (await state(S2.head)).students[0];

  // Staff: teacher, driver, librarian
  const tLogin = (await post('staff/add', { name: 'Prof Rao', login: 'rao@s1.in', role: 'teacher' }, S1.head)).data.logins[0];
  const dLogin = (await post('staff/add', { name: 'Raju Driver', login: 'raju@s1.in', role: 'driver' }, S1.head)).data.logins[0];
  const lLogin = (await post('staff/add', { name: 'Kiran Lib', login: 'kiran@s1.in', role: 'librarian' }, S1.head)).data.logins[0];
  const rao = await join(tLogin), raju = await join(dLogin), kiran = await join(lLogin);
  const raoId = (await state(S1.head)).staff.find((s) => s.name === 'Prof Rao').id;
  const rajuId = (await state(S1.head)).staff.find((s) => s.name === 'Raju Driver').id;
  await post('classes/teacher', { id: c10.id, teacher: raoId }, S1.head);

  // Student login
  const aanyaLogin = (await post('students/login', { id: aanya.id, login: '9333333301' }, S1.head)).data.logins[0];
  const aanyaTok = await join(aanyaLogin);
  assert.equal((await state(aanyaTok)).student.name, 'Aanya');

  // Timetable & Subject attendance
  await post('timetable/save', { class: c10.id, day_of_week: 'Mon', period_no: 1, start_time: '09:00', end_time: '09:45', subject: 'Physics', teacher: raoId }, S1.head);
  await refused(post('timetable/save', { class: c10.id, day_of_week: 'Mon', period_no: 2, start_time: '10:00', end_time: '10:45', subject: 'Chem' }, aanyaTok), 403);
  await post('attendance/subject', { class: c10.id, subject: 'Physics', period: 1, absent: [aanya.id] }, rao);
  assert.equal((await state(aanyaTok)).subject_attendance[0].present, false);

  // Exams & Marks
  const { data: ex } = await post('exams/add', { class: c10.id, title: 'Mid Term', exam_date: '2026-12-20', max_marks: 100 }, rao);
  await refused(post('exams/marks', { exam: ex.id, subject: 'Physics', max_marks: 100, entries: [{ student: aanya.id, marks: 120 }] }, rao), 400);
  await post('exams/marks', { exam: ex.id, subject: 'Physics', max_marks: 100, entries: [{ student: aanya.id, marks: 92 }, { student: rohan.id, marks: 78 }] }, rao);
  assert.equal((await state(aanyaTok)).exam_marks[0].marks, 92);

  // Online Fee Payment (Student pays own fee, blocked from paying other student's fee)
  await post('fees/add', { class: c10.id, title: 'Tuition Q1', amount: 5000, due_on: '2027-01-15' }, S1.head);
  const aanyaFee = (await state(aanyaTok)).fees[0].id;
  const rohanFee = (await state(S1.head)).dues.find((d) => d.student_id === rohan.id).id;
  await refused(post('payments/online', { fee: rohanFee, amount: 5000, method: 'UPI' }, aanyaTok), 403);
  const payRes = await post('payments/online', { fee: aanyaFee, amount: 5000, method: 'UPI' }, aanyaTok);
  assert.equal(payRes.data.receipt, 1);
  assert.equal((await state(aanyaTok)).payments[0].receipt, 1);

  // Leaves & Certificates
  await post('leaves/apply', { from_day: '2027-01-05', to_day: '2027-01-06', reason: 'Family event' }, aanyaTok);
  const leaveId = (await state(rao)).leaves[0].id;
  await post('leaves/decide', { id: leaveId, status: 'Approved' }, rao);
  assert.equal((await state(aanyaTok)).leaves[0].status, 'Approved');

  await post('certificates/request', { kind: 'Bonafide', reason: 'Scholarship' }, aanyaTok);
  const certId = (await state(S1.head)).certificates[0].id;
  await refused(post('certificates/decide', { id: certId, status: 'Issued' }, rao), 403);
  await post('certificates/decide', { id: certId, status: 'Issued' }, S1.head);
  assert.equal((await state(aanyaTok)).certificates[0].cert_no, 1);

  // Transport (Bus Driver)
  const { data: route } = await post('routes/add', { name: 'North Route', bus_no: 'UP78-01', driver: rajuId, stops: 'Station, Market' }, S1.head);
  await post('students/route', { id: aanya.id, route: route.id, stop: 'Station' }, S1.head);
  await post('routes/status', { id: route.id, status: 'On route', note: 'Crossed Station' }, raju);
  assert.equal((await state(aanyaTok)).student.route_status, 'On route');

  // Library (Librarian)
  await post('books/add', { title: 'HC Verma Vol 1', author: 'HC Verma', copies: 1 }, kiran);
  const bookId = (await state(kiran)).books[0].id;
  await post('books/issue', { book: bookId, student: aanya.id, due_on: '2027-01-20' }, kiran);
  await refused(post('books/issue', { book: bookId, student: rohan.id, due_on: '2027-01-20' }, kiran), 409);
  assert.equal((await state(aanyaTok)).book_issues.length, 1);
  const issueId = (await state(kiran)).issues[0].id;
  await post('books/return', { id: issueId }, kiran);
  assert.ok((await state(kiran)).issues[0].returned_on);

  // Notifications
  assert.ok((await state(aanyaTok)).notifications.some((n) => !n.read));
  await post('notifications/read', {}, aanyaTok);
  assert.equal((await state(aanyaTok)).notifications.filter((n) => !n.read).length, 0);

  // Class promotion with roll collision -> renumber
  await refused(post('students/promote', { from_class: c10.id, to_class: c11.id, renumber: false }, S1.head), 409);
  const prom = await post('students/promote', { from_class: c10.id, to_class: c11.id, renumber: true }, S1.head);
  assert.equal(prom.data.promoted, 2);
  assert.equal((await state(aanyaTok)).student.class, '11A');

  // RLS isolation across schools on new tables
  const s2Counts = await asSchool(S2.id, async (db) => ({
    routes: (await db.rows('SELECT * FROM routes')).length,
    exams: (await db.rows('SELECT * FROM exams')).length,
    leaves: (await db.rows('SELECT * FROM leaves')).length,
    certs: (await db.rows('SELECT * FROM certificates')).length,
    books: (await db.rows('SELECT * FROM books')).length,
    tt: (await db.rows('SELECT * FROM timetable')).length,
    notif: (await db.rows('SELECT * FROM notifications')).length,
  }));
  assert.deepEqual(s2Counts, { routes: 0, exams: 0, leaves: 0, certs: 0, books: 0, tt: 0, notif: 0 });
  await refused(post('books/issue', { book: bookId, student: otherKid.id, due_on: '2027-01-20' }, kiran), 404);
});

test('branding, student profile, attachments, subject teachers, concessions, payroll, enquiries, OTP', async () => {
  const { token: owner } = await post('login', { login: 'owner@x.in', password: 'longenough' });
  const S1 = await school(owner, 'Sunrise School', '9444444401');
  const S2 = await school(owner, 'Moonlight School', '9444444402');

  const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  await refused(post('school/profile', { address: 'Main Rd', phone: '9888888888', logo_url: 'javascript:alert(1)' }, S1.head), 400);
  await post('school/profile', { address: 'Civil Lines', phone: '9888888888', logo_url: tinyPng, signature_url: tinyPng }, S1.head);
  assert.equal((await state(S1.head)).school_info.address, 'Civil Lines');

  const { data: c9 } = await post('classes/add', { name: '9A' }, S1.head);
  await post('students/add', { class: c9.id, roll: 1, name: 'Vihaan', parent: 'Neha', phone: '9444444411' }, S1.head);
  const vihaan = (await state(S1.head)).students[0];
  await post('students/profile', { id: vihaan.id, admission_no: 'ADM-2026-01', dob: '2012-05-14', blood_group: 'B+', address: 'Kanpur', photo_url: tinyPng }, S1.head);
  assert.equal((await state(S1.head)).students[0].admission_no, 'ADM-2026-01');

  // Subject teacher (not class teacher of c9) gets access via timetable
  const subLogin = (await post('staff/add', { name: 'Mr. Verma', login: 'verma@s1.in', role: 'teacher' }, S1.head)).data.logins[0];
  const verma = await join(subLogin);
  const vermaId = (await state(S1.head)).staff.find((s) => s.name === 'Mr. Verma').id;
  await refused(post('attendance/subject', { class: c9.id, subject: 'Math', period: 1, absent: [] }, verma), 403);
  await post('timetable/save', { class: c9.id, day_of_week: 'Tue', period_no: 2, start_time: '10:00', end_time: '10:45', subject: 'Math', teacher: vermaId }, S1.head);
  await post('attendance/subject', { class: c9.id, subject: 'Math', period: 2, absent: [vihaan.id] }, verma);
  const { data: ex9 } = await post('exams/add', { class: c9.id, title: 'Unit Test 1', exam_date: '2026-12-28', max_marks: 50 }, verma);
  await post('exams/marks', { exam: ex9.id, subject: 'Math', max_marks: 50, entries: [{ student: vihaan.id, marks: 46 }] }, verma);
  // Subject teacher can post homework with attachment, still cannot decide leaves or daily roll
  await post('notices', { class: c9.id, kind: 'Homework', body: 'Solve Ex 4.2', attachment_name: 'sheet.png', attachment_data: tinyPng }, verma);
  await refused(post('attendance', { class: c9.id, absent: [] }, verma), 403);

  // Fee discount, fine, reminder, and daily collection
  await post('fees/add', { class: c9.id, title: 'Annual Fee', amount: 10000, discount: 1000, fine: 500, due_on: '2027-02-01' }, S1.head);
  const feeRow = (await state(S1.head)).dues[0];
  assert.equal(feeRow.net_amount, 9500);
  await post('fees/adjust', { fee: feeRow.id, discount: 1500, fine: 0 }, S1.head);
  assert.equal((await state(S1.head)).dues[0].net_amount, 8500);
  const rem = await post('fees/remind', {}, S1.head);
  assert.equal(rem.data.reminded, 1);
  await post('payments/add', { fee: feeRow.id, amount: 4000, method: 'UPI' }, S1.head);
  assert.equal((await state(S1.head)).collection_today[0].total, 4000);

  // Staff attendance & Salary slips
  await post('staff/attendance', { user: vermaId, status: 'Present' }, S1.head);
  await refused(post('salary/add', { user: vermaId, month: '2026-12', basic: 30000 }, verma), 403);
  await post('salary/add', { user: vermaId, month: '2026-12', basic: 30000, bonus: 2000, deduction: 500, method: 'Bank transfer' }, S1.head);
  const vermaState = await state(verma);
  assert.equal(vermaState.my_staff_attendance[0].status, 'Present');
  assert.equal(vermaState.my_salary_slips[0].net, 31500);

  // Enquiries
  await post('enquiries/add', { student_name: 'Riya', applying_class: 'Class 5', parent_name: 'Anil', phone: '9444444499', notes: 'Walk-in' }, S1.head);
  const enqId = (await state(S1.head)).enquiries[0].id;
  await post('enquiries/status', { id: enqId, status: 'Visited' }, S1.head);
  assert.equal((await state(S1.head)).enquiries[0].status, 'Visited');

  // RLS isolation on v2 tables
  const s2v2 = await asSchool(S2.id, async (db) => ({
    sa: (await db.rows('SELECT * FROM staff_attendance')).length,
    sal: (await db.rows('SELECT * FROM salary_slips')).length,
    enq: (await db.rows('SELECT * FROM enquiries')).length,
  }));
  assert.deepEqual(s2v2, { sa: 0, sal: 0, enq: 0 });

  // Forgot password via OTP
  let sentCode = null;
  const origFetch = globalThis.fetch;
  process.env.OTP_WEBHOOK_URL = 'https://otp.local/send';
  globalThis.fetch = async (_u, opts) => {
    sentCode = JSON.parse(opts.body).code;
    return new Response('{}', { status: 200 });
  };
  try {
    const req = await post('otp/request', { login: 'verma@s1.in' });
    assert.equal(req.data.delivered, true);
    assert.ok(/^\d{6}$/.test(sentCode));
    await refused(post('otp/verify', { login: 'verma@s1.in', code: '000000', password: 'newpassword123' }), 401);
    const ver = await post('otp/verify', { login: 'verma@s1.in', code: sentCode, password: 'newpassword123' });
    assert.equal((await state(ver.token)).me.name, 'Mr. Verma');
  } finally {
    globalThis.fetch = origFetch;
    delete process.env.OTP_WEBHOOK_URL;
  }
});

test('guessing passwords gets blocked, even all at once', async () => {
  const tries = await Promise.allSettled(Array.from({ length: 14 }, () => post('login', { login: 'owner@x.in', password: 'wrong' })));
  assert.equal(tries.filter((t) => t.reason?.status === 401).length, 8);
  await refused(post('login', { login: 'owner@x.in', password: 'longenough' }), 429);
});
