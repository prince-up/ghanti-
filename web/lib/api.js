import crypto from 'node:crypto';
import { asSchool, asSystem } from './db.js';
import { checkPassword, firstPassword, hashPassword, newToken, sameText, sha } from './auth.js';

export class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const stop = (status, message) => {
  throw new Problem(status, message);
};

/* ---------- checking what people typed ---------- */
const text = (v, what, max = 80) => {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  if (!s) stop(400, `Fill in ${what}.`);
  if (s.length > max) stop(400, `Keep ${what} under ${max} characters.`);
  return s;
};
const whole = (v, what, min = 1, max = 2147483647) => {
  const n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v);
  if (!Number.isInteger(n) || n < min || n > max) stop(400, `Check ${what}.`);
  return n;
};
const pick = (v, list, what) => (list.includes(v) ? v : stop(400, `Choose ${what}.`));
const flag = (v) => v === true || v === 'true';
const loginName = (v) => {
  const s = String(v ?? '').trim().toLowerCase();
  if (/^[^\s@]{1,64}@[^\s@]+\.[^\s@]+$/.test(s) && s.length < 120) return s;
  const digits = s.replace(/[\s()+-]/g, '').replace(/^(?:91|0)(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(digits) ? digits : stop(400, 'Use a 10-digit mobile number or an email.');
};
const goodPassword = (v) => {
  if (typeof v !== 'string' || v.length < 8) stop(400, 'Use at least 8 characters in the password.');
  return v.length > 200 ? stop(400, 'That password is too long.') : v;
};
const date = (v, what) => {
  const ok = /^\d{4}-\d\d-\d\d$/.test(v) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
  return ok ? v : stop(400, `Check ${what}.`);
};
const optDate = (v, what) => (!v || String(v).trim() === '' ? null : date(String(v).trim(), what));
const optText = (v, max = 120) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const dataUrl = (v, maxLen = 800_000, allowPdf = false) => {
  if (!v || typeof v !== 'string') return '';
  const s = v.trim();
  if (!s) return '';
  if (s.length > maxLen) stop(400, 'Uploaded file is too large.');
  const okImg = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(s);
  const okPdf = allowPdf && /^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/.test(s);
  if (!okImg && !okPdf) stop(400, allowPdf ? 'Upload a PNG, JPG, WebP, or PDF file.' : 'Upload a PNG, JPG, or WebP image.');
  return s;
};
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const month = () => today().slice(0, 7);

/* ---------- shared steps ---------- */
export const PLANS = { Basic: 10, Standard: 15, Full: 20 }; // rupees per student per month
const SESSION_DAYS = 30;
const MANAGERS = ['principal', 'accountant'];
const STAFF_ROLES = ['teacher', 'accountant', 'driver', 'librarian'];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ROUTE_STATES = ['Parked', 'On route', 'Reached school', 'Completed'];

async function notifyUsers(db, school, userIds, title, body, kind = 'Info') {
  const unique = [...new Set(userIds.filter(Boolean))];
  if (!unique.length) return;
  await db.rows(
    `INSERT INTO notifications (school_id, user_id, title, body, kind)
     SELECT $1, x, $2, $3, $4 FROM unnest($5::int[]) x`,
    school, title, body, kind, unique);
}

async function studentTargets(db, studentIds) {
  if (!studentIds.length) return [];
  const rows = await db.rows(`SELECT parent_id, student_user_id FROM students WHERE id = ANY($1::int[]) AND active`, studentIds);
  return rows.flatMap((r) => [r.parent_id, r.student_user_id]).filter(Boolean);
}

const myNotifications = (db, userId) =>
  db.rows(
    `SELECT id, title, body, kind, read, to_char(created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') AS at
     FROM notifications WHERE user_id = $1 ORDER BY id DESC LIMIT 30`, userId);

async function startSession(db, userId) {
  const token = newToken();
  await db.rows(`DELETE FROM sessions WHERE expires_at < now()`);
  await db.rows(
    `INSERT INTO sessions VALUES ($1, $2, now() + make_interval(days => $3::int))`, sha(token), userId, SESSION_DAYS);
  return token;
}

export const whoIs = (token) =>
  !token
    ? null
    : asSystem((db) =>
        db.one(
          `SELECT u.id, u.school_id, u.role, u.name, u.must_change, s.active AS school_on, s.name AS school
           FROM sessions x JOIN users u ON u.id = x.user_id LEFT JOIN schools s ON s.id = u.school_id
           WHERE x.token_hash = $1 AND x.expires_at > now() AND u.active`, sha(token)));

// Makes a login and returns the first password, which is shown once and never stored.
async function makeLogin(db, school, role, name, login) {
  const password = firstPassword();
  const hash = await hashPassword(password);
  // A plain INSERT: the unique rule on login covers every school, even though this step sees only one.
  const row = await db.one(
    `INSERT INTO users (school_id, role, name, login, password_hash) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (login) DO NOTHING RETURNING id`, school, role, name, login, hash);
  if (!row) stop(409, `${login} already has a login. Use another number or email.`);
  return { id: row.id, name, login, password };
}
const shown = ({ name, login, password }) => ({ name, login, password });

async function addStudent(db, school, classId, v, logins) {
  const name = text(v.name, 'the student’s name');
  const roll = whole(v.roll, `the roll number of ${name}`, 1, 9999);
  const parentName = text(v.parent, `the parent’s name for ${name}`);
  const login = loginName(v.phone);
  // Brothers and sisters share one parent login.
  let parent = await db.one(`SELECT id, role FROM users WHERE login = $1`, login);
  if (parent && parent.role !== 'parent') stop(409, `${login} belongs to a staff login. Use another number for the parent.`);
  if (!parent) {
    parent = await makeLogin(db, school, 'parent', parentName, login);
    logins.push(shown(parent));
  }
  const taken = await db.one(`SELECT name FROM students WHERE class_id = $1 AND roll = $2 AND active`, classId, roll);
  if (taken) stop(409, `Roll number ${roll} is already ${taken.name}.`);
  await db.rows(
    `INSERT INTO students (school_id, class_id, parent_id, name, roll) VALUES ($1, $2, $3, $4, $5)`,
    school, classId, parent.id, name, roll);
}

const classIn = async (db, id) =>
  (await db.one(`SELECT id, name, teacher_id FROM classes WHERE id = $1`, whole(id, 'the class'))) ?? stop(404, 'That class was not found.');
const teachersClass = async (db, me, id, allowSubjectTeacher = false) => {
  const c = await classIn(db, id);
  if (me.role === 'teacher' && c.teacher_id !== me.id) {
    if (allowSubjectTeacher) {
      const teaches = await db.one(`SELECT 1 FROM timetable WHERE class_id = $1 AND teacher_id = $2 LIMIT 1`, c.id, me.id);
      if (teaches) return c;
    }
    stop(403, 'This is not your class.');
  }
  return c;
};

/* ---------- what each person sees ---------- */
const PAID = `coalesce((SELECT sum(p.amount) FROM payments p WHERE p.fee_id = f.id AND NOT p.cancelled), 0)::int`;
const NET_FEE = `GREATEST(0, f.amount - f.discount + f.fine)`;
const schoolInfo = (db) => db.one(`SELECT name, city, address, phone, logo_url, signature_url FROM schools`);
const noticesFor = (db, where, ...v) =>
  db.rows(
    `SELECT n.id, n.kind, n.body, n.attachment_name, n.attachment_data, c.name AS class, u.name AS by, to_char(n.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day
     FROM notices n JOIN users u ON u.id = n.by_id LEFT JOIN classes c ON c.id = n.class_id
     WHERE ${where} ORDER BY n.id DESC LIMIT 40`, ...v);

const VIEWS = {
  owner: () =>
    asSystem(async (db) => ({
      plans: PLANS,
      schools: (
        await db.rows(
          `SELECT s.id, s.name, s.city, s.plan, s.active AS on, s.access, s.paid_month,
            (SELECT count(*)::int FROM students t WHERE t.school_id = s.id AND t.active) AS students,
            (SELECT u.name || ', ' || u.login FROM users u WHERE u.school_id = s.id AND u.role = 'principal' ORDER BY u.id LIMIT 1) AS principal
           FROM schools s ORDER BY s.id`)
      ).map(({ paid_month, ...s }) => ({ ...s, bill: s.students * PLANS[s.plan], paid: paid_month === month() })),
    })),

  principal: (me) =>
    asSchool(me.school_id, async (db) => ({
      ...(await office(db)),
      school_info: await schoolInfo(db),
      ...(await db.one(
        `SELECT access, (SELECT to_char(max(at) AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') FROM access_log) AS last_look FROM schools`)),
      staff: await db.rows(
        `SELECT id, name, login, role, active FROM users WHERE role = ANY($1::text[]) ORDER BY active DESC, name`, STAFF_ROLES),
      staff_attendance: await db.rows(
        `SELECT sa.user_id, sa.day::text, sa.status FROM staff_attendance sa WHERE sa.day = $1::date`, today()),
      salary_slips: await db.rows(
        `SELECT p.id, p.user_id, u.name AS staff_name, u.role, p.month, p.basic, p.bonus, p.deduction, p.net, p.paid_on::text, p.method
         FROM salary_slips p JOIN users u ON u.id = p.user_id ORDER BY p.month DESC, p.id DESC LIMIT 60`),
      enquiries: await db.rows(
        `SELECT id, student_name, applying_class, parent_name, phone, notes, status,
          to_char(created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day
         FROM enquiries ORDER BY CASE WHEN status IN ('New','Contacted','Visited') THEN 0 ELSE 1 END, id DESC LIMIT 60`),
      attendance_log: await db.rows(
        `SELECT a.student_id, a.class_id, a.day::text, a.present FROM attendance a WHERE a.day >= $1::date ORDER BY a.day DESC`, month() + '-01'),
      notices: await noticesFor(db, 'true'),
      routes: await db.rows(
        `SELECT r.id, r.name, r.bus_no, r.driver_id, u.name AS driver, r.stops, r.status, r.note,
          to_char(r.updated_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') AS updated_at,
          (SELECT count(*)::int FROM students s WHERE s.route_id = r.id AND s.active) AS riders
         FROM routes r LEFT JOIN users u ON u.id = r.driver_id ORDER BY r.name`),
      timetable: await db.rows(
        `SELECT t.id, t.class_id, c.name AS class, t.day_of_week, t.period_no, t.start_time, t.end_time, t.subject, t.teacher_id, u.name AS teacher
         FROM timetable t JOIN classes c ON c.id = t.class_id LEFT JOIN users u ON u.id = t.teacher_id
         ORDER BY t.class_id, array_position(ARRAY['Mon','Tue','Wed','Thu','Fri','Sat'], t.day_of_week), t.period_no`),
      exams: await db.rows(
        `SELECT e.id, e.class_id, c.name AS class, e.title, e.exam_date::text, e.max_marks
         FROM exams e JOIN classes c ON c.id = e.class_id ORDER BY e.exam_date DESC, e.id DESC`),
      exam_marks: await db.rows(
        `SELECT m.id, m.exam_id, m.student_id, s.name AS student, s.roll, m.subject, m.marks, m.max_marks
         FROM exam_marks m JOIN students s ON s.id = m.student_id ORDER BY m.exam_id DESC, s.roll, m.subject`),
      leaves: await db.rows(
        `SELECT l.id, l.student_id, s.name AS student, c.name AS class, l.from_day::text, l.to_day::text, l.reason, l.status,
          u.name AS by, to_char(l.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day
         FROM leaves l JOIN students s ON s.id = l.student_id JOIN classes c ON c.id = s.class_id JOIN users u ON u.id = l.by_user_id
         ORDER BY CASE WHEN l.status = 'Pending' THEN 0 ELSE 1 END, l.id DESC LIMIT 60`),
      certificates: await db.rows(
        `SELECT k.id, k.student_id, s.name AS student, s.roll, c.name AS class, k.kind, k.reason, k.status, k.cert_no,
          u.name AS by, to_char(k.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day
         FROM certificates k JOIN students s ON s.id = k.student_id JOIN classes c ON c.id = s.class_id JOIN users u ON u.id = k.by_user_id
         ORDER BY CASE WHEN k.status = 'Pending' THEN 0 ELSE 1 END, k.id DESC LIMIT 60`),
      books: await db.rows(
        `SELECT b.id, b.title, b.author, b.isbn, b.copies,
          (SELECT count(*)::int FROM book_issues i WHERE i.book_id = b.id AND i.returned_on IS NULL) AS out_count
         FROM books b ORDER BY b.title`),
      book_issues: await db.rows(
        `SELECT i.id, i.book_id, b.title, b.author, i.student_id, s.name AS student, c.name AS class,
          i.issued_on::text, i.due_on::text, i.returned_on::text
         FROM book_issues i JOIN books b ON b.id = i.book_id JOIN students s ON s.id = i.student_id JOIN classes c ON c.id = s.class_id
         ORDER BY i.returned_on IS NOT NULL, i.id DESC LIMIT 60`),
      notifications: await myNotifications(db, me.id),
    })),

  accountant: (me) =>
    asSchool(me.school_id, async (db) => ({
      ...(await office(db)),
      school_info: await schoolInfo(db),
      salary_slips: await db.rows(
        `SELECT p.id, p.user_id, u.name AS staff_name, u.role, p.month, p.basic, p.bonus, p.deduction, p.net, p.paid_on::text, p.method
         FROM salary_slips p JOIN users u ON u.id = p.user_id ORDER BY p.month DESC, p.id DESC LIMIT 60`),
      my_staff_attendance: await db.rows(`SELECT day::text, status FROM staff_attendance WHERE user_id = $1 AND day >= $2::date ORDER BY day DESC`, me.id, month() + '-01'),
      notifications: await myNotifications(db, me.id),
    })),

  teacher: (me) =>
    asSchool(me.school_id, async (db) => {
      const classes = await db.rows(
        `SELECT id, name, (teacher_id = $1) AS is_class_teacher FROM classes
         WHERE teacher_id = $1 OR id IN (SELECT class_id FROM timetable WHERE teacher_id = $1)
         ORDER BY name`, me.id);
      const ids = classes.map((c) => c.id);
      return {
        school_info: await schoolInfo(db),
        classes,
        students: await db.rows(
          `SELECT s.id, s.name, s.roll, s.class_id, a.present FROM students s
           LEFT JOIN attendance a ON a.student_id = s.id AND a.day = $2::date
           WHERE s.active AND s.class_id = ANY($1::int[]) ORDER BY s.roll`, ids, today()),
        attendance_log: await db.rows(
          `SELECT a.student_id, a.class_id, a.day::text, a.present FROM attendance a
           WHERE a.class_id = ANY($1::int[]) AND a.day >= $2::date ORDER BY a.day DESC`, ids, month() + '-01'),
        subject_attendance: await db.rows(
          `SELECT sa.student_id, sa.class_id, sa.subject, sa.period_no, sa.present
           FROM subject_attendance sa WHERE sa.class_id = ANY($1::int[]) AND sa.day = $2::date`, ids, today()),
        notices: await noticesFor(db, 'n.class_id IS NULL OR n.class_id = ANY($1::int[])', ids),
        timetable: await db.rows(
          `SELECT t.id, t.class_id, c.name AS class, t.day_of_week, t.period_no, t.start_time, t.end_time, t.subject, t.teacher_id
           FROM timetable t JOIN classes c ON c.id = t.class_id
           WHERE t.class_id = ANY($1::int[]) OR t.teacher_id = $2
           ORDER BY array_position(ARRAY['Mon','Tue','Wed','Thu','Fri','Sat'], t.day_of_week), t.period_no`, ids, me.id),
        exams: await db.rows(
          `SELECT e.id, e.class_id, c.name AS class, e.title, e.exam_date::text, e.max_marks
           FROM exams e JOIN classes c ON c.id = e.class_id WHERE e.class_id = ANY($1::int[]) ORDER BY e.exam_date DESC, e.id DESC`, ids),
        exam_marks: await db.rows(
          `SELECT m.id, m.exam_id, m.student_id, s.name AS student, s.roll, m.subject, m.marks, m.max_marks
           FROM exam_marks m JOIN exams e ON e.id = m.exam_id JOIN students s ON s.id = m.student_id
           WHERE e.class_id = ANY($1::int[]) ORDER BY m.exam_id DESC, s.roll, m.subject`, ids),
        leaves: await db.rows(
          `SELECT l.id, l.student_id, s.name AS student, s.roll, c.name AS class, l.from_day::text, l.to_day::text, l.reason, l.status,
            u.name AS by, to_char(l.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day
           FROM leaves l JOIN students s ON s.id = l.student_id JOIN classes c ON c.id = s.class_id JOIN users u ON u.id = l.by_user_id
           WHERE s.class_id = ANY($1::int[]) ORDER BY CASE WHEN l.status = 'Pending' THEN 0 ELSE 1 END, l.id DESC LIMIT 40`, ids),
        my_staff_attendance: await db.rows(`SELECT day::text, status FROM staff_attendance WHERE user_id = $1 AND day >= $2::date ORDER BY day DESC`, me.id, month() + '-01'),
        my_salary_slips: await db.rows(`SELECT id, month, basic, bonus, deduction, net, paid_on::text, method FROM salary_slips WHERE user_id = $1 ORDER BY month DESC LIMIT 12`, me.id),
        notifications: await myNotifications(db, me.id),
      };
    }),

  parent: (me) =>
    asSchool(me.school_id, async (db) => {
      const children = await db.rows(
        `SELECT s.id, s.name, s.roll, s.class_id, c.name AS class, s.route_id, s.stop_name,
          s.photo_url, s.admission_no, s.dob::text, s.blood_group, s.address,
          r.name AS route_name, r.bus_no, r.status AS route_status, r.note AS route_note,
          to_char(r.updated_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') AS route_updated,
          (SELECT present FROM attendance a WHERE a.student_id = s.id AND a.day = $2::date) AS present,
          (SELECT count(*)::int FROM attendance a WHERE a.student_id = s.id AND a.day >= $3::date) AS days,
          (SELECT count(*)::int FROM attendance a WHERE a.student_id = s.id AND a.day >= $3::date AND a.present) AS came
         FROM students s JOIN classes c ON c.id = s.class_id LEFT JOIN routes r ON r.id = s.route_id
         WHERE s.parent_id = $1 AND s.active ORDER BY s.name`, me.id, today(), month() + '-01');
      const kids = children.map((c) => c.id);
      const classIds = [...new Set(children.map((c) => c.class_id))];
      return {
        school_info: await schoolInfo(db),
        children,
        attendance_log: await db.rows(
          `SELECT student_id, day::text, present FROM attendance WHERE student_id = ANY($1::int[]) AND day >= $2::date ORDER BY day`, kids, month() + '-01'),
        fees: await db.rows(
          `SELECT f.id, f.student_id, f.title, f.amount, f.discount, f.fine, ${NET_FEE}::int AS net_amount, f.due_on::text, ${PAID} AS paid FROM fees f
           WHERE f.student_id = ANY($1::int[]) ORDER BY f.due_on DESC, f.id DESC`, kids),
        payments: await db.rows(
          `SELECT p.receipt, p.amount, p.method, f.title, f.student_id, u.name AS by,
            to_char(p.paid_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day
           FROM payments p JOIN fees f ON f.id = p.fee_id JOIN users u ON u.id = p.taken_by
           WHERE NOT p.cancelled AND f.student_id = ANY($1::int[]) ORDER BY p.id DESC LIMIT 40`, kids),
        notices: await noticesFor(db, 'n.class_id IS NULL OR n.class_id = ANY($1::int[])', classIds),
        subject_attendance: await db.rows(
          `SELECT sa.student_id, sa.day::text, sa.subject, sa.period_no, sa.present
           FROM subject_attendance sa WHERE sa.student_id = ANY($1::int[]) ORDER BY sa.day DESC, sa.period_no LIMIT 80`, kids),
        timetable: await db.rows(
          `SELECT t.id, t.class_id, c.name AS class, t.day_of_week, t.period_no, t.start_time, t.end_time, t.subject, u.name AS teacher
           FROM timetable t JOIN classes c ON c.id = t.class_id LEFT JOIN users u ON u.id = t.teacher_id
           WHERE t.class_id = ANY($1::int[])
           ORDER BY array_position(ARRAY['Mon','Tue','Wed','Thu','Fri','Sat'], t.day_of_week), t.period_no`, classIds),
        exams: await db.rows(
          `SELECT e.id, e.class_id, e.title, e.exam_date::text, e.max_marks
           FROM exams e WHERE e.class_id = ANY($1::int[]) ORDER BY e.exam_date DESC, e.id DESC`, classIds),
        exam_marks: await db.rows(
          `SELECT m.exam_id, m.student_id, m.subject, m.marks, m.max_marks
           FROM exam_marks m WHERE m.student_id = ANY($1::int[]) ORDER BY m.exam_id DESC, m.subject`, kids),
        leaves: await db.rows(
          `SELECT l.id, l.student_id, s.name AS student, l.from_day::text, l.to_day::text, l.reason, l.status,
            to_char(l.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day
           FROM leaves l JOIN students s ON s.id = l.student_id WHERE l.student_id = ANY($1::int[]) ORDER BY l.id DESC LIMIT 30`, kids),
        certificates: await db.rows(
          `SELECT k.id, k.student_id, s.name AS student, k.kind, k.reason, k.status, k.cert_no,
            to_char(k.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day
           FROM certificates k JOIN students s ON s.id = k.student_id WHERE k.student_id = ANY($1::int[]) ORDER BY k.id DESC LIMIT 30`, kids),
        book_issues: await db.rows(
          `SELECT i.id, b.title, b.author, i.student_id, s.name AS student, i.issued_on::text, i.due_on::text, i.returned_on::text
           FROM book_issues i JOIN books b ON b.id = i.book_id JOIN students s ON s.id = i.student_id
           WHERE i.student_id = ANY($1::int[]) ORDER BY i.returned_on IS NOT NULL, i.id DESC LIMIT 30`, kids),
        notifications: await myNotifications(db, me.id),
      };
    }),

  student: (me) =>
    asSchool(me.school_id, async (db) => {
      const student = await db.one(
        `SELECT s.id, s.name, s.roll, s.class_id, c.name AS class, s.route_id, s.stop_name,
          s.photo_url, s.admission_no, s.dob::text, s.blood_group, s.address,
          r.name AS route_name, r.bus_no, r.status AS route_status, r.note AS route_note,
          to_char(r.updated_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') AS route_updated,
          u.name AS parent_name, u.login AS parent_phone,
          (SELECT present FROM attendance a WHERE a.student_id = s.id AND a.day = $2::date) AS present,
          (SELECT count(*)::int FROM attendance a WHERE a.student_id = s.id AND a.day >= $3::date) AS days,
          (SELECT count(*)::int FROM attendance a WHERE a.student_id = s.id AND a.day >= $3::date AND a.present) AS came
         FROM students s JOIN classes c ON c.id = s.class_id LEFT JOIN routes r ON r.id = s.route_id LEFT JOIN users u ON u.id = s.parent_id
         WHERE s.student_user_id = $1 AND s.active`, me.id, today(), month() + '-01');
      if (!student) return { school_info: await schoolInfo(db), student: null, notifications: await myNotifications(db, me.id) };
      return {
        school_info: await schoolInfo(db),
        student,
        attendance_log: await db.rows(
          `SELECT day::text, present FROM attendance WHERE student_id = $1 AND day >= $2::date ORDER BY day`, student.id, month() + '-01'),
        fees: await db.rows(
          `SELECT f.id, f.student_id, f.title, f.amount, f.discount, f.fine, ${NET_FEE}::int AS net_amount, f.due_on::text, ${PAID} AS paid FROM fees f
           WHERE f.student_id = $1 ORDER BY f.due_on DESC, f.id DESC`, student.id),
        payments: await db.rows(
          `SELECT p.receipt, p.amount, p.method, f.title, f.student_id, u.name AS by,
            to_char(p.paid_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day
           FROM payments p JOIN fees f ON f.id = p.fee_id JOIN users u ON u.id = p.taken_by
           WHERE NOT p.cancelled AND f.student_id = $1 ORDER BY p.id DESC LIMIT 40`, student.id),
        notices: await noticesFor(db, 'n.class_id IS NULL OR n.class_id = $1', student.class_id),
        subject_attendance: await db.rows(
          `SELECT sa.day::text, sa.subject, sa.period_no, sa.present
           FROM subject_attendance sa WHERE sa.student_id = $1 ORDER BY sa.day DESC, sa.period_no LIMIT 80`, student.id),
        timetable: await db.rows(
          `SELECT t.id, t.day_of_week, t.period_no, t.start_time, t.end_time, t.subject, u.name AS teacher
           FROM timetable t LEFT JOIN users u ON u.id = t.teacher_id WHERE t.class_id = $1
           ORDER BY array_position(ARRAY['Mon','Tue','Wed','Thu','Fri','Sat'], t.day_of_week), t.period_no`, student.class_id),
        exams: await db.rows(
          `SELECT e.id, e.title, e.exam_date::text, e.max_marks FROM exams e WHERE e.class_id = $1 ORDER BY e.exam_date DESC, e.id DESC`, student.class_id),
        exam_marks: await db.rows(
          `SELECT m.exam_id, m.subject, m.marks, m.max_marks FROM exam_marks m WHERE m.student_id = $1 ORDER BY m.exam_id DESC, m.subject`, student.id),
        leaves: await db.rows(
          `SELECT l.id, l.from_day::text, l.to_day::text, l.reason, l.status,
            to_char(l.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day
           FROM leaves l WHERE l.student_id = $1 ORDER BY l.id DESC LIMIT 30`, student.id),
        certificates: await db.rows(
          `SELECT k.id, k.kind, k.reason, k.status, k.cert_no,
            to_char(k.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day
           FROM certificates k WHERE k.student_id = $1 ORDER BY k.id DESC LIMIT 30`, student.id),
        book_issues: await db.rows(
          `SELECT i.id, b.title, b.author, i.issued_on::text, i.due_on::text, i.returned_on::text
           FROM book_issues i JOIN books b ON b.id = i.book_id WHERE i.student_id = $1 ORDER BY i.returned_on IS NOT NULL, i.id DESC LIMIT 30`, student.id),
        notifications: await myNotifications(db, me.id),
      };
    }),

  driver: (me) =>
    asSchool(me.school_id, async (db) => {
      const routes = await db.rows(
        `SELECT r.id, r.name, r.bus_no, r.stops, r.status, r.note,
          to_char(r.updated_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') AS updated_at
         FROM routes r WHERE r.driver_id = $1 ORDER BY r.name`, me.id);
      const ids = routes.map((r) => r.id);
      return {
        school_info: await schoolInfo(db),
        routes,
        riders: await db.rows(
          `SELECT s.id, s.name, s.roll, c.name AS class, s.route_id, s.stop_name, u.login AS parent_phone
           FROM students s JOIN classes c ON c.id = s.class_id LEFT JOIN users u ON u.id = s.parent_id
           WHERE s.active AND s.route_id = ANY($1::int[]) ORDER BY s.stop_name, s.name`, ids),
        notices: await noticesFor(db, 'n.class_id IS NULL'),
        my_staff_attendance: await db.rows(`SELECT day::text, status FROM staff_attendance WHERE user_id = $1 AND day >= $2::date ORDER BY day DESC`, me.id, month() + '-01'),
        my_salary_slips: await db.rows(`SELECT id, month, basic, bonus, deduction, net, paid_on::text, method FROM salary_slips WHERE user_id = $1 ORDER BY month DESC LIMIT 12`, me.id),
        notifications: await myNotifications(db, me.id),
      };
    }),

  librarian: (me) =>
    asSchool(me.school_id, async (db) => ({
      school_info: await schoolInfo(db),
      books: await db.rows(
        `SELECT b.id, b.title, b.author, b.isbn, b.copies,
          (SELECT count(*)::int FROM book_issues i WHERE i.book_id = b.id AND i.returned_on IS NULL) AS out_count
         FROM books b ORDER BY b.title`),
      issues: await db.rows(
        `SELECT i.id, i.book_id, b.title, b.author, i.student_id, s.name AS student, s.roll, c.name AS class,
          i.issued_on::text, i.due_on::text, i.returned_on::text
         FROM book_issues i JOIN books b ON b.id = i.book_id JOIN students s ON s.id = i.student_id JOIN classes c ON c.id = s.class_id
         ORDER BY i.returned_on IS NOT NULL, i.id DESC LIMIT 80`),
      students: await db.rows(
        `SELECT s.id, s.name, s.roll, c.name AS class FROM students s JOIN classes c ON c.id = s.class_id WHERE s.active ORDER BY c.name, s.roll`),
      notices: await noticesFor(db, 'n.class_id IS NULL'),
      my_staff_attendance: await db.rows(`SELECT day::text, status FROM staff_attendance WHERE user_id = $1 AND day >= $2::date ORDER BY day DESC`, me.id, month() + '-01'),
      my_salary_slips: await db.rows(`SELECT id, month, basic, bonus, deduction, net, paid_on::text, method FROM salary_slips WHERE user_id = $1 ORDER BY month DESC LIMIT 12`, me.id),
      notifications: await myNotifications(db, me.id),
    })),
};

// The principal and the accountant share this. The accountant gets nothing about attendance.
async function office(db) {
  return {
    classes: await db.rows(
      `SELECT c.id, c.name, c.teacher_id,
        (SELECT count(*)::int FROM students s WHERE s.class_id = c.id AND s.active) AS students,
        (SELECT count(*)::int FROM attendance a WHERE a.class_id = c.id AND a.day = $1::date) AS marked,
        (SELECT count(*)::int FROM attendance a WHERE a.class_id = c.id AND a.day = $1::date AND NOT a.present) AS absent,
        coalesce((SELECT sum(${NET_FEE}) FROM fees f JOIN students s ON s.id = f.student_id WHERE s.class_id = c.id AND s.active), 0)::int AS asked,
        coalesce((SELECT sum(p.amount) FROM payments p JOIN fees f ON f.id = p.fee_id JOIN students s ON s.id = f.student_id
          WHERE s.class_id = c.id AND s.active AND NOT p.cancelled), 0)::int AS got
       FROM classes c ORDER BY c.name`, today()),
    students: await db.rows(
      `SELECT s.id, s.name, s.roll, s.class_id, u.id AS parent_id, u.name AS parent, u.login AS phone,
        s.student_user_id, su.login AS student_login, s.route_id, s.stop_name, r.name AS route_name,
        s.photo_url, s.admission_no, s.dob::text, s.blood_group, s.address
       FROM students s LEFT JOIN users u ON u.id = s.parent_id LEFT JOIN users su ON su.id = s.student_user_id LEFT JOIN routes r ON r.id = s.route_id
       WHERE s.active ORDER BY s.class_id, s.roll`),
    dues: await db.rows(
      `SELECT * FROM (SELECT f.id, f.student_id, s.name, c.name AS class, f.title, f.amount, f.discount, f.fine, ${NET_FEE}::int AS net_amount, f.due_on::text, ${PAID} AS paid,
         u.login AS parent_phone
         FROM fees f JOIN students s ON s.id = f.student_id JOIN classes c ON c.id = s.class_id LEFT JOIN users u ON u.id = s.parent_id WHERE s.active) d
       WHERE paid < net_amount ORDER BY due_on, class, name`),
    payments: await db.rows(
      `SELECT p.id, p.receipt, p.amount, p.method, p.cancelled, s.name, c.name AS class, f.title, u.name AS by,
        to_char(p.paid_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day
       FROM payments p JOIN fees f ON f.id = p.fee_id JOIN students s ON s.id = f.student_id JOIN classes c ON c.id = s.class_id JOIN users u ON u.id = p.taken_by
       ORDER BY p.id DESC LIMIT 40`),
    collection_today: await db.rows(
      `SELECT p.method, coalesce(sum(p.amount), 0)::int AS total, count(*)::int AS count
       FROM payments p WHERE NOT p.cancelled AND to_char(p.paid_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') = $1
       GROUP BY p.method ORDER BY p.method`, today()),
  };
}

/* ---------- every action: who may do it, and what it does ---------- */
const ACTIONS = {
  'schools/add': [['owner'], (me, b) =>
    asSystem(async (db) => {
      const s = await db.one(
        `INSERT INTO schools (name, city, plan) VALUES ($1, $2, $3) RETURNING id`,
        text(b.name, 'the school’s name', 60), text(b.city, 'the city', 40), pick(b.plan, Object.keys(PLANS), 'a plan'));
      const p = await makeLogin(db, s.id, 'principal', text(b.principal, 'the principal’s name'), loginName(b.login));
      return { id: s.id, logins: [shown(p)] };
    })],
  'schools/paid': [['owner'], (me, b) =>
    asSystem((db) => db.rows(`UPDATE schools SET paid_month = $2 WHERE id = $1`, whole(b.id, 'the school'), flag(b.value) ? month() : null).then(() => {}))],
  'schools/on': [['owner'], (me, b) =>
    asSystem((db) => db.rows(`UPDATE schools SET active = $2 WHERE id = $1`, whole(b.id, 'the school'), flag(b.value)).then(() => {}))],
  'schools/ask': [['owner'], (me, b) =>
    asSystem((db) => db.rows(`UPDATE schools SET access = $2 WHERE id = $1`, whole(b.id, 'the school'), flag(b.value) ? 'asked' : 'none').then(() => {}))],
  'schools/reset': [['owner'], (me, b) =>
    asSystem(async (db) => {
      const u = await db.one(`SELECT id, name, login FROM users WHERE school_id = $1 AND role = 'principal' ORDER BY id LIMIT 1`, whole(b.id, 'the school'));
      return u ? resetLogin(db, u) : stop(404, 'That school was not found.');
    })],
  'schools/records': [['owner'], async (me, b) => {
    const id = whole(b.id, 'the school');
    return asSystem(async (db) => {
      const s = await db.one(`SELECT access FROM schools WHERE id = $1`, id);
      if (s?.access !== 'yes') stop(403, 'The school has not allowed this.');
      await db.rows(`INSERT INTO access_log (school_id, user_id) VALUES ($1, $2)`, id, me.id);
      return {
        students: await db.rows(
          `SELECT s.name, s.roll, c.name AS class FROM students s JOIN classes c ON c.id = s.class_id
           WHERE s.school_id = $1 AND s.active ORDER BY c.name, s.roll`, id),
      };
    });
  }],

  access: [['principal'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const s = await db.one(`SELECT access FROM schools`);
      if (flag(b.value) && s.access !== 'asked') stop(409, 'Nobody has asked to view your records.');
      await db.rows(`UPDATE schools SET access = $1 WHERE id = $2`, flag(b.value) ? 'yes' : 'no', me.school_id);
    })],
  'school/profile': [['principal'], (me, b) =>
    asSchool(me.school_id, (db) =>
      db.rows(
        `UPDATE schools SET address = $2, phone = $3, logo_url = $4, signature_url = $5 WHERE id = $1`,
        me.school_id, optText(b.address, 200), optText(b.phone, 40), dataUrl(b.logo_url, 400_000), dataUrl(b.signature_url, 300_000),
      ).then(() => {}))],
  'classes/add': [['principal'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const name = text(b.name, 'the class name', 20);
      const c = await db.one(
        `INSERT INTO classes (school_id, name) VALUES ($1, $2) ON CONFLICT (school_id, name) DO NOTHING RETURNING id`, me.school_id, name);
      return c ?? stop(409, `Class ${name} is already there.`);
    })],
  'classes/teacher': [['principal'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const c = await classIn(db, b.id);
      const t = b.teacher ? await db.one(`SELECT id FROM users WHERE id = $1 AND role = 'teacher' AND active`, whole(b.teacher, 'the teacher')) : null;
      if (b.teacher && !t) stop(404, 'That teacher was not found.');
      await db.rows(`UPDATE classes SET teacher_id = $2 WHERE id = $1`, c.id, t?.id ?? null);
    })],
  'students/add': [['principal'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const c = await classIn(db, b.class);
      const logins = [];
      await addStudent(db, me.school_id, c.id, b, logins);
      return { logins };
    })],
  // Pasted from a spreadsheet: one child per line. All lines go in, or none.
  'students/import': [['principal'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const c = await classIn(db, b.class);
      const lines = String(b.lines ?? '').split(/\r?\n/).filter((l) => l.trim());
      if (!lines.length) stop(400, 'Paste at least one line.');
      if (lines.length > 100) stop(400, 'Paste up to 100 lines at a time.');
      const logins = [];
      for (const [i, line] of lines.entries()) {
        const [roll, name, parent, phone] = line.split(/\t|,/).map((x) => x.trim());
        try {
          await addStudent(db, me.school_id, c.id, { roll, name, parent, phone }, logins);
        } catch (e) {
          if (e instanceof Problem) stop(e.status, `Line ${i + 1}: ${e.message} Nothing was added.`);
          throw e;
        }
      }
      return { logins, added: lines.length };
    })],
  'students/remove': [['principal'], (me, b) =>
    asSchool(me.school_id, (db) => db.rows(`UPDATE students SET active = false WHERE id = $1`, whole(b.id, 'the student')).then(() => {}))],
  'students/back': [['principal'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const id = whole(b.id, 'the student');
      const clash = await db.one(
        `SELECT 1 FROM students s JOIN students o ON o.class_id = s.class_id AND o.roll = s.roll AND o.active WHERE s.id = $1 AND NOT s.active`, id);
      if (clash) stop(409, 'That roll number is in use now.');
      await db.rows(`UPDATE students SET active = true WHERE id = $1`, id);
    })],
  'students/login': [['principal'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const s = (await db.one(`SELECT id, name, student_user_id FROM students WHERE id = $1 AND active`, whole(b.id, 'the student'))) ?? stop(404, 'That student was not found.');
      if (s.student_user_id) stop(409, 'This student already has a login.');
      const u = await makeLogin(db, me.school_id, 'student', s.name, loginName(b.login));
      await db.rows(`UPDATE students SET student_user_id = $2 WHERE id = $1`, s.id, u.id);
      return { logins: [shown(u)] };
    })],
  'students/promote': [['principal'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const from = await classIn(db, b.from_class);
      const to = await classIn(db, b.to_class);
      if (from.id === to.id) stop(400, 'Choose a different class to promote into.');
      const moving = await db.rows(`SELECT id, roll, name, parent_id, student_user_id FROM students WHERE class_id = $1 AND active ORDER BY roll`, from.id);
      const picked = Array.isArray(b.students) && b.students.length
        ? moving.filter((s) => b.students.map((x) => whole(x, 'student')).includes(s.id))
        : moving;
      if (!picked.length) stop(400, 'No students to promote.');
      const existing = await db.rows(`SELECT roll FROM students WHERE class_id = $1 AND active`, to.id);
      const used = new Set(existing.map((r) => r.roll));
      const renumber = flag(b.renumber);
      let nextRoll = existing.reduce((m, r) => Math.max(m, r.roll), 0) + 1;
      for (const s of picked) {
        let roll = s.roll;
        if (used.has(roll)) {
          if (!renumber) stop(409, `Roll number ${roll} is already used in ${to.name}. Enable auto-renumber to move anyway.`);
          while (used.has(nextRoll)) nextRoll++;
          roll = nextRoll++;
        }
        used.add(roll);
        await db.rows(`UPDATE students SET class_id = $2, roll = $3 WHERE id = $1`, s.id, to.id, roll);
      }
      await notifyUsers(
        db,
        me.school_id,
        picked.flatMap((s) => [s.parent_id, s.student_user_id]),
        `Promoted to ${to.name}`,
        `Moved from ${from.name} to ${to.name}.`,
        'Notice',
      );
      return { promoted: picked.length };
    })],
  'students/route': [['principal'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const s = (await db.one(`SELECT id FROM students WHERE id = $1 AND active`, whole(b.id, 'the student'))) ?? stop(404, 'That student was not found.');
      const routeId = b.route ? whole(b.route, 'the bus route') : null;
      if (routeId) {
        const r = await db.one(`SELECT id FROM routes WHERE id = $1`, routeId);
        if (!r) stop(404, 'That route was not found.');
      }
      const stopName = routeId && b.stop ? text(b.stop, 'the bus stop', 60) : '';
      await db.rows(`UPDATE students SET route_id = $2, stop_name = $3 WHERE id = $1`, s.id, routeId, stopName);
    })],
  'students/profile': [['principal'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const s = (await db.one(`SELECT id FROM students WHERE id = $1 AND active`, whole(b.id, 'the student'))) ?? stop(404, 'That student was not found.');
      await db.rows(
        `UPDATE students SET admission_no = $2, dob = $3::date, blood_group = $4, address = $5, photo_url = coalesce(nullif($6, ''), photo_url) WHERE id = $1`,
        s.id, optText(b.admission_no, 40), optDate(b.dob, 'date of birth'), optText(b.blood_group, 15), optText(b.address, 200), dataUrl(b.photo_url, 400_000),
      );
    })],

  'staff/add': [['principal'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const role = pick(b.role, STAFF_ROLES, 'a staff role');
      return { logins: [shown(await makeLogin(db, me.school_id, role, text(b.name, 'the name'), loginName(b.login)))] };
    })],
  'staff/on': [['principal'], (me, b) =>
    asSchool(me.school_id, (db) =>
      db.rows(`UPDATE users SET active = $2 WHERE id = $1 AND role = ANY($3::text[])`, whole(b.id, 'the person'), flag(b.value), STAFF_ROLES).then(() => {}))],
  'staff/attendance': [['principal'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const u = (await db.one(`SELECT id FROM users WHERE id = $1 AND role = ANY($2::text[]) AND active`, whole(b.user, 'the staff member'), STAFF_ROLES)) ?? stop(404, 'Staff member not found.');
      const status = pick(b.status, ['Present', 'Absent', 'Half-day', 'Leave'], 'attendance status');
      const dayVal = optDate(b.day, 'date') || today();
      await db.rows(
        `INSERT INTO staff_attendance (school_id, user_id, day, status, marked_by) VALUES ($1, $2, $3::date, $4, $5)
         ON CONFLICT (user_id, day) DO UPDATE SET status = excluded.status, marked_by = excluded.marked_by, marked_at = now()`,
        me.school_id, u.id, dayVal, status, me.id);
    })],
  'salary/add': [MANAGERS, (me, b) =>
    asSchool(me.school_id, async (db) => {
      const u = (await db.one(`SELECT id, name FROM users WHERE id = $1 AND role = ANY($2::text[])`, whole(b.user, 'the staff member'), STAFF_ROLES)) ?? stop(404, 'Staff member not found.');
      const mon = /^\d{4}-\d\d$/.test(String(b.month ?? '')) ? String(b.month) : stop(400, 'Use YYYY-MM month.');
      const basic = whole(b.basic, 'basic salary', 0, 10000000);
      const bonus = whole(b.bonus ?? 0, 'bonus', 0, 10000000);
      const deduction = whole(b.deduction ?? 0, 'deduction', 0, 10000000);
      const net = Math.max(0, basic + bonus - deduction);
      const paidOn = optDate(b.paid_on, 'paid date') || today();
      const method = pick(b.method || 'Bank transfer', ['Cash', 'UPI', 'Cheque', 'Bank transfer'], 'payment method');
      await db.rows(
        `INSERT INTO salary_slips (school_id, user_id, month, basic, bonus, deduction, net, paid_on, method, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9, $10)
         ON CONFLICT (user_id, month) DO UPDATE SET basic = excluded.basic, bonus = excluded.bonus, deduction = excluded.deduction, net = excluded.net, paid_on = excluded.paid_on, method = excluded.method`,
        me.school_id, u.id, mon, basic, bonus, deduction, net, paidOn, method, me.id);
      await notifyUsers(db, me.school_id, [u.id], `Salary slip: ${mon}`, `Net salary ₹${net.toLocaleString('en-IN')} credited (${method}).`, 'Salary');
    })],
  'enquiries/add': [['principal'], (me, b) =>
    asSchool(me.school_id, (db) =>
      db.rows(
        `INSERT INTO enquiries (school_id, student_name, applying_class, parent_name, phone, notes) VALUES ($1, $2, $3, $4, $5, $6)`,
        me.school_id, text(b.student_name, 'student name', 80), text(b.applying_class, 'class', 30), text(b.parent_name, 'parent name', 80), loginName(b.phone), optText(b.notes, 250),
      ).then(() => {}))],
  'enquiries/status': [['principal'], (me, b) =>
    asSchool(me.school_id, (db) =>
      db.rows(
        `UPDATE enquiries SET status = $2 WHERE id = $1`,
        whole(b.id, 'the enquiry'), pick(b.status, ['New', 'Contacted', 'Visited', 'Admitted', 'Closed'], 'status'),
      ).then(() => {}))],
  'users/reset': [['principal'], async (me, b) => {
    const u = await asSchool(me.school_id, (db) =>
      db.one(`SELECT id, name, login FROM users WHERE id = $1 AND role IN ('teacher', 'accountant', 'parent', 'student', 'driver', 'librarian')`, whole(b.id, 'the person')));
    return u ? asSystem((db) => resetLogin(db, u)) : stop(404, 'That person was not found.');
  }],

  attendance: [['teacher'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const c = await teachersClass(db, me, b.class);
      if (!Array.isArray(b.absent)) stop(400, 'Check the absent list.');
      const absent = b.absent.map((x) => whole(x, 'the absent list'));
      const all = (await db.rows(`SELECT id FROM students WHERE class_id = $1 AND active`, c.id)).map((s) => s.id);
      if (!all.length) stop(400, 'This class has no students yet.');
      if (absent.some((x) => !all.includes(x))) stop(400, 'The class list has changed. Open it again.');
      await db.rows(
        `INSERT INTO attendance (school_id, student_id, class_id, day, present, marked_by)
         SELECT $1, x, $3, $4::date, NOT (x = ANY($5::int[])), $6 FROM unnest($2::int[]) x
         ON CONFLICT (student_id, day) DO UPDATE SET present = excluded.present, class_id = excluded.class_id, marked_by = excluded.marked_by, marked_at = now()`,
        me.school_id, all, c.id, today(), absent, me.id);
      if (absent.length) {
        const targets = await studentTargets(db, absent);
        await notifyUsers(db, me.school_id, targets, 'Absent today', `Marked absent in ${c.name} on ${today()}.`, 'Attendance');
      }
    })],
  'attendance/subject': [['teacher'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const c = await teachersClass(db, me, b.class, true);
      const subject = text(b.subject, 'the subject', 50);
      const period = whole(b.period, 'the period', 1, 12);
      if (!Array.isArray(b.absent)) stop(400, 'Check the absent list.');
      const absent = b.absent.map((x) => whole(x, 'the absent list'));
      const all = (await db.rows(`SELECT id FROM students WHERE class_id = $1 AND active`, c.id)).map((s) => s.id);
      if (!all.length) stop(400, 'This class has no students yet.');
      if (absent.some((x) => !all.includes(x))) stop(400, 'The class list has changed. Open it again.');
      await db.rows(
        `INSERT INTO subject_attendance (school_id, student_id, class_id, day, subject, period_no, present, marked_by)
         SELECT $1, x, $3, $4::date, $5, $6, NOT (x = ANY($7::int[])), $8 FROM unnest($2::int[]) x
         ON CONFLICT (student_id, day, subject, period_no) DO UPDATE SET present = excluded.present, marked_by = excluded.marked_by, marked_at = now()`,
        me.school_id, all, c.id, today(), subject, period, absent, me.id);
      if (absent.length) {
        const targets = await studentTargets(db, absent);
        await notifyUsers(db, me.school_id, targets, `Absent in ${subject}`, `Marked absent in ${c.name}, Period ${period} (${subject}).`, 'Attendance');
      }
    })],
  notices: [['principal', 'teacher'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const c = b.class ? await teachersClass(db, me, b.class, true) : null;
      if (!c && me.role === 'teacher') stop(400, 'Choose a class.');
      const kind = me.role === 'teacher' ? pick(b.kind, ['Homework', 'Notice'], 'homework or notice') : 'Notice';
      const body = text(b.body, 'the message', 1000);
      const attData = dataUrl(b.attachment_data, 900_000, true);
      const attName = attData ? optText(b.attachment_name || 'attachment', 80) : '';
      await db.rows(
        `INSERT INTO notices (school_id, class_id, kind, body, attachment_name, attachment_data, by_id) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        me.school_id, c?.id ?? null, kind, body, attName, attData, me.id);
      if (c) {
        const kids = (await db.rows(`SELECT id FROM students WHERE class_id = $1 AND active`, c.id)).map((s) => s.id);
        await notifyUsers(db, me.school_id, await studentTargets(db, kids), `${kind} for ${c.name}`, body.slice(0, 140), kind);
      } else {
        const allUsers = (await db.rows(`SELECT id FROM users WHERE active AND id <> $1`, me.id)).map((u) => u.id);
        await notifyUsers(db, me.school_id, allUsers, 'School Notice', body.slice(0, 140), 'Notice');
      }
    })],

  'timetable/save': [['principal', 'teacher'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const c = await teachersClass(db, me, b.class);
      const dayOfWeek = pick(b.day_of_week, DAYS, 'the day');
      const period = whole(b.period_no, 'the period', 1, 12);
      const start = text(b.start_time, 'start time', 12);
      const end = text(b.end_time, 'end time', 12);
      const subject = text(b.subject, 'the subject', 50);
      const teacherId = b.teacher ? whole(b.teacher, 'the teacher') : (me.role === 'teacher' ? me.id : null);
      if (teacherId) {
        const t = await db.one(`SELECT id FROM users WHERE id = $1 AND role = 'teacher' AND active`, teacherId);
        if (!t) stop(404, 'That teacher was not found.');
      }
      await db.rows(
        `INSERT INTO timetable (school_id, class_id, day_of_week, period_no, start_time, end_time, subject, teacher_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (class_id, day_of_week, period_no)
         DO UPDATE SET start_time = excluded.start_time, end_time = excluded.end_time, subject = excluded.subject, teacher_id = excluded.teacher_id`,
        me.school_id, c.id, dayOfWeek, period, start, end, subject, teacherId);
    })],
  'timetable/delete': [['principal', 'teacher'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const row = (await db.one(`SELECT id, class_id FROM timetable WHERE id = $1`, whole(b.id, 'the slot'))) ?? stop(404, 'Slot not found.');
      await teachersClass(db, me, row.class_id);
      await db.rows(`DELETE FROM timetable WHERE id = $1`, row.id);
    })],

  'exams/add': [['principal', 'teacher'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const c = await teachersClass(db, me, b.class, true);
      const title = text(b.title, 'the exam title', 60);
      const examDate = date(b.exam_date, 'the exam date');
      const maxMarks = whole(b.max_marks ?? 100, 'maximum marks', 1, 1000);
      const row = await db.one(
        `INSERT INTO exams (school_id, class_id, title, exam_date, max_marks, created_by)
         VALUES ($1, $2, $3, $4::date, $5, $6) ON CONFLICT (class_id, title) DO NOTHING RETURNING id`,
        me.school_id, c.id, title, examDate, maxMarks, me.id);
      return row ?? stop(409, `${title} already exists for ${c.name}.`);
    })],
  'exams/marks': [['principal', 'teacher'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const exam = (await db.one(`SELECT id, class_id, title, max_marks FROM exams WHERE id = $1`, whole(b.exam, 'the exam'))) ?? stop(404, 'Exam not found.');
      await teachersClass(db, me, exam.class_id, true);
      const subject = text(b.subject, 'the subject', 50);
      const maxMarks = whole(b.max_marks ?? exam.max_marks, 'maximum marks', 1, 1000);
      const entries = Array.isArray(b.entries) ? b.entries : [{ student: b.student, marks: b.marks }];
      if (!entries.length) stop(400, 'Enter marks for at least one student.');
      const touched = [];
      for (const item of entries) {
        const sid = whole(item.student, 'the student');
        const marks = whole(item.marks, 'marks', 0, maxMarks);
        const s = await db.one(`SELECT id FROM students WHERE id = $1 AND class_id = $2 AND active`, sid, exam.class_id);
        if (!s) stop(400, 'Student does not belong to this class.');
        await db.rows(
          `INSERT INTO exam_marks (school_id, exam_id, student_id, subject, marks, max_marks, entered_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (exam_id, student_id, subject)
           DO UPDATE SET marks = excluded.marks, max_marks = excluded.max_marks, entered_by = excluded.entered_by`,
          me.school_id, exam.id, sid, subject, marks, maxMarks, me.id);
        touched.push(sid);
      }
      await notifyUsers(db, me.school_id, await studentTargets(db, touched), `${exam.title} marks updated`, `${subject} marks are now available in Report Card.`, 'Exam');
    })],

  'fees/add': [MANAGERS, (me, b) =>
    asSchool(me.school_id, async (db) => {
      const c = b.class ? await classIn(db, b.class) : null;
      const title = text(b.title, 'the fee’s name', 40);
      const amount = whole(b.amount, 'the amount', 1, 10000000);
      const discount = whole(b.discount ?? 0, 'the discount', 0, 10000000);
      const fine = whole(b.fine ?? 0, 'the fine', 0, 10000000);
      const dueOn = date(b.due_on, 'the last date');
      const done = await db.rows(
        `INSERT INTO fees (school_id, student_id, title, amount, discount, fine, due_on)
         SELECT $1, id, $2, $3::int, $4::int, $5::int, $6::date FROM students WHERE active AND ($7::int IS NULL OR class_id = $7::int)
         ON CONFLICT (student_id, title) DO NOTHING RETURNING student_id`,
        me.school_id, title, amount, discount, fine, dueOn, c?.id ?? null);
      if (!done.length) stop(409, 'No student needed this fee. They may already have one with this name.');
      const net = Math.max(0, amount - discount + fine);
      await notifyUsers(db, me.school_id, await studentTargets(db, done.map((r) => r.student_id)), `New fee: ${title}`, `₹${net.toLocaleString('en-IN')} due by ${dueOn}.`, 'Fee');
      return { added: done.length };
    })],
  'fees/adjust': [MANAGERS, (me, b) =>
    asSchool(me.school_id, async (db) => {
      const id = whole(b.fee, 'the fee');
      const f = (await db.one(`SELECT amount FROM fees WHERE id = $1 FOR UPDATE`, id)) ?? stop(404, 'That fee was not found.');
      const discount = whole(b.discount ?? 0, 'discount', 0, f.amount);
      const fine = whole(b.fine ?? 0, 'late fine', 0, 10000000);
      const net = Math.max(0, f.amount - discount + fine);
      const { paid } = await db.one(`SELECT coalesce(sum(amount), 0)::int AS paid FROM payments WHERE fee_id = $1 AND NOT cancelled`, id);
      if (net < paid) stop(400, `Cannot set payable below already paid ₹${paid.toLocaleString('en-IN')}.`);
      await db.rows(`UPDATE fees SET discount = $2, fine = $3 WHERE id = $1`, id, discount, fine);
    })],
  'fees/remind': [MANAGERS, (me, b) =>
    asSchool(me.school_id, async (db) => {
      const unpaid = await db.rows(
        `SELECT f.student_id, f.title, ${NET_FEE}::int AS net_amount, ${PAID} AS paid, f.due_on::text
         FROM fees f JOIN students s ON s.id = f.student_id WHERE s.active`);
      const dueRows = unpaid.filter((r) => r.paid < r.net_amount);
      if (!dueRows.length) return { reminded: 0 };
      const targets = await studentTargets(db, dueRows.map((r) => r.student_id));
      await notifyUsers(db, me.school_id, targets, 'Fee Payment Reminder', 'You have pending school fees due. Please pay online or at the school office.', 'Fee');
      return { reminded: new Set(dueRows.map((r) => r.student_id)).size };
    })],
  'payments/add': [MANAGERS, (me, b) =>
    asSchool(me.school_id, async (db) => {
      const id = whole(b.fee, 'the fee');
      // Locking the fee stops two people from recording the same money at once.
      const f = (await db.one(`SELECT amount, discount, fine, student_id, title FROM fees WHERE id = $1 FOR UPDATE`, id)) ?? stop(404, 'That fee was not found.');
      const net = Math.max(0, f.amount - f.discount + f.fine);
      const { paid } = await db.one(`SELECT coalesce(sum(amount), 0)::int AS paid FROM payments WHERE fee_id = $1 AND NOT cancelled`, id);
      const amount = whole(b.amount, 'the amount');
      if (amount > net - paid) stop(400, `Only ₹${(net - paid).toLocaleString('en-IN')} is left on this fee.`);
      const { receipt } = await db.one(`UPDATE schools SET last_receipt = last_receipt + 1 WHERE id = $1 RETURNING last_receipt AS receipt`, me.school_id);
      await db.rows(
        `INSERT INTO payments (school_id, fee_id, receipt, amount, method, taken_by) VALUES ($1, $2, $3, $4, $5, $6)`,
        me.school_id, id, receipt, amount, pick(b.method, ['Cash', 'UPI', 'Cheque', 'Bank transfer'], 'how it was paid'), me.id);
      await notifyUsers(db, me.school_id, await studentTargets(db, [f.student_id]), `Fee receipt #${receipt}`, `Received ₹${amount.toLocaleString('en-IN')} for ${f.title}.`, 'Fee');
      return { receipt };
    })],
  'payments/online': [['parent', 'student'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const id = whole(b.fee, 'the fee');
      const f = (await db.one(
        `SELECT f.amount, f.discount, f.fine, f.student_id, f.title, s.parent_id, s.student_user_id
         FROM fees f JOIN students s ON s.id = f.student_id WHERE f.id = $1 AND s.active FOR UPDATE`, id)) ?? stop(404, 'That fee was not found.');
      const allowed = me.role === 'parent' ? f.parent_id === me.id : f.student_user_id === me.id;
      if (!allowed) stop(403, 'You can pay only your own fees.');
      const net = Math.max(0, f.amount - f.discount + f.fine);
      const { paid } = await db.one(`SELECT coalesce(sum(amount), 0)::int AS paid FROM payments WHERE fee_id = $1 AND NOT cancelled`, id);
      const amount = whole(b.amount ?? (net - paid), 'the amount');
      if (amount > net - paid) stop(400, `Only ₹${(net - paid).toLocaleString('en-IN')} is left on this fee.`);
      const method = b.method === 'Bank transfer' || b.method === 'NetBanking' ? 'Bank transfer' : 'UPI';
      const { receipt } = await db.one(`UPDATE schools SET last_receipt = last_receipt + 1 WHERE id = $1 RETURNING last_receipt AS receipt`, me.school_id);
      await db.rows(
        `INSERT INTO payments (school_id, fee_id, receipt, amount, method, taken_by) VALUES ($1, $2, $3, $4, $5, $6)`,
        me.school_id, id, receipt, amount, method, me.id);
      await notifyUsers(db, me.school_id, [f.parent_id, f.student_user_id], `Online payment receipt #${receipt}`, `Paid ₹${amount.toLocaleString('en-IN')} via ${method} for ${f.title}.`, 'Fee');
      return { receipt };
    })],
  // Receipts are never deleted, only marked cancelled.
  'payments/cancel': [['principal'], (me, b) =>
    asSchool(me.school_id, (db) => db.rows(`UPDATE payments SET cancelled = true WHERE id = $1`, whole(b.id, 'the receipt')).then(() => {}))],

  'leaves/apply': [['parent', 'student'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const s = me.role === 'student'
        ? await db.one(`SELECT id, name, class_id FROM students WHERE student_user_id = $1 AND active`, me.id)
        : await db.one(`SELECT id, name, class_id FROM students WHERE id = $1 AND parent_id = $2 AND active`, whole(b.student, 'the student'), me.id);
      if (!s) stop(403, 'Student not found for your login.');
      const fromDay = date(b.from_day, 'start date');
      const toDay = date(b.to_day, 'end date');
      if (toDay < fromDay) stop(400, 'End date cannot be before start date.');
      const reason = text(b.reason, 'the reason', 300);
      await db.rows(
        `INSERT INTO leaves (school_id, student_id, from_day, to_day, reason, by_user_id) VALUES ($1, $2, $3::date, $4::date, $5, $6)`,
        me.school_id, s.id, fromDay, toDay, reason, me.id);
      const staffIds = (await db.rows(
        `SELECT id FROM users WHERE active AND (role = 'principal' OR id = (SELECT teacher_id FROM classes WHERE id = $1))`, s.class_id)).map((u) => u.id);
      await notifyUsers(db, me.school_id, staffIds, `Leave request: ${s.name}`, `${fromDay} to ${toDay}: ${reason}`, 'Leave');
    })],
  'leaves/decide': [['principal', 'teacher'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const l = (await db.one(
        `SELECT l.id, l.student_id, s.class_id, s.name, s.parent_id, s.student_user_id
         FROM leaves l JOIN students s ON s.id = l.student_id WHERE l.id = $1`, whole(b.id, 'the leave request'))) ?? stop(404, 'Leave request not found.');
      await teachersClass(db, me, l.class_id);
      const status = pick(b.status, ['Approved', 'Rejected'], 'Approved or Rejected');
      await db.rows(`UPDATE leaves SET status = $2, reviewed_by = $3 WHERE id = $1`, l.id, status, me.id);
      await notifyUsers(db, me.school_id, [l.parent_id, l.student_user_id], `Leave ${status}`, `Leave for ${l.name} was ${status.toLowerCase()}.`, 'Leave');
    })],

  'certificates/request': [['parent', 'student'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const s = me.role === 'student'
        ? await db.one(`SELECT id, name FROM students WHERE student_user_id = $1 AND active`, me.id)
        : await db.one(`SELECT id, name FROM students WHERE id = $1 AND parent_id = $2 AND active`, whole(b.student, 'the student'), me.id);
      if (!s) stop(403, 'Student not found for your login.');
      const kind = pick(b.kind, ['Bonafide', 'TC'], 'Bonafide or TC');
      const reason = text(b.reason, 'the purpose', 250);
      await db.rows(
        `INSERT INTO certificates (school_id, student_id, kind, reason, by_user_id) VALUES ($1, $2, $3, $4, $5)`,
        me.school_id, s.id, kind, reason, me.id);
      const principals = (await db.rows(`SELECT id FROM users WHERE active AND role = 'principal'`)).map((u) => u.id);
      await notifyUsers(db, me.school_id, principals, `${kind} request: ${s.name}`, reason, 'Certificate');
    })],
  'certificates/decide': [['principal'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const k = (await db.one(
        `SELECT k.id, k.kind, k.status, s.name, s.parent_id, s.student_user_id
         FROM certificates k JOIN students s ON s.id = k.student_id WHERE k.id = $1 FOR UPDATE`, whole(b.id, 'the request'))) ?? stop(404, 'Request not found.');
      const status = pick(b.status, ['Issued', 'Rejected'], 'Issued or Rejected');
      let certNo = null;
      if (status === 'Issued') {
        certNo = (await db.one(`UPDATE schools SET last_cert = last_cert + 1 WHERE id = $1 RETURNING last_cert AS n`, me.school_id)).n;
      }
      await db.rows(`UPDATE certificates SET status = $2, cert_no = coalesce($3, cert_no), reviewed_by = $4 WHERE id = $1`, k.id, status, certNo, me.id);
      await notifyUsers(db, me.school_id, [k.parent_id, k.student_user_id], `${k.kind} ${status}`, `${k.kind} for ${k.name} is ${status.toLowerCase()}${certNo ? ' (#' + certNo + ')' : ''}.`, 'Certificate');
    })],

  'routes/add': [['principal'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const name = text(b.name, 'the route name', 50);
      const busNo = text(b.bus_no, 'the bus number', 25);
      const stops = typeof b.stops === 'string' ? b.stops.trim().slice(0, 300) : '';
      const driverId = b.driver ? whole(b.driver, 'the driver') : null;
      if (driverId) {
        const d = await db.one(`SELECT id FROM users WHERE id = $1 AND role = 'driver' AND active`, driverId);
        if (!d) stop(404, 'Driver not found.');
      }
      const r = await db.one(
        `INSERT INTO routes (school_id, name, bus_no, driver_id, stops) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (school_id, name) DO NOTHING RETURNING id`,
        me.school_id, name, busNo, driverId, stops);
      return r ?? stop(409, `Route ${name} already exists.`);
    })],
  'routes/driver': [['principal'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const r = (await db.one(`SELECT id FROM routes WHERE id = $1`, whole(b.id, 'the route'))) ?? stop(404, 'Route not found.');
      const driverId = b.driver ? whole(b.driver, 'the driver') : null;
      if (driverId) {
        const d = await db.one(`SELECT id FROM users WHERE id = $1 AND role = 'driver' AND active`, driverId);
        if (!d) stop(404, 'Driver not found.');
      }
      await db.rows(`UPDATE routes SET driver_id = $2 WHERE id = $1`, r.id, driverId);
    })],
  'routes/status': [['principal', 'driver'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const r = (await db.one(`SELECT id, name, bus_no, driver_id FROM routes WHERE id = $1`, whole(b.id, 'the route'))) ?? stop(404, 'Route not found.');
      if (me.role === 'driver' && r.driver_id !== me.id) stop(403, 'This is not your bus route.');
      const status = pick(b.status, ROUTE_STATES, 'bus status');
      const note = typeof b.note === 'string' ? b.note.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
      await db.rows(`UPDATE routes SET status = $2, note = $3, updated_at = now() WHERE id = $1`, r.id, status, note);
      const riders = (await db.rows(`SELECT id FROM students WHERE route_id = $1 AND active`, r.id)).map((s) => s.id);
      await notifyUsers(db, me.school_id, await studentTargets(db, riders), `Bus ${r.bus_no}: ${status}`, `${r.name}${note ? ' — ' + note : ''}`, 'Bus');
    })],

  'books/add': [['principal', 'librarian'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const title = text(b.title, 'book title', 100);
      const author = text(b.author, 'author name', 80);
      const isbn = typeof b.isbn === 'string' ? b.isbn.trim().slice(0, 30) : '';
      const copies = whole(b.copies ?? 1, 'number of copies', 1, 500);
      await db.rows(`INSERT INTO books (school_id, title, author, isbn, copies) VALUES ($1, $2, $3, $4, $5)`, me.school_id, title, author, isbn, copies);
    })],
  'books/issue': [['principal', 'librarian'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const book = (await db.one(`SELECT id, title, copies FROM books WHERE id = $1 FOR UPDATE`, whole(b.book, 'the book'))) ?? stop(404, 'Book not found.');
      const { out_count } = await db.one(`SELECT count(*)::int AS out_count FROM book_issues WHERE book_id = $1 AND returned_on IS NULL`, book.id);
      if (out_count >= book.copies) stop(409, `All copies of ${book.title} are issued right now.`);
      const student = (await db.one(`SELECT id, parent_id, student_user_id FROM students WHERE id = $1 AND active`, whole(b.student, 'the student'))) ?? stop(404, 'Student not found.');
      const dueOn = date(b.due_on, 'due date');
      await db.rows(
        `INSERT INTO book_issues (school_id, book_id, student_id, issued_on, due_on, issued_by) VALUES ($1, $2, $3, $4::date, $5::date, $6)`,
        me.school_id, book.id, student.id, today(), dueOn, me.id);
      await notifyUsers(db, me.school_id, [student.parent_id, student.student_user_id], `Book issued: ${book.title}`, `Return by ${dueOn}.`, 'Library');
    })],
  'books/return': [['principal', 'librarian'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const row = (await db.one(`SELECT id, returned_on FROM book_issues WHERE id = $1`, whole(b.id, 'the issue record'))) ?? stop(404, 'Issue record not found.');
      if (row.returned_on) stop(409, 'Already marked returned.');
      await db.rows(`UPDATE book_issues SET returned_on = $2::date WHERE id = $1`, row.id, today());
    })],

  'notifications/read': [['principal', 'teacher', 'accountant', 'parent', 'student', 'driver', 'librarian'], (me, b) =>
    asSchool(me.school_id, (db) =>
      b.id
        ? db.rows(`UPDATE notifications SET read = true WHERE id = $1 AND user_id = $2`, whole(b.id, 'notification'), me.id).then(() => {})
        : db.rows(`UPDATE notifications SET read = true WHERE user_id = $1 AND NOT read`, me.id).then(() => {}))],
};

