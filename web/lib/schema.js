// Each entry runs once, in order. To change the database later, add a new entry
// at the end; never edit one that has already run.
//
// Every table that belongs to a school carries school_id, and row level security
// makes the database itself refuse rows of any other school.
const TENANT = ['classes', 'students', 'attendance', 'fees', 'payments', 'notices', 'access_log'];

export const MIGRATIONS = [
  `
  CREATE TABLE schools (
    id serial PRIMARY KEY,
    name text NOT NULL,
    city text NOT NULL,
    plan text NOT NULL CHECK (plan IN ('Basic','Standard','Full')),
    active boolean NOT NULL DEFAULT true,
    paid_month text,
    access text NOT NULL DEFAULT 'none' CHECK (access IN ('none','asked','yes','no')),
    last_receipt integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE users (
    id serial PRIMARY KEY,
    school_id integer REFERENCES schools(id),
    role text NOT NULL CHECK (role IN ('owner','principal','teacher','accountant','parent')),
    name text NOT NULL,
    login text NOT NULL UNIQUE,
    password_hash text NOT NULL,
    must_change boolean NOT NULL DEFAULT true,
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((role = 'owner') = (school_id IS NULL)),
    UNIQUE (school_id, id)
  );
  CREATE TABLE sessions (
    token_hash text PRIMARY KEY,
    user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
  );
  CREATE TABLE login_tries (key text NOT NULL, at timestamptz NOT NULL DEFAULT now());
  CREATE INDEX ON login_tries (key, at);

  CREATE TABLE classes (
    id serial PRIMARY KEY,
    school_id integer NOT NULL REFERENCES schools(id),
    name text NOT NULL,
    teacher_id integer,
    UNIQUE (school_id, name),
    UNIQUE (school_id, id),
    FOREIGN KEY (school_id, teacher_id) REFERENCES users(school_id, id)
  );
  CREATE TABLE students (
    id serial PRIMARY KEY,
    school_id integer NOT NULL REFERENCES schools(id),
    class_id integer NOT NULL,
    parent_id integer,
    name text NOT NULL,
    roll integer NOT NULL,
    active boolean NOT NULL DEFAULT true,
    UNIQUE (school_id, id),
    FOREIGN KEY (school_id, class_id) REFERENCES classes(school_id, id),
    FOREIGN KEY (school_id, parent_id) REFERENCES users(school_id, id)
  );
  CREATE UNIQUE INDEX students_roll ON students (class_id, roll) WHERE active;
  CREATE INDEX ON students (parent_id);
  CREATE TABLE attendance (
    school_id integer NOT NULL REFERENCES schools(id),
    student_id integer NOT NULL,
    class_id integer NOT NULL,
    day date NOT NULL,
    present boolean NOT NULL,
    marked_by integer NOT NULL REFERENCES users(id),
    marked_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (student_id, day),
    FOREIGN KEY (school_id, student_id) REFERENCES students(school_id, id),
    FOREIGN KEY (school_id, class_id) REFERENCES classes(school_id, id)
  );
  CREATE INDEX ON attendance (class_id, day);
  CREATE TABLE fees (
    id serial PRIMARY KEY,
    school_id integer NOT NULL REFERENCES schools(id),
    student_id integer NOT NULL,
    title text NOT NULL,
    amount integer NOT NULL CHECK (amount > 0),
    due_on date NOT NULL,
    UNIQUE (school_id, id),
    UNIQUE (student_id, title),
    FOREIGN KEY (school_id, student_id) REFERENCES students(school_id, id)
  );
  CREATE TABLE payments (
    id serial PRIMARY KEY,
    school_id integer NOT NULL REFERENCES schools(id),
    fee_id integer NOT NULL,
    receipt integer NOT NULL,
    amount integer NOT NULL CHECK (amount > 0),
    method text NOT NULL CHECK (method IN ('Cash','UPI','Cheque','Bank transfer')),
    taken_by integer NOT NULL REFERENCES users(id),
    paid_at timestamptz NOT NULL DEFAULT now(),
    cancelled boolean NOT NULL DEFAULT false,
    UNIQUE (school_id, receipt),
    FOREIGN KEY (school_id, fee_id) REFERENCES fees(school_id, id)
  );
  CREATE INDEX ON payments (fee_id);
  CREATE TABLE notices (
    id serial PRIMARY KEY,
    school_id integer NOT NULL REFERENCES schools(id),
    class_id integer,
    kind text NOT NULL CHECK (kind IN ('Notice','Homework')),
    body text NOT NULL,
    by_id integer NOT NULL REFERENCES users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (school_id, class_id) REFERENCES classes(school_id, id)
  );
  CREATE TABLE access_log (
    id serial PRIMARY KEY,
    school_id integer NOT NULL REFERENCES schools(id),
    user_id integer NOT NULL REFERENCES users(id),
    at timestamptz NOT NULL DEFAULT now()
  );

  DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ghanti_school') THEN CREATE ROLE ghanti_school NOLOGIN; END IF;
  END $$;
  DO $$ BEGIN EXECUTE format('GRANT ghanti_school TO %I', current_user); END $$;
  GRANT USAGE ON SCHEMA public TO ghanti_school;
  GRANT SELECT, INSERT, UPDATE ON ${TENANT.join(', ')}, users TO ghanti_school;
  GRANT SELECT, UPDATE ON schools TO ghanti_school;
  GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO ghanti_school;

  ${TENANT.map(
    (t) => `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;
  CREATE POLICY own_school ON ${t} TO ghanti_school
    USING (school_id = nullif(current_setting('app.school', true), '')::int)
    WITH CHECK (school_id = nullif(current_setting('app.school', true), '')::int);`,
  ).join('\n  ')}
  ALTER TABLE users ENABLE ROW LEVEL SECURITY;
  CREATE POLICY own_school ON users TO ghanti_school
    USING (school_id = nullif(current_setting('app.school', true), '')::int)
    WITH CHECK (school_id = nullif(current_setting('app.school', true), '')::int);
  ALTER TABLE schools ENABLE ROW LEVEL SECURITY;
  CREATE POLICY own_school ON schools TO ghanti_school
    USING (id = nullif(current_setting('app.school', true), '')::int)
    WITH CHECK (id = nullif(current_setting('app.school', true), '')::int);
  `,
];
