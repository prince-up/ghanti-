{
const $ = (i) => document.getElementById(i);
const num = (n) => Number(n).toLocaleString('en-IN'), rs = (n) => '₹' + num(n);
const day = (d) => new Date(d.slice(0, 10) + 'T12:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const phone = window.ReactNativeWebView; // set when the page runs inside the phone app
if (phone) document.documentElement.classList.add('app');

/* ---------- state: D comes from the server, ui is what this person has open ---------- */
let D = { me: undefined }, ui = { open: new Set(), q: '', absent: {} }, dirty = false;
const SAMPLE_TOWN = [1240, 860, 310, 1520, 640, 975].map((students, i) => ({ id: -1 - i, name: '', students, on: i !== 4 }));
const app = { schools: SAMPLE_TOWN, sel: null, room: { title: '', kids: [] }, bars: [], absent: [], pick, mark, ring };

let town = null; // stays null without WebGL; every screen still works
try { town = makeTown(app); } catch (e) { console.warn(e); document.querySelectorAll('.stage').forEach((s) => s.insertAdjacentHTML('beforeend', '<p class="note" style="position:absolute;right:16px;bottom:16px;background:#fff;padding:12px">3D is off in this browser. Everything else works.</p>')); }

/* ---------- talking to the server ---------- */
async function call(path, body) {
  let res, data;
  try {
    res = await fetch('/api/' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    data = await res.json();
  } catch { throw new Error('No connection to the server. Check the internet and try again.'); }
  if (res.ok) return data;
  if (res.status === 401 && D.me) { D = { me: null }; load(); }
  throw new Error(data.error || 'Something broke. Try again.');
}
async function load() {
  try { D = await call('state'); } catch (e) { if (D.me === undefined) D = { offline: e.message }; else toast(e.message); }
  render();
}
let toastT;
function toast(msg, undo) {
  const t = $('toast'); t.textContent = msg;
  if (undo) { const b = document.createElement('button'); b.textContent = 'Undo'; b.onclick = () => { t.hidden = true; undo(); }; t.append(b); }
  t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), undo ? 8000 : 4000);
}
let audio;
function ring() {
  town?.swing();
  try {
    audio ??= new (window.AudioContext || webkitAudioContext)(); audio.resume();
    for (const hit of [0, 0.6, 1.2]) for (const [m, v, d] of [[1, 0.2, 2.4], [2.02, 0.13, 1.7], [2.76, 0.1, 1.2], [5.4, 0.05, 0.5]]) {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + hit;
      o.frequency.value = 620 * m; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + d);
    }
  } catch {}
}