async function resetLogin(db, u) {
  const password = firstPassword();
  await db.rows(`UPDATE users SET password_hash = $2, must_change = true WHERE id = $1`, u.id, await hashPassword(password));
  await db.rows(`DELETE FROM sessions WHERE user_id = $1`, u.id);
  return { logins: [{ name: u.name, login: u.login, password }] };
}

/* ---------- signing in ---------- */
const DUMMY = hashPassword('nobody');
async function signIn(b, ip) {
  const login = loginName(b.login);
  const password = typeof b.password === 'string' ? b.password.slice(0, 200) : '';
  const keys = [`login:${login}`, `ip:${ip}`];
  const u = await asSystem(async (db) => {
    // One try at a time per login, so the count below is always right.
    await db.rows(`SELECT pg_advisory_xact_lock(727003, hashtext($1))`, login);
    await db.rows(`DELETE FROM login_tries WHERE at < now() - interval '15 minutes'`);
    const { a, b: c } = await db.one(
      `SELECT count(*) FILTER (WHERE key = $1)::int AS a, count(*) FILTER (WHERE key = $2)::int AS b FROM login_tries`, ...keys);
    if (a >= 8 || c >= 60) stop(429, 'Too many tries. Wait 15 minutes, then try again.');
    // Counted before the password check, so many tries at once cannot slip past the limit.
    await db.rows(`INSERT INTO login_tries (key) VALUES ($1), ($2)`, ...keys);
    return db.one(
      `SELECT u.id, u.password_hash, u.active, s.active AS school_on FROM users u LEFT JOIN schools s ON s.id = u.school_id WHERE u.login = $1`, login);
  });
  const ok = await checkPassword(password, u?.password_hash ?? (await DUMMY));
  if (!u || !ok || !u.active) stop(401, 'That login or password is not right.');
  if (u.school_on === false) stop(403, 'This school is paused. Ask the school office.');
  return asSystem(async (db) => {
    await db.rows(`DELETE FROM login_tries WHERE key = $1`, keys[0]);
    return startSession(db, u.id);
  });
}

