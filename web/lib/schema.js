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
  (() => {
    const TENANT_V2 = [
      'routes',
      'timetable',
      'subject_attendance',
      'exams',
      'exam_marks',
      'leaves',
      'certificates',
      'books',
      'book_issues',
      'notifications',
    ];
    return `
    DO $$ DECLARE r record; BEGIN
      FOR r IN SELECT conname FROM pg_constraint WHERE conrelid = 'users'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%role%' LOOP
        EXECUTE format('ALTER TABLE users DROP CONSTRAINT %I', r.conname);
      END LOOP;
    END $$;
    ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('owner','principal','teacher','accountant','parent','student','driver','librarian'));

    ALTER TABLE schools ADD COLUMN last_cert integer NOT NULL DEFAULT 0;

    CREATE TABLE routes (
      id serial PRIMARY KEY,
      school_id integer NOT NULL REFERENCES schools(id),
      name text NOT NULL,
      bus_no text NOT NULL,
      driver_id integer,
      stops text NOT NULL DEFAULT '',
      status text NOT NULL DEFAULT 'Parked' CHECK (status IN ('Parked','On route','Reached school','Completed')),
      note text NOT NULL DEFAULT '',
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (school_id, name),
      UNIQUE (school_id, id),
      FOREIGN KEY (school_id, driver_id) REFERENCES users(school_id, id)
    );

    ALTER TABLE students ADD COLUMN student_user_id integer;
    ALTER TABLE students ADD COLUMN route_id integer;
    ALTER TABLE students ADD COLUMN stop_name text NOT NULL DEFAULT '';
    ALTER TABLE students ADD FOREIGN KEY (school_id, student_user_id) REFERENCES users(school_id, id);
    ALTER TABLE students ADD FOREIGN KEY (school_id, route_id) REFERENCES routes(school_id, id);
    CREATE UNIQUE INDEX students_user_unique ON students (student_user_id) WHERE student_user_id IS NOT NULL;
    CREATE INDEX ON students (route_id);

    CREATE TABLE timetable (
      id serial PRIMARY KEY,
      school_id integer NOT NULL REFERENCES schools(id),
      class_id integer NOT NULL,
      day_of_week text NOT NULL CHECK (day_of_week IN ('Mon','Tue','Wed','Thu','Fri','Sat')),
      period_no integer NOT NULL CHECK (period_no BETWEEN 1 AND 12),
      start_time text NOT NULL,
      end_time text NOT NULL,
      subject text NOT NULL,
      teacher_id integer,
      UNIQUE (class_id, day_of_week, period_no),
      FOREIGN KEY (school_id, class_id) REFERENCES classes(school_id, id),
      FOREIGN KEY (school_id, teacher_id) REFERENCES users(school_id, id)
    );

    CREATE TABLE subject_attendance (
      school_id integer NOT NULL REFERENCES schools(id),
      student_id integer NOT NULL,
      class_id integer NOT NULL,
      day date NOT NULL,
      subject text NOT NULL,
      period_no integer NOT NULL CHECK (period_no BETWEEN 1 AND 12),
      present boolean NOT NULL,
      marked_by integer NOT NULL REFERENCES users(id),
      marked_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (student_id, day, subject, period_no),
      FOREIGN KEY (school_id, student_id) REFERENCES students(school_id, id),
      FOREIGN KEY (school_id, class_id) REFERENCES classes(school_id, id)
    );
    CREATE INDEX ON subject_attendance (class_id, day);

    CREATE TABLE exams (
      id serial PRIMARY KEY,
      school_id integer NOT NULL REFERENCES schools(id),
      class_id integer NOT NULL,
      title text NOT NULL,
      exam_date date NOT NULL,
      max_marks integer NOT NULL DEFAULT 100 CHECK (max_marks > 0),
      created_by integer NOT NULL REFERENCES users(id),
      UNIQUE (school_id, id),
      UNIQUE (class_id, title),
      FOREIGN KEY (school_id, class_id) REFERENCES classes(school_id, id)
    );

    CREATE TABLE exam_marks (
      id serial PRIMARY KEY,
      school_id integer NOT NULL REFERENCES schools(id),
      exam_id integer NOT NULL,
      student_id integer NOT NULL,
      subject text NOT NULL,
      marks integer NOT NULL CHECK (marks >= 0),
      max_marks integer NOT NULL CHECK (max_marks > 0),
      entered_by integer NOT NULL REFERENCES users(id),
      UNIQUE (exam_id, student_id, subject),
      FOREIGN KEY (school_id, exam_id) REFERENCES exams(school_id, id) ON DELETE CASCADE,
      FOREIGN KEY (school_id, student_id) REFERENCES students(school_id, id)
    );

    CREATE TABLE leaves (
      id serial PRIMARY KEY,
      school_id integer NOT NULL REFERENCES schools(id),
      student_id integer NOT NULL,
      from_day date NOT NULL,
      to_day date NOT NULL,
      reason text NOT NULL,
      status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Approved','Rejected')),
      by_user_id integer NOT NULL REFERENCES users(id),
      reviewed_by integer REFERENCES users(id),
      created_at timestamptz NOT NULL DEFAULT now(),
      FOREIGN KEY (school_id, student_id) REFERENCES students(school_id, id)
    );

    CREATE TABLE certificates (
      id serial PRIMARY KEY,
      school_id integer NOT NULL REFERENCES schools(id),
      student_id integer NOT NULL,
      kind text NOT NULL CHECK (kind IN ('Bonafide','TC')),
      reason text NOT NULL,
      status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Issued','Rejected')),
      cert_no integer,
      by_user_id integer NOT NULL REFERENCES users(id),
      reviewed_by integer REFERENCES users(id),
      created_at timestamptz NOT NULL DEFAULT now(),
      FOREIGN KEY (school_id, student_id) REFERENCES students(school_id, id)
    );

    CREATE TABLE books (
      id serial PRIMARY KEY,
      school_id integer NOT NULL REFERENCES schools(id),
      title text NOT NULL,
      author text NOT NULL,
      isbn text NOT NULL DEFAULT '',
      copies integer NOT NULL DEFAULT 1 CHECK (copies >= 0),
      UNIQUE (school_id, id)
    );

    CREATE TABLE book_issues (
      id serial PRIMARY KEY,
      school_id integer NOT NULL REFERENCES schools(id),
      book_id integer NOT NULL,
      student_id integer NOT NULL,
      issued_on date NOT NULL,
      due_on date NOT NULL,
      returned_on date,
      issued_by integer NOT NULL REFERENCES users(id),
      FOREIGN KEY (school_id, book_id) REFERENCES books(school_id, id),
      FOREIGN KEY (school_id, student_id) REFERENCES students(school_id, id)
    );
    CREATE INDEX ON book_issues (student_id, returned_on);

    CREATE TABLE notifications (
      id serial PRIMARY KEY,
      school_id integer NOT NULL REFERENCES schools(id),
      user_id integer NOT NULL,
      title text NOT NULL,
      body text NOT NULL,
      kind text NOT NULL DEFAULT 'Info',
      read boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(),
      FOREIGN KEY (school_id, user_id) REFERENCES users(school_id, id)
    );
    CREATE INDEX ON notifications (user_id, id DESC);

    GRANT SELECT, INSERT, UPDATE, DELETE ON ${TENANT_V2.join(', ')} TO ghanti_school;
    GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO ghanti_school;

    ${TENANT_V2.map(
      (t) => `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;
    CREATE POLICY own_school ON ${t} TO ghanti_school
      USING (school_id = nullif(current_setting('app.school', true), '')::int)
      WITH CHECK (school_id = nullif(current_setting('app.school', true), '')::int);`,
    ).join('\n    ')}
    `;
  })(),
  (() => {
    const TENANT_V3 = ['staff_attendance', 'salary_slips', 'enquiries'];
    return `
    ALTER TABLE schools
      ADD COLUMN address text NOT NULL DEFAULT '',
      ADD COLUMN phone text NOT NULL DEFAULT '',
      ADD COLUMN logo_url text NOT NULL DEFAULT '',
      ADD COLUMN signature_url text NOT NULL DEFAULT '';

    ALTER TABLE students
      ADD COLUMN photo_url text NOT NULL DEFAULT '',
      ADD COLUMN admission_no text NOT NULL DEFAULT '',
      ADD COLUMN dob date,
      ADD COLUMN blood_group text NOT NULL DEFAULT '',
      ADD COLUMN address text NOT NULL DEFAULT '';

    ALTER TABLE notices
      ADD COLUMN attachment_name text NOT NULL DEFAULT '',
      ADD COLUMN attachment_data text NOT NULL DEFAULT '';

    ALTER TABLE fees
      ADD COLUMN discount integer NOT NULL DEFAULT 0 CHECK (discount >= 0),
      ADD COLUMN fine integer NOT NULL DEFAULT 0 CHECK (fine >= 0);

    CREATE TABLE staff_attendance (
      school_id integer NOT NULL REFERENCES schools(id),
      user_id integer NOT NULL,
      day date NOT NULL,
      status text NOT NULL CHECK (status IN ('Present','Absent','Half-day','Leave')),
      marked_by integer NOT NULL REFERENCES users(id),
      marked_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, day),
      FOREIGN KEY (school_id, user_id) REFERENCES users(school_id, id)
    );
    CREATE INDEX ON staff_attendance (school_id, day);

    CREATE TABLE salary_slips (
      id serial PRIMARY KEY,
      school_id integer NOT NULL REFERENCES schools(id),
      user_id integer NOT NULL,
      month text NOT NULL,
      basic integer NOT NULL CHECK (basic >= 0),
      bonus integer NOT NULL DEFAULT 0 CHECK (bonus >= 0),
      deduction integer NOT NULL DEFAULT 0 CHECK (deduction >= 0),
      net integer NOT NULL CHECK (net >= 0),
      paid_on date NOT NULL,
      method text NOT NULL CHECK (method IN ('Cash','UPI','Cheque','Bank transfer')),
      created_by integer NOT NULL REFERENCES users(id),
      UNIQUE (user_id, month),
      FOREIGN KEY (school_id, user_id) REFERENCES users(school_id, id)
    );

    CREATE TABLE enquiries (
      id serial PRIMARY KEY,
      school_id integer NOT NULL REFERENCES schools(id),
      student_name text NOT NULL,
      applying_class text NOT NULL,
      parent_name text NOT NULL,
      phone text NOT NULL,
      notes text NOT NULL DEFAULT '',
      status text NOT NULL DEFAULT 'New' CHECK (status IN ('New','Contacted','Visited','Admitted','Closed')),
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE password_otps (
      login text PRIMARY KEY,
      code_hash text NOT NULL,
      expires_at timestamptz NOT NULL,
      tries integer NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    GRANT SELECT, INSERT, UPDATE, DELETE ON ${TENANT_V3.join(', ')} TO ghanti_school;
    GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO ghanti_school;

    ${TENANT_V3.map(
      (t) => `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;
    CREATE POLICY own_school ON ${t} TO ghanti_school
      USING (school_id = nullif(current_setting('app.school', true), '')::int)
      WITH CHECK (school_id = nullif(current_setting('app.school', true), '')::int);`,
    ).join('\n    ')}
    `;
  })(),
];