/* ---------- small pieces of HTML. Everything typed by a person goes through esc() ---------- */
const js = (o) => esc(JSON.stringify(o));
const field = (label, name, attrs = '', id = name) => `<label for="f-${id}">${label}<input id="f-${id}" name="${name}" ${/required|optional/.test(attrs) ? attrs.replace('optional', '') : attrs + ' required'}></label>`;
const choose = (label, name, list, now, id = name) => `<label for="f-${id}">${label}<select id="f-${id}" name="${name}">${list.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(now ?? '') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
const form = (path, inside, button, { body = {}, ok = '' } = {}) => `<form data-post="${path}" data-body="${js(body)}" data-ok="${esc(ok)}">${inside}<p class="err" role="alert" hidden></p><button class="main">${button}</button></form>`;
const act = (label, path, body, { ok = '', sure = '', cls = '', undo = '' } = {}) => `<button type="button" class="${cls}" data-post="${path}" data-body="${js(body)}" data-ok="${esc(ok)}" data-sure="${esc(sure)}" data-undo="${undo}">${label}</button>`;
const fold = (id, title, inside) => `<details data-id="${id}" ${ui.open.has(id) ? 'open' : ''}><summary>${title}</summary>${inside}</details>`;
const LOGIN = 'maxlength="100" autocapitalize="none" autocomplete="off" spellcheck="false"';
const notices = (list) => list.length ? `<ul class="list">${list.map((n) => `<li><span><strong>${n.kind}${n.class ? ' for ' + esc(n.class) : ' for everyone'}</strong><br>${esc(n.body)}<br><small>${esc(n.by)}, ${day(n.day)}</small></span></li>`).join('')}</ul>` : '<p>Nothing here yet.</p>';
const loginsBox = () => !ui.logins ? '' : `<div class="ask"><h3>Write these down now</h3><p>First passwords are shown only once. Each person picks a new one when they sign in.</p><ul>${ui.logins.map((l) => `<li>${esc(l.name)}<br>Login <code>${esc(l.login)}</code><br>Password <code>${esc(l.password)}</code></li>`).join('')}</ul><div class="row"><button class="main" data-do="copy">Copy all</button><button data-do="noted">I have saved them</button></div></div>`;

/* ---------- screens ---------- */
const TABS = {
  owner: { schools: 'Schools', account: 'Password' },
  principal: { today: 'Today', students: 'Students', staff: 'Staff', fees: 'Fees', notices: 'Notices', account: 'Password' },
  teacher: { attendance: 'Attendance', notices: 'Homework', account: 'Password' },
  accountant: { fees: 'Fees', account: 'Password' },
  parent: { child: 'My child', notices: 'Notices', account: 'Password' },
};
const passwordForm = () => form('password', field('Current password', 'old', 'type="password" autocomplete="current-password" required') + field('New password, at least 8 characters', 'password', 'type="password" minlength="8" autocomplete="new-password" required'), 'Save new password', { ok: 'Password changed' });
const bars = () => D.classes.filter((c) => c.asked).map((c) => ({ name: c.name, part: c.got / c.asked }));
const mine = () => ({ schools: [{ id: 1, name: D.me.school, on: true, students: D.classes?.reduce((a, c) => a + (c.students || 0), 0) || 0 }], sel: 1, stage: 'mine' });

const SCREENS = {
  account: () => ({ html: `<h2>Change your password</h2>${passwordForm()}` }),

  schools() {
    const s = D.schools.find((x) => x.id === ui.school);
    if (ui.adding) return { stage: 'panel', html: `<button class="plain" data-do="back">Back to all schools</button><h2>Add a school</h2>${form('schools/add',
      field('School name', 'name', 'maxlength="60"') + field('City', 'city', 'maxlength="40"') + choose('Plan', 'plan', Object.entries(D.plans).map(([n, p]) => [n, `${n}, ${rs(p)} per student a month`]))
      + field('Principal’s name', 'principal', 'maxlength="80"') + field('Principal’s mobile number or email', 'login', LOGIN), 'Add school', { ok: 'School added' })}` };
    if (s) return { stage: 'panel', sel: s.id, html: `<button class="plain" data-do="back">Back to all schools</button><h2>${esc(s.name)}</h2><p>${esc(s.city)}</p>
      <dl class="sums"><dt>Principal</dt><dd>${esc(s.principal)}</dd><dt>Students</dt><dd>${num(s.students)}</dd><dt>Plan</dt><dd>${s.plan}</dd><dt>This month</dt><dd>${rs(s.bill)}</dd><dt>Payment</dt><dd style="${s.paid ? '' : 'color:var(--red)'}">${s.paid ? 'Received' : 'Due'}</dd><dt>Status</dt><dd>${s.on ? 'Running' : 'Paused'}</dd></dl>
      <p class="note">You see totals only. Student names open only if the principal allows it, and every look is recorded.</p><div class="stack2">
      ${act(s.paid ? 'Mark this month as due' : 'Mark this month as received', 'schools/paid', { id: s.id, value: !s.paid }, { cls: 'main', ok: 'Saved' })}
      ${s.on ? act('Pause school', 'schools/on', { id: s.id, value: false }, { sure: 'Yes, pause it. Nobody there can sign in', ok: 'School paused' }) : act('Resume school', 'schools/on', { id: s.id, value: true }, { ok: 'School is running again' })}
      ${s.access === 'yes' ? '<button data-do="records">View student names</button>' + act('Give up access', 'schools/ask', { id: s.id, value: false }) : s.access === 'asked' ? '<p class="note"><strong>Request sent.</strong> The principal decides in their app.</p>' : act('Ask to view student names', 'schools/ask', { id: s.id, value: true }, { ok: 'Request sent to the principal' })}
      ${act('Give the principal a new password', 'schools/reset', { id: s.id }, { sure: 'Yes, replace the old password' })}</div>
      ${ui.records ? `<h2>Students</h2><ul class="list">${ui.records.map((r) => `<li><span>${esc(r.name)}<br><small>${esc(r.class)}, roll ${r.roll}</small></span></li>`).join('') || '<li>No students yet.</li>'}</ul>` : ''}` };
    const all = D.schools, sum = (f) => rs(all.filter(f).reduce((a, x) => a + x.bill, 0));
    return { stage: 'panel', html: `<h2>Your schools</h2>${all.length ? `<dl class="sums"><dt>Running</dt><dd>${all.filter((x) => x.on).length} of ${all.length}</dd><dt>Students</dt><dd>${num(all.reduce((a, x) => a + x.students, 0))}</dd><dt>Received this month</dt><dd>${sum((x) => x.paid)}</dd><dt>Still due</dt><dd style="color:var(--red)">${sum((x) => !x.paid)}</dd></dl>` : '<p>The town is empty. Add your first school and its building lands here.</p>'}
      <button class="main" data-do="add" style="width:100%;margin-block:14px">Add a school</button>${all.length ? field('Find a school', 'q', `type="search" data-find placeholder="Name or city" value="${esc(ui.q)}" optional`) : ''}
      <ul class="list" style="margin-top:8px">${all.filter((x) => (x.name + ' ' + x.city).toLowerCase().includes(ui.q.toLowerCase())).map((x) => `<li><span>${esc(x.name)}<br><small>${esc(x.city)}, ${num(x.students)} students</small></span>${!x.on ? '<span class="pill stop">Paused</span>' : x.paid ? '<span class="pill">Received</span>' : '<span class="pill due">Due</span>'}<button data-school="${x.id}">Open</button></li>`).join('')}</ul>` };
  },

  today() {
    const got = D.classes.reduce((a, c) => a + c.got, 0), asked = D.classes.reduce((a, c) => a + c.asked, 0);
    return { ...(asked ? { stage: 'bars', bars: bars() } : mine()), html: `${D.access === 'asked' ? `<div class="ask"><h3>Ghanti’s owner asks to view your student names</h3><p>Say no if you did not ask for help.</p><div class="row">${act('Allow', 'access', { value: true }, { cls: 'main', ok: 'Access allowed' })}${act('Say no', 'access', { value: false }, { ok: 'Access refused' })}</div></div>` : D.access === 'yes' ? `<div class="ask"><h3>Ghanti’s owner can view your student names</h3><p>${D.last_look ? 'Last viewed ' + day(D.last_look) + ' at ' + D.last_look.slice(11) + '.' : 'Not viewed yet.'}</p><div class="row">${act('Stop access', 'access', { value: false }, { ok: 'Access stopped' })}</div></div>` : ''}
      <h2>${day(D.today)}</h2>${D.classes.length ? `<ul class="list">${D.classes.map((c) => `<li><span>${esc(c.name)}<br><small>${!c.students ? 'No students yet' : !c.teacher_id ? 'No teacher yet' : c.marked ? `${c.marked - c.absent} of ${c.marked} present` : 'Attendance not sent yet'}</small></span>${c.marked ? (c.absent ? `<span class="pill due">${c.absent} absent</span>` : '<span class="pill">All present</span>') : ''}</li>`).join('')}</ul>` : '<p>Start in Students: add a class, then its children. After that, add teachers in Staff.</p><a class="btn main" href="#app-students" style="margin-top:16px">Add the first class</a>'}
      ${asked ? `<div class="fact"><h3>Fees</h3><span class="big">${rs(got)}</span>received of ${rs(asked)}. The pencils show each class.</div>` : ''}` };
  },

  students() {
    const c = D.classes.find((x) => x.id === ui.cls) || D.classes[0];
    const teachers = D.staff.filter((t) => t.role === 'teacher' && t.active);
    const list = c ? D.students.filter((s) => s.class_id === c.id) : [];
    return { ...(list.length ? { stage: 'room', room: { title: c.name, kids: list } } : mine()), html: `<h2>Students</h2>
      ${D.classes.length ? choose('Class', '', D.classes.map((x) => [x.id, `${x.name}, ${x.students} students`]), c.id, 'cls') + `<div style="height:12px"></div>` + choose('Class teacher', '', [['', teachers.length ? 'No one yet' : 'Add a teacher in Staff first'], ...teachers.map((t) => [t.id, t.name])], c.teacher_id, 'teacher') : ''}
      <div style="height:14px"></div>
      ${fold('class', 'Add a class', form('classes/add', field('Class name', 'name', 'maxlength="20" placeholder="5B"', 'cname'), 'Add class', { ok: 'Class added' }))}
      ${c ? fold('one', `Add a student to ${esc(c.name)}`, form('students/add', `<div class="two">${field('Roll number', 'roll', 'type="number" min="1" max="9999" inputmode="numeric"')}${field('Student’s name', 'name', 'maxlength="80"', 'sname')}</div>` + field('Parent’s name', 'parent', 'maxlength="80"') + field('Parent’s mobile number', 'phone', LOGIN + ' inputmode="tel"'), 'Add student', { body: { class: c.id }, ok: 'Student added' }))
        + fold('many', `Paste many students into ${esc(c.name)}`, form('students/import', '<p class="note">One child on each line, copied from Excel or typed with commas: roll number, student, parent, parent’s mobile.</p><label for="f-lines">Students<textarea id="f-lines" name="lines" required placeholder="1, Student name, Parent name, 10-digit mobile"></textarea></label>', 'Add them all', { body: { class: c.id }, ok: 'Students added' })) : ''}
      <ul class="list">${list.map((s) => `<li><span>${s.roll}. ${esc(s.name)}<br><small>${esc(s.parent)}, ${esc(s.phone)}</small></span>${ui.kid === s.id ? `<div class="row">${act('New password for parent', 'users/reset', { id: s.parent_id }, { sure: 'Yes, replace it' })}${act('Remove', 'students/remove', { id: s.id }, { cls: 'danger', ok: s.name + ' removed', undo: 'students/back' })}</div>` : `<button data-kid="${s.id}">More</button>`}</li>`).join('')}</ul>` };
  },

  staff: () => ({ ...mine(), html: `<h2>Staff</h2>${fold('staff', 'Add a teacher or accountant', form('staff/add', field('Name', 'name', 'maxlength="80"') + field('Mobile number or email', 'login', LOGIN) + choose('Work', 'role', [['teacher', 'Teacher'], ['accountant', 'Accountant']]), 'Add person', { ok: 'Person added' }))}
      <ul class="list">${D.staff.map((p) => { const has = D.classes.filter((c) => c.teacher_id === p.id).map((c) => c.name).join(', '); return `<li><span>${esc(p.name)}<br><small>${p.role === 'teacher' ? 'Teacher' + (has ? ' of ' + esc(has) : ', no class yet') : 'Accountant'}, ${esc(p.login)}</small></span>${p.active ? '' : '<span class="pill stop">Left</span>'}${ui.kid === p.id ? `<div class="row">${act('New password', 'users/reset', { id: p.id }, { sure: 'Yes, replace it' })}${p.active ? act('Stop their login', 'staff/on', { id: p.id, value: false }, { cls: 'danger', sure: 'Yes, stop it', ok: 'Login stopped' }) : act('Allow login again', 'staff/on', { id: p.id, value: true }, { ok: 'Login works again' })}</div>` : `<button data-kid="${p.id}">More</button>`}</li>`; }).join('') || '<li>No staff yet.</li>'}</ul>` }),

  fees() {
    const got = D.classes.reduce((a, c) => a + c.got, 0), asked = D.classes.reduce((a, c) => a + c.asked, 0), q = ui.q.toLowerCase();
    const dues = D.dues.filter((d) => (d.name + ' ' + d.class + ' ' + d.title).toLowerCase().includes(q));
    return { ...(asked ? { stage: 'bars', bars: bars() } : mine()), html: `<h2>Fees</h2>${asked ? `<dl class="sums"><dt>Asked</dt><dd>${rs(asked)}</dd><dt>Received</dt><dd>${rs(got)}</dd><dt>Still due</dt><dd style="color:var(--red)">${rs(asked - got)}</dd></dl>` : `<p>${D.students.length ? 'No fee has been added yet.' : 'Add students first, then their fees.'}</p>`}
      ${D.students.length ? fold('fee', 'Add a fee', form('fees/add', field('Fee name', 'title', 'maxlength="40" placeholder="Term 1"') + `<div class="two">${field('Amount for each student, ₹', 'amount', 'type="number" min="1" max="10000000" inputmode="numeric"')}${field('Last date', 'due_on', 'type="date"')}</div>` + choose('For', 'class', [['', 'The whole school'], ...D.classes.map((c) => [c.id, c.name])]), 'Add fee', { ok: 'Fee added' })) : ''}
      ${D.dues.length ? '<h2>Still due</h2>' + field('Find a student', 'q', `type="search" data-find placeholder="Name, class or fee" value="${esc(ui.q)}" optional`) : asked ? '<h2>Everyone has paid</h2>' : ''}
      <ul class="list">${dues.slice(0, 100).map((d) => `<li><span>${esc(d.name)}, ${esc(d.class)}<br><small>${esc(d.title)}, ${rs(d.amount - d.paid)} left, last date ${day(d.due_on)}</small></span>${d.due_on < today() ? '<span class="pill due">Late</span>' : ''}${ui.pay === d.id ? form('payments/add', `<div class="two">${field('Amount, ₹', 'amount', `type="number" min="1" max="${d.amount - d.paid}" value="${d.amount - d.paid}" inputmode="numeric"`, 'pay')}${choose('Paid by', 'method', ['Cash', 'UPI', 'Cheque', 'Bank transfer'].map((m) => [m, m]))}</div>`, 'Record payment', { body: { fee: d.id } }) : `<button data-pay="${d.id}">Take payment</button>`}</li>`).join('')}</ul>${dues.length > 100 ? `<p class="note" style="margin-top:12px">Showing 100 of ${num(dues.length)}. Search to find the rest.</p>` : ''}
      ${D.payments.length ? `<h2>Latest receipts</h2><ul class="list">${D.payments.map((p) => `<li><span>Receipt ${p.receipt}, ${rs(p.amount)}<br><small>${esc(p.name)}, ${esc(p.title)}, ${p.method}, ${day(p.day)}, taken by ${esc(p.by)}</small></span>${p.cancelled ? '<span class="pill stop">Cancelled</span>' : D.me.role === 'principal' ? act('Cancel', 'payments/cancel', { id: p.id }, { cls: 'danger', sure: 'Yes, cancel it', ok: 'Receipt cancelled' }) : ''}</li>`).join('')}</ul>` : ''}` };
  },

  attendance() {
    const c = D.classes.find((x) => x.id === ui.cls) || D.classes[0];
    if (!c) return { ...mine(), html: '<h2>No class yet</h2><p>Ask the principal to make you a class teacher.</p>' };
    const list = D.students.filter((s) => s.class_id === c.id), sent = list.length > 0 && list.every((s) => s.present !== null);
    const saved = list.filter((s) => s.present === false).map((s) => s.id), absent = (ui.absent[c.id] || saved).filter((x) => list.some((s) => s.id === x));
    app.absent = absent; const same = sent && absent.length === saved.length && absent.every((x) => saved.includes(x));
    return { ...(list.length ? { stage: 'room', room: { title: c.name, kids: list } } : mine()), html: `<h2>${esc(c.name)}, ${day(D.today)}</h2>${D.classes.length > 1 ? choose('Class', '', D.classes.map((x) => [x.id, x.name]), c.id, 'cls') : ''}
      ${list.length ? `<p>Tap whoever is absent, here or in the room.</p><div class="kids">${list.map((s) => `<button data-mark="${s.id}" aria-pressed="${absent.includes(s.id)}">${s.roll}. ${esc(s.name)}</button>`).join('')}</div><p style="font-weight:700;margin-bottom:12px">${list.length - absent.length} present, ${absent.length} absent</p>
      <button class="main" style="width:100%" data-post="attendance" data-body="${js({ class: c.id, absent })}" data-ok="Attendance sent" ${same ? 'disabled' : ''}>${same ? 'Attendance sent' : sent ? 'Send the change' : 'Send attendance'}</button>` : '<p>This class has no students yet. The principal adds them.</p>'}` };
  },

  notices() {
    const role = D.me.role, write = role === 'principal' || (role === 'teacher' && D.classes.length);
    return { ...(role === 'parent' ? { stage: 'ride' } : mine()), html: `<h2>${role === 'teacher' ? 'Homework and notices' : 'Notices'}</h2>${write ? form('notices', (role === 'teacher' ? `<div class="two">${choose('Class', 'class', D.classes.map((c) => [c.id, c.name]))}${choose('Type', 'kind', [['Homework', 'Homework'], ['Notice', 'Notice']])}</div>` : choose('For', 'class', [['', 'Everyone in the school'], ...D.classes.map((c) => [c.id, c.name])])) + '<label for="f-body">Message<textarea id="f-body" name="body" maxlength="1000" required></textarea></label>', 'Send', { ok: 'Sent' }) + '<h2>Sent earlier</h2>' : ''}${notices(D.notices)}` };
  },

  child() {
    if (!D.children.length) return { ...mine(), html: '<h2>No child is linked to this login</h2><p>Ask the school office to add your child with this mobile number.</p>' };
    return { stage: 'ride', html: D.children.map((k) => {
      const fees = D.fees.filter((f) => f.student_id === k.id), left = fees.reduce((a, f) => a + f.amount - f.paid, 0), got = D.payments.filter((p) => p.student_id === k.id), work = D.notices.find((n) => n.kind === 'Homework' && n.class === k.class);
      return `<h2>${esc(k.name)}</h2><p>${esc(k.class)}, roll number ${k.roll}</p>
        <div class="fact"><h3>Today</h3><span class="big" style="${k.present === false ? 'color:var(--red)' : ''}">${k.present === null ? 'Not marked yet' : k.present ? 'In school' : 'Absent'}</span>${k.present === false ? 'If this is wrong, call the school office.' : k.days ? `Came ${k.came} of ${k.days} days this month.` : ''}</div>
        <div class="fact"><h3>Fees</h3><span class="big">${left ? rs(left) + ' due' : fees.length ? 'All paid' : 'No fees yet'}</span>${fees.filter((f) => f.paid < f.amount).map((f) => `${esc(f.title)}: ${rs(f.amount - f.paid)} by ${day(f.due_on)}`).join('<br>')}${left ? '<br>Pay at the school office.' : ''}
        ${got.length ? fold('r' + k.id, 'Receipts', `<ul class="list">${got.map((p) => `<li><span>Receipt ${p.receipt}, ${rs(p.amount)}<br><small>${esc(p.title)}, ${p.method}, ${day(p.day)}</small></span></li>`).join('')}</ul>`) : ''}</div>
        <div class="fact"><h3>Latest homework</h3>${work ? `${esc(work.body)}<br><small>${day(work.day)}</small>` : 'None yet.'}</div>`; }).join('') };
  },
};
const today = () => D.today;

/* ---------- drawing the page ---------- */
let page = 'home';
function render() {
  const hash = location.hash.slice(1); page = phone || hash.startsWith('app') ? 'app' : 'home';
  $('home').hidden = page !== 'home'; $('app').hidden = page !== 'app';
  const me = D.me, inside = me && !me.mustChange && !me.paused;
  $('out').hidden = !me; $('enter').hidden = page === 'app'; $('enter').textContent = me ? 'Open my app' : 'Sign in';
  $('who').hidden = !phone; $('who').textContent = 'Ghanti';
  if (page === 'home') { Object.assign(app, { schools: SAMPLE_TOWN, sel: null }); town?.sync(false); town?.mount(document.querySelector('[data-stage=home]')); scrolled(); return; }
  let title = 'Ghanti', sub = '', tabs = '', s = { schools: SAMPLE_TOWN, stage: 'panel', html: '' };
  if (D.offline) s.html = `<h2>Cannot reach Ghanti</h2><p>${esc(D.offline)}</p><button class="main" data-do="retry" style="margin-top:16px">Try again</button>`;
  else if (me === undefined) s.html = '<p>Opening…</p>';
  else if (!me && D.setup) { title = 'Welcome'; s.html = `<h2>Make the owner account</h2><p>This is your own login. It sits above every school.</p>${form('setup', field('Your name', 'name', 'maxlength="80" autocomplete="name"') + field('Mobile number or email', 'login', LOGIN) + field('Password, at least 8 characters', 'password', 'type="password" minlength="8" autocomplete="new-password"') + (D.needsKey ? field('Setup key from your server settings', 'key', 'type="password" autocomplete="off"') : ''), 'Make account')}`; }
  else if (!me) { title = 'Sign in'; s.html = `<h2>Sign in</h2>${form('login', field('Mobile number or email', 'login', 'maxlength="100" autocapitalize="none" autocomplete="username" spellcheck="false"') + field('Password', 'password', 'type="password" autocomplete="current-password"'), 'Sign in')}<p class="note" style="margin-top:18px">Forgot it, or have no login? The school office can give you a new password.</p>`; }
  else if (me.paused) { title = me.school; s.html = '<h2>This school is paused</h2><p>Nobody can use it until it is running again. Ask the school office.</p>'; }
  else if (me.mustChange) { title = me.school; sub = me.name; s.html = `<h2>Choose your own password</h2><p>Only you will know it.</p>${passwordForm()}`; }
  else {
    const list = TABS[me.role]; let tab = hash.slice(4); if (!Object.hasOwn(list, tab)) tab = Object.keys(list)[0];
    if (ui.tab !== tab) { Object.assign(ui, { tab, q: '', kid: null, pay: null }); }
    title = me.role === 'owner' ? 'All schools' : me.school; sub = `${me.name}, ${me.role}`;
    tabs = Object.entries(list).map(([k, t]) => `<a href="#app-${k}" ${k === tab ? 'class="on" aria-current="page"' : ''}>${t}</a>`).join('');
    s = { ...(me.role === 'owner' ? { stage: 'panel' } : mine()), ...SCREENS[tab]() };
    if (me.role === 'owner') s.schools = D.schools;
  }
  $('title').textContent = title; $('sub').textContent = sub; $('tabs').innerHTML = tabs; $('side').innerHTML = (inside ? loginsBox() : '') + s.html; dirty = false;
  if (s.schools) app.schools = s.schools; app.sel = s.sel ?? null; if (s.room) app.room = s.room; if (s.bars) app.bars = s.bars;
  town?.sync(Boolean(ui.landed)); ui.landed = false;
  town?.mount(document.querySelector('[data-stage=app]')); town?.setMode(s.stage); town?.poke();
}
function pick(id) { if (!D.schools) return; Object.assign(ui, { school: id, adding: false, records: null }); render(); }
function mark(id) {
  const c = D.students?.find((s) => s.id === id)?.class_id; if (D.me?.role !== 'teacher' || !c) return;
  const now = app.absent; ui.absent[c] = now.includes(id) ? now.filter((x) => x !== id) : [...now, id]; render();
}

/* ---------- what happens on a tap or a sent form ---------- */
async function send(el, body, showError) {
  const path = el.dataset.post, button = el.matches('form') ? el.querySelector('button.main') : el;
  if (button.disabled) return; button.disabled = true;
  try {
    const out = await call(path, body);
    if (out.logins?.length) ui.logins = path === 'students/import' || path === 'students/add' ? [...(ui.logins || []), ...out.logins] : out.logins;
    if (path === 'login' || path === 'setup') { ui = { open: new Set(), q: '', absent: {} }; if (location.hash !== '#app') location.hash = '#app'; }
    if (path === 'schools/add') { Object.assign(ui, { adding: false, school: out.id, landed: true }); ring(); }
    if (path === 'classes/add') { ui.cls = out.id; ui.open.delete('class'); }
    if (path === 'staff/add') ui.open.delete('staff'); if (path === 'fees/add') ui.open.delete('fee'); if (path === 'students/import') ui.open.delete('many');
    if (path === 'attendance') { delete ui.absent[body.class]; ring(); }
    if (path === 'schools/ask') ui.records = null;
    ui.pay = null; ui.kid = null;
    await load();
    const undo = el.dataset.undo, text = out.receipt ? `Saved. Receipt number ${out.receipt}` : el.dataset.ok;
    if (text) toast(text, undo && (async () => { try { await call(undo, body); } catch (e) { toast(e.message); } load(); }));
    if (ui.logins) $('side').scrollIntoView({ block: 'nearest' });
  } catch (e) { button.disabled = false; showError(e.message); }
}
document.addEventListener('submit', (e) => {
  const f = e.target.closest('form[data-post]'); if (!f) return; e.preventDefault();
  const err = f.querySelector('.err'); err.hidden = true;
  send(f, { ...JSON.parse(f.dataset.body), ...Object.fromEntries(new FormData(f)) }, (m) => { err.textContent = m; err.hidden = false; });
});
const DO = {
  back() { Object.assign(ui, { school: null, adding: false, records: null }); render(); },
  add() { ui.adding = true; render(); $('f-name').focus(); },
  noted() { ui.logins = null; render(); },
  retry() { D = { me: undefined }; load(); },
  async records() { try { ui.records = (await call('schools/records', { id: ui.school })).students; render(); } catch (e) { toast(e.message); load(); } },
  async copy() {
    const text = ui.logins.map((l) => `${l.name}\nLogin: ${l.login}\nPassword: ${l.password}`).join('\n\n');
    let ok = false; try { await navigator.clipboard.writeText(text); ok = true; } catch { const t = document.createElement('textarea'); t.value = text; document.body.append(t); t.select(); ok = document.execCommand('copy'); t.remove(); }
    toast(ok ? 'Copied' : 'Could not copy. Write them down instead.');
  },
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b || b.type === 'submit' && b.closest('form')) return;
  const d = b.dataset;
  if (d.do) DO[d.do](); else if (d.school) pick(+d.school); else if (d.mark) { mark(+d.mark); document.querySelector(`[data-mark="${d.mark}"]`)?.focus({ preventScroll: true }); }
  else if (d.kid) { ui.kid = +d.kid; render(); } else if (d.pay) { ui.pay = +d.pay; render(); $('f-pay').focus(); }
  else if (d.post) { if (d.sure && !b.armed) { b.armed = true; b.textContent = d.sure; return; } send(b, JSON.parse(d.body), toast); }
});
document.addEventListener('toggle', (e) => { const d = e.target.dataset?.id; if (d) ui.open[e.target.open ? 'add' : 'delete'](d); }, true);
document.addEventListener('input', (e) => {
  dirty = true;
  if ('find' in e.target.dataset) { const at = e.target.selectionStart; ui.q = e.target.value; render(); const f = $('f-q'); f.focus(); f.setSelectionRange(at, at); }
});
document.addEventListener('change', async (e) => {
  if (e.target.id === 'f-cls') { ui.cls = +e.target.value; ui.kid = null; render(); }
  if (e.target.id === 'f-teacher') { const cls = +$('f-cls').value; try { await call('classes/teacher', { id: cls, teacher: e.target.value }); toast('Class teacher saved'); } catch (x) { toast(x.message); } load(); }
});
$('out').onclick = async () => { try { await call('logout', {}); } catch (e) { return toast(e.message); } ui = { open: new Set(), q: '', absent: {} }; D = { me: undefined }; load(); };
$('ring').onclick = ring;

// Fresh numbers when the app comes back to the front, and every minute, but never while someone is typing.
const refresh = () => { if (!document.hidden && D.me && !dirty && !ui.logins && page === 'app' && !document.querySelector('.side input:focus, .side textarea:focus, .side select:focus')) load(); };
document.addEventListener('visibilitychange', refresh); setInterval(refresh, 60000);

const steps = [...document.querySelectorAll('.step')], MODES = ['hero', 'bus', 'roll', 'fees', 'night'];
function scrolled() { if (page !== 'home') return; let i = 0; steps.forEach((s, j) => { if (s.getBoundingClientRect().top < innerHeight * 0.6) i = j; }); town?.setMode(MODES[i]); town?.poke(); }
addEventListener('hashchange', () => { render(); scrollTo(0, 0); });
addEventListener('scroll', scrolled, { passive: true }); addEventListener('resize', scrolled);
render(); load();
}