const needsSetup = () => asSystem(async (db) => !(await db.one(`SELECT 1 FROM users WHERE role = 'owner' LIMIT 1`)));

async function firstOwner(b, local) {
  const key = process.env.SETUP_KEY;
  if (!key && !local) stop(403, 'Set SETUP_KEY on the server first.');
  if (key && !sameText(String(b.key ?? ''), key)) stop(403, 'That setup key is not right.');
  const name = text(b.name, 'your name'), login = loginName(b.login), hash = await hashPassword(goodPassword(b.password));
  return asSystem(async (db) => {
    await db.rows('SELECT pg_advisory_xact_lock(727002)');
    if (await db.one(`SELECT 1 FROM users WHERE role = 'owner' LIMIT 1`)) stop(409, 'The owner account is already made. Sign in.');
    const u = await db.one(
      `INSERT INTO users (role, name, login, password_hash, must_change) VALUES ('owner', $1, $2, $3, false) RETURNING id`, name, login, hash);
    return startSession(db, u.id);
  });
}

async function changePassword(me, b, token) {
  const u = await asSystem((db) => db.one(`SELECT password_hash FROM users WHERE id = $1`, me.id));
  if (!(await checkPassword(String(b.old ?? '').slice(0, 200), u.password_hash))) stop(400, 'Your current password is not right.');
  if (b.old === b.password) stop(400, 'Choose a new password.');
  const hash = await hashPassword(goodPassword(b.password));
  await asSystem(async (db) => {
    await db.rows(`UPDATE users SET password_hash = $2, must_change = false WHERE id = $1`, me.id, hash);
    await db.rows(`DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2`, me.id, sha(token));
  });
}

