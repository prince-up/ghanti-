# Ghanti

A school management app sold to many schools. One owner sits above all the schools, and each school sees only its own data.

- `web`: the app, its server and its database (Next.js, PostgreSQL, Three.js)
- `mobile`: the phone app for Expo Go, which opens the same app

## Run it on your computer

You need Node.js 22.13 or newer (`node -v` shows yours). There is no database to install: the first run makes one in `web/.data`.

```
cd web
npm install
npm run dev
```

Open http://localhost:3000/#app and make the owner account.

For the phone, leave that running, open a second Terminal and see [mobile/README.md](mobile/README.md).

## First steps

1. **Owner:** add a school. You get the principal's first password once, so write it down.
2. **Principal:** sign in, add classes, add students (or paste them from Excel), add teachers, and pick each class's teacher.
3. **Teacher:** send attendance and homework.
4. **Principal or accountant:** add a fee, then record payments. Each payment gets a receipt number.
5. **Parent:** sign in with their mobile number and see their own child.

To try several people at once on one computer, use a private window for each.

## Put it online

1. Make a PostgreSQL database, for example on neon.tech, and copy its address.
2. Import this repository on a Node.js host such as Vercel, with `web` as the root directory.
3. Set `DATABASE_URL` to the database address and `SETUP_KEY` to a long secret of your own.
4. Open the site, add `#app` to the address and make the owner account with that key.
5. For the phone app, set `EXPO_PUBLIC_GHANTI_URL` to the site's address before `npm start` in `mobile`.

Turn on database backups before a real school uses it. On your own computer the data is the folder `web/.data`; stop the app before you copy it.

## How school data stays apart

- Every school table has a `school_id`, and PostgreSQL row level security hides other schools' rows even if a query forgets to.
- Teachers reach only their own classes, and parents only their own children.
- The owner sees totals. Student names open only after the principal allows it, and every look is recorded.
- Passwords are stored as scrypt hashes. Eight wrong tries lock a login for 15 minutes.

`npm test` in `web` checks these rules. Set `TEST_DATABASE_URL` to an empty database to run it on your own PostgreSQL.

## Not built yet

Online payment, SMS or WhatsApp messages, phone notifications, exams and report cards, timetable, bus tracking, and moving students to the next class. A parent's mobile number can belong to one school only.
