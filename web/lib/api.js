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
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const month = () => today().slice(0, 7);

/* ---------- shared steps ---------- */
export const PLANS = { Basic: 10, Standard: 15, Full: 20 }; // rupees per student per month
const SESSION_DAYS = 30;
const MANAGERS = ['principal', 'accountant'];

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
const teachersClass = async (db, me, id) => {
  const c = await classIn(db, id);
  if (me.role === 'teacher' && c.teacher_id !== me.id) stop(403, 'This is not your class.');
  return c;
};

/* ---------- what each person sees ---------- */
const PAID = `coalesce((SELECT sum(p.amount) FROM payments p WHERE p.fee_id = f.id AND NOT p.cancelled), 0)::int`;
const noticesFor = (db, where, ...v) =>
  db.rows(
    `SELECT n.id, n.kind, n.body, c.name AS class, u.name AS by, to_char(n.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day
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
      ...(await db.one(
        `SELECT access, (SELECT to_char(max(at) AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') FROM access_log) AS last_look FROM schools`)),
      staff: await db.rows(
        `SELECT id, name, login, role, active FROM users WHERE role IN ('teacher', 'accountant') ORDER BY active DESC, name`),
      notices: await noticesFor(db, 'true'),
    })),

  accountant: (me) => asSchool(me.school_id, office),

  teacher: (me) =>
    asSchool(me.school_id, async (db) => {
      const classes = await db.rows(`SELECT id, name FROM classes WHERE teacher_id = $1 ORDER BY name`, me.id);
      const ids = classes.map((c) => c.id);
      return {
        classes,
        students: await db.rows(
          `SELECT s.id, s.name, s.roll, s.class_id, a.present FROM students s
           LEFT JOIN attendance a ON a.student_id = s.id AND a.day = $2::date
           WHERE s.active AND s.class_id = ANY($1::int[]) ORDER BY s.roll`, ids, today()),
        notices: await noticesFor(db, 'n.class_id IS NULL OR n.class_id = ANY($1::int[])', ids),
      };
    }),

  parent: (me) =>
    asSchool(me.school_id, async (db) => {
      const children = await db.rows(
        `SELECT s.id, s.name, s.roll, s.class_id, c.name AS class,
          (SELECT present FROM attendance a WHERE a.student_id = s.id AND a.day = $2::date) AS present,
          (SELECT count(*)::int FROM attendance a WHERE a.student_id = s.id AND a.day >= $3::date) AS days,
          (SELECT count(*)::int FROM attendance a WHERE a.student_id = s.id AND a.day >= $3::date AND a.present) AS came
         FROM students s JOIN classes c ON c.id = s.class_id
         WHERE s.parent_id = $1 AND s.active ORDER BY s.name`, me.id, today(), month() + '-01');
      const kids = children.map((c) => c.id);
      return {
        children,
        fees: await db.rows(
          `SELECT f.id, f.student_id, f.title, f.amount, f.due_on::text, ${PAID} AS paid FROM fees f
           WHERE f.student_id = ANY($1::int[]) ORDER BY f.due_on DESC, f.id DESC`, kids),
        payments: await db.rows(
          `SELECT p.receipt, p.amount, p.method, f.title, f.student_id, to_char(p.paid_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day
           FROM payments p JOIN fees f ON f.id = p.fee_id
           WHERE NOT p.cancelled AND f.student_id = ANY($1::int[]) ORDER BY p.id DESC LIMIT 40`, kids),
        notices: await noticesFor(db, 'n.class_id IS NULL OR n.class_id = ANY($1::int[])', children.map((c) => c.class_id)),
      };
    }),
};