async function requestOtp(b, ip) {
  const login = loginName(b.login);
  const keys = [`otp:${login}`, `ip:${ip}`];
  const info = await asSystem(async (db) => {
    await db.rows(`SELECT pg_advisory_xact_lock(727004, hashtext($1))`, login);
    await db.rows(`DELETE FROM login_tries WHERE at < now() - interval '15 minutes'`);
    const { a, b: c } = await db.one(
      `SELECT count(*) FILTER (WHERE key = $1)::int AS a, count(*) FILTER (WHERE key = $2)::int AS b FROM login_tries`, ...keys);
    if (a >= 5 || c >= 40) stop(429, 'Too many OTP requests. Wait 15 minutes.');
    await db.rows(`INSERT INTO login_tries (key) VALUES ($1), ($2)`, ...keys);
    const u = await db.one(
      `SELECT u.id, u.school_id, u.name, u.login, u.active, s.active AS school_on FROM users u LEFT JOIN schools s ON s.id = u.school_id WHERE u.login = $1`, login);
    if (!u || !u.active || u.school_on === false) return null;
    const code = String(crypto.randomInt(100000, 999999));
    await db.rows(
      `INSERT INTO password_otps (login, code_hash, expires_at, tries) VALUES ($1, $2, now() + interval '10 minutes', 0)
       ON CONFLICT (login) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, tries = 0, created_at = now()`,
      login, sha(code));
    return { ...u, code };
  });
  let delivered = false;
  if (info && process.env.OTP_WEBHOOK_URL) {
    try {
      const r = await fetch(process.env.OTP_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: info.login, name: info.name, code: info.code }),
      });
      delivered = r.ok;
    } catch {}
  }
  return {
    requested: true,
    delivered,
    message: delivered
      ? 'A 6-digit OTP has been sent to your registered contact.'
      : 'OTP generated. Ask your school office or configure OTP_WEBHOOK_URL for automated SMS/Email delivery.',
  };
}

