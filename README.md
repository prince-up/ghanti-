# Ghanti

Animated 3D prototype of a school management app that is sold to many schools.
One owner panel sits above all the schools. Each school has its own space.

## Run it

Open `index.html` in a browser, or serve the folder:

```
python3 -m http.server 8000
```

Then open http://localhost:8000. Internet is needed: Three.js 0.149.0 loads from jsDelivr and the Anek Latin font from Google Fonts.

## Run it on a phone

The `mobile` folder is an Expo app for Expo Go. See [mobile/README.md](mobile/README.md).

## Screens

| Address | Screen |
| --- | --- |
| `#home` | Front page, a school day told by scrolling |
| `#panel` | Owner panel: add, pause, remove and inspect schools |
| `#school-principal` | Principal: attendance and fees |
| `#school-teacher` | Teacher: mark who is absent |
| `#school-parent` | Parent: one child's day |

## What is not real yet

This is a front-end demo. All schools, people and amounts are samples, and changes are saved only in your own browser.
There is no login, database, payment or messaging. Accountant, results and student screens are not built.

## Planned next

1. Login, roles, owner panel and adding schools, with every school's data kept apart by `school_id`
2. Students, teachers, classes and attendance
3. Fees, receipts, exams and report cards
4. Parent and student app, notifications
5. Subscription billing, then timetable, transport and library