// The principal and the accountant share this. The accountant gets nothing about attendance.
async function office(db) {
  return {
    classes: await db.rows(
      `SELECT c.id, c.name, c.teacher_id,
        (SELECT count(*)::int FROM students s WHERE s.class_id = c.id AND s.active) AS students,
        (SELECT count(*)::int FROM attendance a WHERE a.class_id = c.id AND a.day = $1::date) AS marked,
        (SELECT count(*)::int FROM attendance a WHERE a.class_id = c.id AND a.day = $1::date AND NOT a.present) AS absent,
        coalesce((SELECT sum(f.amount) FROM fees f JOIN students s ON s.id = f.student_id WHERE s.class_id = c.id AND s.active), 0)::int AS asked,
        coalesce((SELECT sum(p.amount) FROM payments p JOIN fees f ON f.id = p.fee_id JOIN students s ON s.id = f.student_id
          WHERE s.class_id = c.id AND s.active AND NOT p.cancelled), 0)::int AS got
       FROM classes c ORDER BY c.name`, today()),
    students: await db.rows(
      `SELECT s.id, s.name, s.roll, s.class_id, u.id AS parent_id, u.name AS parent, u.login AS phone
       FROM students s LEFT JOIN users u ON u.id = s.parent_id WHERE s.active ORDER BY s.class_id, s.roll`),
    dues: await db.rows(
      `SELECT * FROM (SELECT f.id, f.student_id, s.name, c.name AS class, f.title, f.amount, f.due_on::text, ${PAID} AS paid
         FROM fees f JOIN students s ON s.id = f.student_id JOIN classes c ON c.id = s.class_id WHERE s.active) d
       WHERE paid < amount ORDER BY due_on, class, name`),
    payments: await db.rows(
      `SELECT p.id, p.receipt, p.amount, p.method, p.cancelled, s.name, f.title, u.name AS by,
        to_char(p.paid_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day
       FROM payments p JOIN fees f ON f.id = p.fee_id JOIN students s ON s.id = f.student_id JOIN users u ON u.id = p.taken_by
       ORDER BY p.id DESC LIMIT 30`),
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
  'staff/add': [['principal'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const role = pick(b.role, ['teacher', 'accountant'], 'teacher or accountant');
      return { logins: [shown(await makeLogin(db, me.school_id, role, text(b.name, 'the name'), loginName(b.login)))] };
    })],
  'staff/on': [['principal'], (me, b) =>
    asSchool(me.school_id, (db) =>
      db.rows(`UPDATE users SET active = $2 WHERE id = $1 AND role IN ('teacher', 'accountant')`, whole(b.id, 'the person'), flag(b.value)).then(() => {}))],
  'users/reset': [['principal'], async (me, b) => {
    const u = await asSchool(me.school_id, (db) =>
      db.one(`SELECT id, name, login FROM users WHERE id = $1 AND role IN ('teacher', 'accountant', 'parent')`, whole(b.id, 'the person')));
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
    })],
  notices: [['principal', 'teacher'], (me, b) =>
    asSchool(me.school_id, async (db) => {
      const c = b.class ? await teachersClass(db, me, b.class) : null;
      if (!c && me.role === 'teacher') stop(400, 'Choose a class.');
      await db.rows(
        `INSERT INTO notices (school_id, class_id, kind, body, by_id) VALUES ($1, $2, $3, $4, $5)`,
        me.school_id, c?.id ?? null, me.role === 'teacher' ? pick(b.kind, ['Homework', 'Notice'], 'homework or notice') : 'Notice', text(b.body, 'the message', 1000), me.id);
    })],

  'fees/add': [MANAGERS, (me, b) =>
    asSchool(me.school_id, async (db) => {
      const c = b.class ? await classIn(db, b.class) : null;
      const done = await db.rows(
        `INSERT INTO fees (school_id, student_id, title, amount, due_on)
         SELECT $1, id, $2, $3::int, $4::date FROM students WHERE active AND ($5::int IS NULL OR class_id = $5::int)
         ON CONFLICT (student_id, title) DO NOTHING RETURNING id`,
        me.school_id, text(b.title, 'the fee’s name', 40), whole(b.amount, 'the amount', 1, 10000000), date(b.due_on, 'the last date'), c?.id ?? null);
      return done.length ? { added: done.length } : stop(409, 'No student needed this fee. They may already have one with this name.');
    })],
  'payments/add': [MANAGERS, (me, b) =>
    asSchool(me.school_id, async (db) => {
      const id = whole(b.fee, 'the fee');
      // Locking the fee stops two people from recording the same money at once.
      const f = (await db.one(`SELECT amount FROM fees WHERE id = $1 FOR UPDATE`, id)) ?? stop(404, 'That fee was not found.');
      const { paid } = await db.one(`SELECT coalesce(sum(amount), 0)::int AS paid FROM payments WHERE fee_id = $1 AND NOT cancelled`, id);
      const amount = whole(b.amount, 'the amount');
      if (amount > f.amount - paid) stop(400, `Only ₹${(f.amount - paid).toLocaleString('en-IN')} is left on this fee.`);
      const { receipt } = await db.one(`UPDATE schools SET last_receipt = last_receipt + 1 WHERE id = $1 RETURNING last_receipt AS receipt`, me.school_id);
      await db.rows(
        `INSERT INTO payments (school_id, fee_id, receipt, amount, method, taken_by) VALUES ($1, $2, $3, $4, $5, $6)`,
        me.school_id, id, receipt, amount, pick(b.method, ['Cash', 'UPI', 'Cheque', 'Bank transfer'], 'how it was paid'), me.id);
      return { receipt };
    })],
  // Receipts are never deleted, only marked cancelled.
  'payments/cancel': [['principal'], (me, b) =>
    asSchool(me.school_id, (db) => db.rows(`UPDATE payments SET cancelled = true WHERE id = $1`, whole(b.id, 'the receipt')).then(() => {}))],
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

/* ---------- entry point: returns { data, token } ---------- */
export async function handle({ method, path, body, token, ip = 'unknown', local = false }) {
  if (method === 'POST' && path === 'login') return { data: {}, token: await signIn(body, ip) };
  if (method === 'POST' && path === 'setup') return { data: {}, token: await firstOwner(body, local) };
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