async function verifyOtp(b) {
  const login = loginName(b.login);
  const code = text(b.code, 'the 6-digit OTP', 10);
  const newPass = goodPassword(b.password);
  const hash = await hashPassword(newPass);
  return asSystem(async (db) => {
    await db.rows(`SELECT pg_advisory_xact_lock(727004, hashtext($1))`, login);
    const row = await db.one(`SELECT code_hash, expires_at, tries FROM password_otps WHERE login = $1`, login);
    if (!row || new Date(row.expires_at) < new Date()) stop(400, 'OTP expired or not requested. Request a new OTP.');
    if (row.tries >= 5) stop(429, 'Too many wrong OTP tries. Request a new OTP.');
    if (!sameText(sha(code), row.code_hash)) {
      await db.rows(`UPDATE password_otps SET tries = tries + 1 WHERE login = $1`, login);
      stop(401, 'Invalid OTP code.');
    }
    const u = await db.one(`SELECT u.id, u.active, s.active AS school_on FROM users u LEFT JOIN schools s ON s.id = u.school_id WHERE u.login = $1`, login);
    if (!u || !u.active || u.school_on === false) stop(403, 'Account is inactive.');
    await db.rows(`UPDATE users SET password_hash = $2, must_change = false WHERE id = $1`, u.id, hash);
    await db.rows(`DELETE FROM sessions WHERE user_id = $1`, u.id);
    await db.rows(`DELETE FROM password_otps WHERE login = $1`, login);
    return startSession(db, u.id);
  });
}

/* ---------- entry point: returns { data, token } ---------- */
export async function handle({ method, path, body, token, ip = 'unknown', local = false }) {
  if (method === 'POST' && path === 'login') return { data: {}, token: await signIn(body, ip) };
  if (method === 'POST' && path === 'setup') return { data: {}, token: await firstOwner(body, local) };
  if (method === 'POST' && path === 'otp/request') return { data: await requestOtp(body, ip) };
  if (method === 'POST' && path === 'otp/verify') return { data: {}, token: await verifyOtp(body) };
  const me = await whoIs(token);
  if (method === 'POST' && path === 'logout') {
    if (token) await asSystem((db) => db.rows(`DELETE FROM sessions WHERE token_hash = $1`, sha(token)));
    return { data: {}, token: '' };
  }
  if (method === 'GET' && path === 'state') {
    if (!me) return { data: { me: null, setup: await needsSetup(), needsKey: Boolean(process.env.SETUP_KEY) || !local } };
    const who = { name: me.name, role: me.role, school: me.school, mustChange: me.must_change };
    if (me.school_on === false) return { data: { me: { ...who, paused: true } } };
    if (me.must_change) return { data: { me: who } };
    return { data: { me: who, today: today(), ...(await VIEWS[me.role](me)) } };
  }
  if (method !== 'POST') stop(404, 'Not found.');
  if (!me) stop(401, 'Sign in again.');
  if (me.school_on === false) stop(403, 'This school is paused.');
  if (path === 'password') return { data: (await changePassword(me, body, token)) ?? {} };
  if (me.must_change) stop(403, 'Choose your own password first.');
  if (!Object.hasOwn(ACTIONS, path)) stop(404, 'Not found.');
  const [roles, run] = ACTIONS[path];
  if (!roles.includes(me.role)) stop(403, 'Your login cannot do this.');
  return { data: (await run(me, body)) ?? {} };
}
