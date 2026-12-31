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
const form = (path, inside, button, { body = {}, ok = '', extra = '' } = {}) => `<form data-post="${path}" data-body="${js(body)}" data-ok="${esc(ok)}" ${extra}>${inside}<p class="err" role="alert" hidden></p><button class="main">${button}</button></form>`;
const act = (label, path, body, { ok = '', sure = '', cls = '', undo = '' } = {}) => `<button type="button" class="${cls}" data-post="${path}" data-body="${js(body)}" data-ok="${esc(ok)}" data-sure="${esc(sure)}" data-undo="${undo}">${label}</button>`;
const fold = (id, title, inside) => `<details data-id="${id}" ${ui.open.has(id) ? 'open' : ''}><summary>${title}</summary>${inside}</details>`;
const LOGIN = 'maxlength="100" autocapitalize="none" autocomplete="off" spellcheck="false"';
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ROUTE_STATES = ['Parked', 'On route', 'Reached school', 'Completed'];
const notices = (list) => list.length ? `<ul class="list">${list.map((n) => `<li><span><strong>${n.kind}${n.class ? ' for ' + esc(n.class) : ' for everyone'}</strong><br>${esc(n.body)}${n.attachment_data ? (n.attachment_data.startsWith('data:image/') ? `<br><img class="att-img" src="${n.attachment_data}" alt="${esc(n.attachment_name)}">` : `<br><a class="btn" style="margin-top:8px" href="${n.attachment_data}" download="${esc(n.attachment_name || 'worksheet.pdf')}">Download ${esc(n.attachment_name || 'Attachment')}</a>`) : ''}<br><small>${esc(n.by)}, ${day(n.day)}</small></span></li>`).join('')}</ul>` : '<p>Nothing here yet.</p>';
const loginsBox = () => !ui.logins ? '' : `<div class="ask"><h3>Write these down now</h3><p>First passwords are shown only once. Each person picks a new one when they sign in.</p><ul>${ui.logins.map((l) => `<li>${esc(l.name)}<br>Login <code>${esc(l.login)}</code><br>Password <code>${esc(l.password)}</code></li>`).join('')}</ul><div class="row"><button class="main" data-do="copy">Copy all</button><button data-do="noted">I have saved them</button></div></div>`;
const initials = (n) => String(n || 'E').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('') || 'E';
const gradeOf = (pct) => pct >= 90 ? 'A+' : pct >= 80 ? 'A' : pct >= 70 ? 'B' : pct >= 60 ? 'C' : pct >= 40 ? 'D' : 'F';
const netOf = (f) => f.net_amount ?? Math.max(0, f.amount - (f.discount || 0) + (f.fine || 0));

let printMeta = { title: 'Evidyalaya Document', html: '', share: '' };
function wrapDoc(title, bodyHtml) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>body{font-family:system-ui,sans-serif;color:#14175e;padding:24px;max-width:740px;margin:auto}h2{margin:0 0 4px}table{width:100%;border-collapse:collapse;margin:14px 0}th,td{border:2px solid #14175e;padding:8px;text-align:left}th{background:#ffc21a}dl{display:grid;grid-template-columns:auto 1fr;border-top:4px solid #14175e;margin:14px 0}dt,dd{margin:0;padding:8px 0;border-bottom:1px solid #14175e}dd{font-weight:700;text-align:right}.doc-brand{display:flex;gap:14px;align-items:center;border-bottom:3px solid #14175e;padding-bottom:12px;margin-bottom:14px}.doc-logo{width:56px;height:56px;object-fit:contain}.doc-sign{margin-top:24px;display:flex;justify-content:flex-end;text-align:center}.doc-sign img{max-height:52px;display:block;margin:0 auto 4px}.idcard{border:3px solid #14175e}.idcard-head{background:#14175e;color:#fff;padding:12px 16px;display:flex;justify-content:space-between}.idcard-body{padding:16px;display:flex;gap:14px;align-items:center}.avatar{width:72px;height:72px;border:3px solid #14175e;overflow:hidden;display:flex;align-items:center;justify-content:center;background:#ffc21a;font-weight:800;font-size:24px}.avatar img{width:100%;height:100%;object-fit:cover}</style></head><body>${bodyHtml}</body></html>`;
}
function openPrint(html, title = 'Evidyalaya Document', share = '') {
  printMeta = { title, html, share: share || `${title} — ${D.me.school}` };
  $('print-body').innerHTML = html;
  $('print-sheet').hidden = false;
}
$('print-close').onclick = () => ($('print-sheet').hidden = true);
$('print-now').onclick = () => {
  if (phone) {
    try { phone.postMessage(JSON.stringify({ type: 'print', title: printMeta.title, html: wrapDoc(printMeta.title, printMeta.html) })); return; } catch {}
  }
  window.print();
};
$('print-dl').onclick = () => {
  const blob = new Blob([wrapDoc(printMeta.title, printMeta.html)], { type: 'text/html;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = printMeta.title.replace(/[^a-z0-9_-]+/gi, '_') + '.html'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('print-wa').onclick = async () => {
  if (navigator.share) { try { await navigator.share({ title: printMeta.title, text: printMeta.share }); return; } catch {} }
  window.open('https://wa.me/?text=' + encodeURIComponent(printMeta.share), '_blank');
};

function downloadCsv(filename, rows) {
  const csv = rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function compressFile(file, allowPdf = false, maxW = 360) {
  if (!file) return null;
  if (file.type === 'application/pdf') {
    if (!allowPdf) throw new Error('Choose an image file.');
    if (file.size > 600_000) throw new Error('Keep PDF under 600 KB.');
    return await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res({ name: file.name, data: r.result }); r.onerror = rej; r.readAsDataURL(file); });
  }
  if (!file.type.startsWith('image/')) throw new Error('Choose an image or PDF file.');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const scale = Math.min(1, maxW / img.width);
    const cv = document.createElement('canvas'); cv.width = Math.round(img.width * scale); cv.height = Math.round(img.height * scale);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    return { name: file.name, data: cv.toDataURL(type, 0.82) };
  } finally { URL.revokeObjectURL(url); }
}

const docHeader = (label) => {
  const s = D.school_info || {};
  return `<div class="doc-brand">${s.logo_url ? `<img class="doc-logo" src="${s.logo_url}" alt="Logo">` : ''}<div><p style="font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--red)">${esc(label)}</p><h2>${esc(D.me.school)}</h2>${s.address || s.phone ? `<small>${esc(s.address || '')}${s.address && s.phone ? ' &bull; ' : ''}${esc(s.phone || '')}</small>` : ''}</div></div>`;
};
const docFooter = () => {
  const s = D.school_info || {};
  return s.signature_url
    ? `<div class="doc-sign"><div><img src="${s.signature_url}" alt="Principal Signature"><small>Principal Signature</small></div></div>`
    : `<p class="note" style="margin-top:18px">Generated digitally by Evidyalaya App.</p>`;
};

const receiptDoc = (p) => `
  ${docHeader('Official Fee Receipt')}
  <p class="note">Receipt #${p.receipt} &bull; Date: ${day(p.day)}</p>
  <dl class="sums" style="margin-top:18px">
    <dt>Student</dt><dd>${esc(p.student || p.name || '')}${p.class ? ` (${esc(p.class)})` : ''}</dd>
    <dt>Fee</dt><dd>${esc(p.title)}</dd>
    <dt>Payment Mode</dt><dd>${esc(p.method)}</dd>
    <dt>Amount Paid</dt><dd>${rs(p.amount)}</dd>
    ${p.by ? `<dt>Recorded By</dt><dd>${esc(p.by)}</dd>` : ''}
  </dl>
  ${docFooter()}`;

const reportDoc = (exam, student, marks) => {
  const got = marks.reduce((a, m) => a + m.marks, 0), max = marks.reduce((a, m) => a + m.max_marks, 0);
  const pct = max ? Math.round((got / max) * 1000) / 10 : 0;
  return `
    ${docHeader('Report Card')}
    <p class="note">${esc(exam.title)} &bull; ${day(exam.exam_date)}</p>
    <dl class="sums" style="margin-top:14px">
      <dt>Student</dt><dd>${esc(student.name)}</dd>
      <dt>Class &amp; Roll</dt><dd>${esc(student.class || exam.class || '')}, Roll ${student.roll}</dd>
    </dl>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Subject</th><th>Marks</th><th>Max</th><th>Grade</th></tr></thead><tbody>
      ${marks.map((m) => `<tr><td>${esc(m.subject)}</td><td>${m.marks}</td><td>${m.max_marks}</td><td>${gradeOf(m.max_marks ? (m.marks / m.max_marks) * 100 : 0)}</td></tr>`).join('')}
      <tr><th>Total</th><th>${got}</th><th>${max}</th><th>${pct}% (${gradeOf(pct)})</th></tr>
    </tbody></table></div>
    <p><strong>Result:</strong> ${pct >= 40 ? 'PASS' : 'NEEDS IMPROVEMENT'}</p>
    ${docFooter()}`;
};

const certDoc = (k, studentName, className, roll) => `
  ${docHeader(k.kind === 'TC' ? 'Transfer Certificate' : 'Bonafide Certificate')}
  <p class="note">Certificate No: #${k.cert_no} &bull; Issued Date: ${day(k.day)}</p>
  <p style="margin-top:20px;font-size:19px;line-height:1.6">
    This is to certify that <strong>${esc(studentName)}</strong> (Roll No. <strong>${roll}</strong>) is a bonafide student of class <strong>${esc(className)}</strong> at <strong>${esc(D.me.school)}</strong>.
  </p>
  <p style="margin-top:12px"><strong>Purpose:</strong> ${esc(k.reason)}</p>
  ${docFooter()}`;

const salaryDoc = (p) => `
  ${docHeader('Salary Slip')}
  <p class="note">Month: ${esc(p.month)} &bull; Paid on ${day(p.paid_on)}</p>
  <dl class="sums" style="margin-top:14px">
    <dt>Employee</dt><dd>${esc(p.staff_name || D.me.name)} (${esc(p.role || D.me.role)})</dd>
    <dt>Basic</dt><dd>${rs(p.basic)}</dd>
    <dt>Bonus</dt><dd>${rs(p.bonus)}</dd>
    <dt>Deduction</dt><dd>${rs(p.deduction)}</dd>
    <dt>Net Paid (${esc(p.method)})</dt><dd>${rs(p.net)}</dd>
  </dl>
  ${docFooter()}`;

const idCardHtml = (s, printable = false) => `
  <div class="idcard">
    <div class="idcard-head"><strong>${esc(D.me.school)}</strong><span class="pill" style="background:var(--bus);color:var(--ink);border-color:var(--bus)">ID: ${esc(s.admission_no || ('EV-' + s.id))}</span></div>
    <div class="idcard-body">
      <div class="avatar">${s.photo_url ? `<img src="${s.photo_url}" alt="${esc(s.name)}">` : esc(initials(s.name))}</div>
      <div>
        <h3>${esc(s.name)}</h3>
        <p>${esc(s.class)} &bull; Roll No. ${s.roll}</p>
        ${s.dob || s.blood_group ? `<small>${s.dob ? 'DOB: ' + esc(s.dob) : ''}${s.dob && s.blood_group ? ' &bull; ' : ''}${s.blood_group ? 'Blood: ' + esc(s.blood_group) : ''}</small><br>` : ''}
        ${s.parent_name ? `<small>Parent: ${esc(s.parent_name)}${s.parent_phone ? ' (' + esc(s.parent_phone) + ')' : ''}</small><br>` : ''}
        ${s.address ? `<small>${esc(s.address)}</small><br>` : ''}
        ${s.route_name ? `<small>Bus: ${esc(s.route_name)} (${esc(s.bus_no)})${s.stop_name ? ' &bull; ' + esc(s.stop_name) : ''}</small>` : ''}
      </div>
    </div>
  </div>${printable ? '' : `<button type="button" data-print="idcard" data-payload="${js(s)}" style="margin-bottom:18px">Print / Save ID Card (PDF)</button>`}`;

const attendanceCalendar = (logs, studentId) => {
  const ym = (D.today || '').slice(0, 7);
  if (!ym) return '';
  const [y, m] = ym.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  const map = new Map((logs || []).filter((l) => l.student_id === studentId || l.student_id === undefined).map((l) => [l.day, l.present]));
  let cells = '';
  for (let d = 1; d <= days; d++) {
    const k = `${ym}-${String(d).padStart(2, '0')}`;
    const v = map.get(k);
    cells += `<span class="${v === true ? 'cal-p' : v === false ? 'cal-a' : ''}">${d}${v === true ? ' P' : v === false ? ' A' : ''}</span>`;
  }
  return `<small>Monthly Calendar (${ym}) — Green: Present, Red: Absent</small><div class="cal">${cells}</div>`;
};

const collectionBox = () => {
  const rows = D.collection_today || [];
  if (!rows.length) return '';
  const total = rows.reduce((a, r) => a + r.total, 0);
  return `<div class="fact"><h3>Today’s Collection</h3><span class="big">${rs(total)}</span>${rows.map((r) => `${esc(r.method)}: ${rs(r.total)} (${r.count})`).join(' &bull; ')}</div>`;
};

const SVG_PATHS = {
  today: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  portal: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  child: '<circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-4 14.5-4 16 0"/>',
  schools: '<path d="M3 21h18M5 21V8l7-5 7 5v13M9 21v-5h6v5"/>',
  students: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  staff: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/>',
  timetable: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  exams: '<path d="M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12Z"/><path d="M8.21 13.89 7 23l5-3 5 3-1.21-9.12"/>',
  fees: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
  sfees: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
  campus: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M3 11h18M7 20v-3M17 20v-3"/>',
  route: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M3 11h18M7 20v-3M17 20v-3"/>',
  library: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/>',
  requests: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  leaves: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  notices: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  alerts: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  attendance: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  account: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  more: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
};
const icon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${SVG_PATHS[k] || SVG_PATHS.today}</svg>`;
const kpiCards = (items) => `<div class="kpis">${items.map(([label, val, sub, ic, red]) => `<div class="kpi"><div class="kpi-top"><span>${label}</span><span class="kpi-ic">${icon(ic)}</span></div><div class="kpi-val" ${red ? 'style="color:var(--red)"' : ''}>${val}</div>${sub ? `<div class="kpi-sub">${sub}</div>` : ''}</div>`).join('')}</div>`;
const PRIMARY_NAV = {
  principal: ['today', 'students', 'fees', 'alerts'],
  teacher: ['attendance', 'exams', 'notices', 'alerts'],
  parent: ['child', 'exams', 'notices', 'alerts'],
  student: ['portal', 'sfees', 'exams', 'alerts'],
};

const timetableBlock = (rows, canEdit = false, teachers = [], classes = []) => {
  const byDay = DAYS.map((d) => [d, rows.filter((r) => r.day_of_week === d)]).filter(([, list]) => list.length);
  return `
    ${canEdit && classes.length ? fold('tt', 'Add or update period', form('timetable/save',
      `<div class="two">${choose('Class', 'class', classes.map((c) => [c.id, c.name]), ui.cls || classes[0]?.id)}${choose('Day', 'day_of_week', DAYS.map((d) => [d, d]))}</div>` +
      `<div class="two">${field('Period #', 'period_no', 'type="number" min="1" max="12" value="1"')}${field('Subject', 'subject', 'maxlength="50" placeholder="Mathematics"')}</div>` +
      `<div class="two">${field('Start', 'start_time', 'maxlength="12" placeholder="09:00"')}${field('End', 'end_time', 'maxlength="12" placeholder="09:45"')}</div>` +
      (teachers.length ? choose('Teacher', 'teacher', [['', 'Any / Self'], ...teachers.map((t) => [t.id, t.name])]) : ''),
      'Save period', { ok: 'Timetable saved' })) : ''}
    ${byDay.length ? byDay.map(([d, list]) => `
      <h3 style="margin-top:18px">${d}</h3>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Period</th><th>Time</th><th>Subject</th>${canEdit ? '<th>Class</th>' : ''}<th>Teacher</th>${canEdit ? '<th></th>' : ''}</tr></thead><tbody>
        ${list.map((r) => `<tr><td>P${r.period_no}</td><td>${esc(r.start_time)}–${esc(r.end_time)}</td><td><strong>${esc(r.subject)}</strong></td>${canEdit ? `<td>${esc(r.class)}</td>` : ''}<td>${esc(r.teacher || '—')}</td>${canEdit ? `<td>${act('Del', 'timetable/delete', { id: r.id }, { cls: 'danger', ok: 'Removed' })}</td>` : ''}</tr>`).join('')}
      </tbody></table></div>`).join('') : '<p>No timetable periods added yet.</p>'}`;
};

const reportCardsSection = (exams, marks, studentsList, canEdit = false) => {
  if (!exams.length) return '<p>No exams created yet.</p>';
  return exams.map((ex) => {
    const relevant = studentsList.filter((s) => s.class_id === ex.class_id || !s.class_id);
    return `<div class="fact">
      <h3>${esc(ex.title)}${ex.class ? ' (' + esc(ex.class) + ')' : ''}</h3>
      <small>${day(ex.exam_date)} &bull; Max marks: ${ex.max_marks}</small>
      ${relevant.map((s) => {
        const sm = marks.filter((m) => m.exam_id === ex.id && m.student_id === s.id);
        if (!sm.length) return canEdit ? '' : `<p class="note" style="margin-top:8px">${esc(s.name)}: Marks not uploaded yet.</p>`;
        const got = sm.reduce((a, m) => a + m.marks, 0), max = sm.reduce((a, m) => a + m.max_marks, 0);
        const pct = max ? Math.round((got / max) * 1000) / 10 : 0;
        const payload = { exam: ex, student: { ...s, class: s.class || ex.class }, marks: sm };
        return `<div style="margin-top:10px;padding:10px;border:2px solid var(--ink);background:#fff">
          <div class="row" style="justify-content:space-between"><strong>${s.roll}. ${esc(s.name)} — ${pct}% (${gradeOf(pct)})</strong><button type="button" data-print="report" data-payload="${js(payload)}">Report Card PDF</button></div>
          <small>${sm.map((m) => `${esc(m.subject)}: ${m.marks}/${m.max_marks}`).join(' &bull; ')}</small>
        </div>`;
      }).join('')}
    </div>`;
  }).join('');
};

/* ---------- screens ---------- */
const TABS = {
  owner: { schools: 'Schools', account: 'Password' },
  principal: { today: 'Today', students: 'Students', staff: 'Staff', timetable: 'Timetable', exams: 'Exams', fees: 'Fees', campus: 'Bus & Books', requests: 'Leaves & Certs', notices: 'Notices', alerts: 'Alerts', account: 'Password' },
  teacher: { attendance: 'Attendance', timetable: 'Timetable', exams: 'Exams', leaves: 'Leaves', notices: 'Homework', alerts: 'Alerts', account: 'Password' },
  accountant: { fees: 'Fees', alerts: 'Alerts', account: 'Password' },
  parent: { child: 'My child', timetable: 'Timetable', exams: 'Report Card', requests: 'Leaves & Certs', notices: 'Notices', alerts: 'Alerts', account: 'Password' },
  student: { portal: 'My ID & Day', timetable: 'Timetable', exams: 'Report Card', sfees: 'Fees', requests: 'Leaves & Certs', notices: 'Notices', alerts: 'Alerts', account: 'Password' },
  driver: { route: 'My Bus', notices: 'Notices', alerts: 'Alerts', account: 'Password' },
  librarian: { library: 'Library', notices: 'Notices', alerts: 'Alerts', account: 'Password' },
};
const passwordForm = () => form('password', field('Current password', 'old', 'type="password" autocomplete="current-password" required') + field('New password, at least 8 characters', 'password', 'type="password" minlength="8" autocomplete="new-password" required'), 'Save new password', { ok: 'Password changed' });
const bars = () => D.classes.filter((c) => c.asked).map((c) => ({ name: c.name, part: c.got / c.asked }));
const mine = () => ({ schools: [{ id: 1, name: D.me.school, on: true, students: D.classes?.reduce((a, c) => a + (c.students || 0), 0) || 0 }], sel: 1, stage: 'mine' });

const SCREENS = {
  account: () => {
    const att = D.my_staff_attendance || [], slips = D.my_salary_slips || [];
    return { ...mine(), html: `<h2>Change your password</h2>${passwordForm()}
      ${att.length ? `<h2>My Attendance (${D.today.slice(0, 7)})</h2><ul class="list">${att.map((a) => `<li><span>${day(a.day)}</span><span class="pill ${a.status === 'Absent' ? 'due' : ''}">${esc(a.status)}</span></li>`).join('')}</ul>` : ''}
      ${slips.length ? `<h2>My Salary Slips</h2><ul class="list">${slips.map((p) => `<li><span><strong>${esc(p.month)}</strong> &bull; ${rs(p.net)}<br><small>Paid ${day(p.paid_on)} (${esc(p.method)})</small></span><button type="button" data-print="salary" data-payload="${js(p)}">Slip PDF</button></li>`).join('')}</ul>` : ''}` };
  },

  alerts() {
    const list = D.notifications || [], unread = list.filter((n) => !n.read).length;
    return { ...mine(), html: `<h2>Alerts ${unread ? `(${unread} new)` : ''}</h2>
      ${unread ? `<div style="margin-bottom:14px">${act('Mark all as read', 'notifications/read', {}, { cls: 'main', ok: 'All caught up' })}</div>` : ''}
      ${list.length ? `<ul class="list">${list.map((n) => `<li class="${n.read ? '' : 'unread'}"><span><strong>${esc(n.kind)}: ${esc(n.title)}</strong><br>${esc(n.body)}<br><small>${esc(n.at)}</small></span>${n.read ? '' : '<span class="pill due">New</span>'}</li>`).join('')}</ul>` : '<p>No notifications yet.</p>'}` };
  },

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
    return { stage: 'panel', html: `<h2>Your schools</h2>${all.length ? kpiCards([
      ['Running', `${all.filter((x) => x.on).length} / ${all.length}`, 'active schools', 'schools'],
      ['Students', num(all.reduce((a, x) => a + x.students, 0)), 'across all schools', 'students'],
      ['Received', sum((x) => x.paid), 'this month', 'fees'],
      ['Still due', sum((x) => !x.paid), 'pending billing', 'alerts', true],
    ]) : '<p>The town is empty. Add your first school and its building lands here.</p>'}
      <button class="main" data-do="add" style="width:100%;margin-block:14px">Add a school</button>${all.length ? field('Find a school', 'q', `type="search" data-find placeholder="Name or city" value="${esc(ui.q)}" optional`) : ''}
      <ul class="list" style="margin-top:8px">${all.filter((x) => (x.name + ' ' + x.city).toLowerCase().includes(ui.q.toLowerCase())).map((x) => `<li><span>${esc(x.name)}<br><small>${esc(x.city)}, ${num(x.students)} students</small></span>${!x.on ? '<span class="pill stop">Paused</span>' : x.paid ? '<span class="pill">Received</span>' : '<span class="pill due">Due</span>'}<button data-school="${x.id}">Open</button></li>`).join('')}</ul>` };
  },

  today() {
    const got = D.classes.reduce((a, c) => a + c.got, 0), asked = D.classes.reduce((a, c) => a + c.asked, 0);
    const totalStudents = D.classes.reduce((a, c) => a + (c.students || 0), 0);
    const markedToday = D.classes.reduce((a, c) => a + (c.marked || 0), 0);
    const absentToday = D.classes.reduce((a, c) => a + (c.absent || 0), 0);
    const unread = (D.notifications || []).filter((n) => !n.read).length;
    const pendingLeaves = (D.leaves || []).filter((l) => l.status === 'Pending').length;
    const pendingCerts = (D.certificates || []).filter((k) => k.status === 'Pending').length;
    const openEnq = (D.enquiries || []).filter((e) => ['New', 'Contacted', 'Visited'].includes(e.status)).length;
    const si = D.school_info || {};
    return { ...(asked ? { stage: 'bars', bars: bars() } : mine()), html: `${D.access === 'asked' ? `<div class="ask"><h3>Evidyalaya’s owner asks to view your student names</h3><p>Say no if you did not ask for help.</p><div class="row">${act('Allow', 'access', { value: true }, { cls: 'main', ok: 'Access allowed' })}${act('Say no', 'access', { value: false }, { ok: 'Access refused' })}</div></div>` : D.access === 'yes' ? `<div class="ask"><h3>Evidyalaya’s owner can view your student names</h3><p>${D.last_look ? 'Last viewed ' + day(D.last_look) + ' at ' + D.last_look.slice(11) + '.' : 'Not viewed yet.'}</p><div class="row">${act('Stop access', 'access', { value: false }, { ok: 'Access stopped' })}</div></div>` : ''}
      <h2>${day(D.today)}</h2>
      ${kpiCards([
        ['Students', num(totalStudents), `${D.classes.length} classes`, 'students'],
        ['Present today', markedToday ? `${markedToday - absentToday}/${markedToday}` : 'Pending', `${absentToday} absent`, 'attendance', absentToday > 0],
        ['Fees collected', rs(got), `of ${rs(asked)} total`, 'fees'],
        ['Unread alerts', num(unread), `${pendingLeaves + pendingCerts} pending reqs`, 'alerts', unread > 0],
      ])}
      ${D.classes.length ? `<ul class="list">${D.classes.map((c) => `<li><span>${esc(c.name)}<br><small>${!c.students ? 'No students yet' : !c.teacher_id ? 'No teacher yet' : c.marked ? `${c.marked - c.absent} of ${c.marked} present` : 'Attendance not sent yet'}</small></span>${c.marked ? (c.absent ? `<span class="pill due">${c.absent} absent</span>` : '<span class="pill">All present</span>') : ''}</li>`).join('')}</ul>` : '<p>Start in Students: add a class, then its children. After that, add teachers in Staff.</p><a class="btn main" href="#app-students" style="margin-top:16px">Add the first class</a>'}
      ${(D.attendance_log || []).length ? `<div style="margin-top:12px"><button type="button" data-do="exportAtt">Export Attendance CSV (Excel)</button></div>` : ''}
      ${collectionBox()}
      ${pendingLeaves || pendingCerts || openEnq ? `<div class="fact"><h3>Pending items</h3><p>${pendingLeaves} leave(s), ${pendingCerts} certificate(s), ${openEnq} admission enquiry(s). <a href="#app-requests">Review now</a></p></div>` : ''}
      ${asked ? `<div class="fact"><h3>Fees</h3><span class="big">${rs(got)}</span>received of ${rs(asked)}. The pencils show each class.</div>` : ''}
      ${fold('brand', 'School Logo, Signature &amp; Address (for PDFs)', form('school/profile',
        field('School address', 'address', `maxlength="200" value="${esc(si.address || '')}" optional`) +
        field('Office phone', 'phone', `maxlength="40" value="${esc(si.phone || '')}" optional`) +
        `<label>Upload School Logo<input type="file" accept="image/*" data-img-to="f-logo"></label><input type="hidden" id="f-logo" name="logo_url" value="${esc(si.logo_url || '')}">` +
        `<label>Upload Principal Signature<input type="file" accept="image/*" data-img-to="f-sign"></label><input type="hidden" id="f-sign" name="signature_url" value="${esc(si.signature_url || '')}">`,
        'Save School Branding', { ok: 'School branding saved' }))}` };
  },

  students() {
    const c = D.classes.find((x) => x.id === ui.cls) || D.classes[0];
    const teachers = D.staff.filter((t) => t.role === 'teacher' && t.active);
    const list = c ? D.students.filter((s) => s.class_id === c.id) : [];
    const routes = D.routes || [];
    return { ...(list.length ? { stage: 'room', room: { title: c.name, kids: list } } : mine()), html: `<h2>Students</h2>
      ${D.classes.length ? choose('Class', '', D.classes.map((x) => [x.id, `${x.name}, ${x.students} students`]), c.id, 'cls') + `<div style="height:12px"></div>` + choose('Class teacher', '', [['', teachers.length ? 'No one yet' : 'Add a teacher in Staff first'], ...teachers.map((t) => [t.id, t.name])], c.teacher_id, 'teacher') : ''}
      <div style="height:14px"></div>
      ${fold('class', 'Add a class', form('classes/add', field('Class name', 'name', 'maxlength="20" placeholder="5B"', 'cname'), 'Add class', { ok: 'Class added' }))}
      ${c ? fold('one', `Add a student to ${esc(c.name)}`, form('students/add', `<div class="two">${field('Roll number', 'roll', 'type="number" min="1" max="9999" inputmode="numeric"')}${field('Student’s name', 'name', 'maxlength="80"', 'sname')}</div>` + field('Parent’s name', 'parent', 'maxlength="80"') + field('Parent’s mobile number', 'phone', LOGIN + ' inputmode="tel"'), 'Add student', { body: { class: c.id }, ok: 'Student added' }))
        + fold('many', `Paste many students into ${esc(c.name)}`, form('students/import', '<p class="note">One child on each line, copied from Excel or typed with commas: roll number, student, parent, parent’s mobile.</p><label for="f-lines">Students<textarea id="f-lines" name="lines" required placeholder="1, Student name, Parent name, 10-digit mobile"></textarea></label>', 'Add them all', { body: { class: c.id }, ok: 'Students added' })) : ''}
      ${D.classes.length > 1 && list.length ? fold('promote', `Promote ${esc(c.name)} to next class`, form('students/promote', choose('Move to class', 'to_class', D.classes.filter((x) => x.id !== c.id).map((x) => [x.id, x.name])) + `<label class="checkrow"><input type="checkbox" name="renumber" checked>Auto-renumber if roll numbers clash</label>`, `Promote all ${list.length} students`, { body: { from_class: c.id }, ok: 'Students promoted' })) : ''}
      <ul class="list">${list.map((s) => `<li><span>${s.roll}. ${esc(s.name)}<br><small>${esc(s.parent)}, ${esc(s.phone)}${s.admission_no ? ' &bull; Adm: ' + esc(s.admission_no) : ''}${s.student_login ? ' &bull; Student ID: ' + esc(s.student_login) : ''}${s.route_name ? ' &bull; Bus: ' + esc(s.route_name) : ''}</small></span>${ui.kid === s.id ? `<div class="row">
        <button type="button" data-sprof="${s.id}">Photo &amp; Profile</button>
        ${s.student_user_id ? act('Reset student login', 'users/reset', { id: s.student_user_id }, { sure: 'Yes, replace student password' }) : `<button type="button" data-slogin="${s.id}">Make student login</button>`}
        ${routes.length ? `<button type="button" data-sroute="${s.id}">Assign bus</button>` : ''}
        ${act('New password for parent', 'users/reset', { id: s.parent_id }, { sure: 'Yes, replace it' })}
        ${act('Remove', 'students/remove', { id: s.id }, { cls: 'danger', ok: s.name + ' removed', undo: 'students/back' })}
      </div>
      ${ui.sprof === s.id ? form('students/profile',
        `<div class="two">${field('Admission No.', 'admission_no', `maxlength="40" value="${esc(s.admission_no || '')}" optional`)}${field('DOB', 'dob', `type="date" value="${esc(s.dob || '')}" optional`)}</div>` +
        `<div class="two">${field('Blood Group', 'blood_group', `maxlength="15" placeholder="O+" value="${esc(s.blood_group || '')}" optional`)}${field('Address', 'address', `maxlength="200" value="${esc(s.address || '')}" optional`)}</div>` +
        `<label>Student Photo<input type="file" accept="image/*" data-img-to="f-sphoto-${s.id}"></label><input type="hidden" id="f-sphoto-${s.id}" name="photo_url" value="">`,
        'Save Profile', { body: { id: s.id }, ok: 'Profile updated' }) : ''}
      ${ui.slogin === s.id ? form('students/login', field('Student mobile number or email', 'login', LOGIN), 'Create Student Login', { body: { id: s.id }, ok: 'Student login created' }) : ''}
      ${ui.sroute === s.id ? form('students/route', choose('Bus route', 'route', [['', 'No bus'], ...routes.map((r) => [r.id, `${r.name} (${r.bus_no})`])], s.route_id) + field('Stop name', 'stop', `maxlength="60" value="${esc(s.stop_name || '')}" optional`), 'Save bus', { body: { id: s.id }, ok: 'Bus updated' }) : ''}` : `<button data-kid="${s.id}">More</button>`}</li>`).join('')}</ul>` };
  },

  staff() {
    const attMap = new Map((D.staff_attendance || []).map((a) => [a.user_id, a.status]));
    const activeStaff = D.staff.filter((p) => p.active);
    const slips = D.salary_slips || [];
    return { ...mine(), html: `<h2>Staff</h2>${fold('staff', 'Add teacher, accountant, driver or librarian', form('staff/add', field('Name', 'name', 'maxlength="80"') + field('Mobile number or email', 'login', LOGIN) + choose('Role', 'role', [['teacher', 'Teacher'], ['accountant', 'Accountant'], ['driver', 'Bus Driver'], ['librarian', 'Librarian']]), 'Add person', { ok: 'Person added' }))}
      <ul class="list">${D.staff.map((p) => { const has = D.classes.filter((c) => c.teacher_id === p.id).map((c) => c.name).join(', '); const label = p.role === 'teacher' ? 'Teacher' + (has ? ' of ' + esc(has) : ', no class yet') : p.role[0].toUpperCase() + p.role.slice(1); const st = attMap.get(p.id); return `<li><span>${esc(p.name)}<br><small>${label}, ${esc(p.login)}</small></span>${st ? `<span class="pill ${st === 'Absent' ? 'due' : ''}">${esc(st)}</span>` : ''}${p.active ? '' : '<span class="pill stop">Left</span>'}${ui.kid === p.id ? `<div class="row">
        ${p.active ? ['Present', 'Absent', 'Half-day', 'Leave'].map((s) => act(s, 'staff/attendance', { user: p.id, status: s }, { cls: st === s ? 'main' : '', ok: `${p.name}: ${s}` })).join('') : ''}
        ${act('New password', 'users/reset', { id: p.id }, { sure: 'Yes, replace it' })}
        ${p.active ? act('Stop their login', 'staff/on', { id: p.id, value: false }, { cls: 'danger', sure: 'Yes, stop it', ok: 'Login stopped' }) : act('Allow login again', 'staff/on', { id: p.id, value: true }, { ok: 'Login works again' })}
      </div>` : `<button data-kid="${p.id}">More</button>`}</li>`; }).join('') || '<li>No staff yet.</li>'}</ul>
      <h2>Payroll &amp; Salary Slips</h2>
      ${activeStaff.length ? fold('sal', 'Create salary slip', form('salary/add',
        `<div class="two">${choose('Staff member', 'user', activeStaff.map((p) => [p.id, `${p.name} (${p.role})`]))}${field('Month (YYYY-MM)', 'month', `maxlength="7" value="${D.today.slice(0, 7)}"`)}</div>` +
        `<div class="two">${field('Basic, ₹', 'basic', 'type="number" min="0"')}${field('Bonus, ₹', 'bonus', 'type="number" min="0" value="0"')}</div>` +
        `<div class="two">${field('Deduction, ₹', 'deduction', 'type="number" min="0" value="0"')}${choose('Method', 'method', ['Bank transfer', 'UPI', 'Cash', 'Cheque'].map((m) => [m, m]))}</div>`,
        'Save &amp; Issue Slip', { ok: 'Salary slip issued' })) : ''}
      ${slips.length ? `<ul class="list">${slips.map((p) => `<li><span><strong>${esc(p.staff_name)}</strong> (${esc(p.month)})<br><small>Net ${rs(p.net)} &bull; Paid ${day(p.paid_on)} via ${esc(p.method)}</small></span><button type="button" data-print="salary" data-payload="${js(p)}">Slip PDF</button></li>`).join('')}</ul>` : '<p>No salary slips issued yet.</p>'}` };
  },

  timetable() {
    const role = D.me.role;
    if (role === 'principal' || role === 'teacher') {
      const teachers = role === 'principal' ? D.staff.filter((t) => t.role === 'teacher' && t.active) : [];
      return { ...mine(), html: `<h2>Timetable</h2>${timetableBlock(D.timetable || [], true, teachers, D.classes)}` };
    }
    if (role === 'parent') {
      return { ...mine(), html: `<h2>Class Timetable</h2>${D.children.map((k) => `<h3>${esc(k.name)} (${esc(k.class)})</h3>${timetableBlock((D.timetable || []).filter((t) => t.class_id === k.class_id))}`).join('') || '<p>No child linked.</p>'}` };
    }
    return { ...mine(), html: `<h2>My Timetable</h2>${D.student ? timetableBlock(D.timetable || []) : '<p>Student profile not linked yet.</p>'}` };
  },

  exams() {
    const role = D.me.role;
    if (role === 'principal' || role === 'teacher') {
      const c = D.classes.find((x) => x.id === ui.cls) || D.classes[0];
      const classExams = (D.exams || []).filter((e) => !c || e.class_id === c.id);
      const selExam = classExams.find((e) => e.id === ui.exam) || classExams[0];
      const classStudents = selExam ? D.students.filter((s) => s.class_id === selExam.class_id) : [];
      return { ...mine(), html: `<h2>Exams &amp; Report Cards</h2>
        ${D.classes.length ? fold('exam', 'Create an exam', form('exams/add', choose('Class', 'class', D.classes.map((x) => [x.id, x.name]), c?.id) + field('Exam name', 'title', 'maxlength="60" placeholder="Mid-Term 2026"') + `<div class="two">${field('Date', 'exam_date', 'type="date"')}${field('Max marks', 'max_marks', 'type="number" min="1" max="1000" value="100"')}</div>`, 'Create exam', { ok: 'Exam created' })) : '<p>Add a class first.</p>'}
        ${classExams.length ? fold('marks', 'Enter subject marks', `
          ${choose('Exam', '', classExams.map((e) => [e.id, `${e.title} (${e.class})`]), selExam?.id, 'exam')}
          ${selExam && classStudents.length ? form('exams/marks',
            `<div class="two">${field('Subject', 'subject', 'maxlength="50" placeholder="Science"')}${field('Max marks', 'max_marks', `type="number" min="1" max="1000" value="${selExam.max_marks}"`)}</div>` +
            `<div class="stack2">${classStudents.map((s) => `<label>${s.roll}. ${esc(s.name)}<input type="number" min="0" max="1000" required data-mark-student="${s.id}" placeholder="Marks"></label>`).join('')}</div>`,
            'Save marks', { body: { exam: selExam.id }, ok: 'Marks saved', extra: 'data-marks-form="1"' }) : '<p>No students in this class yet.</p>'}
        `) : ''}
        ${reportCardsSection(D.exams || [], D.exam_marks || [], D.students, true)}` };
    }
    if (role === 'parent') {
      return { ...mine(), html: `<h2>Report Cards</h2>${D.children.map((k) => `<h3>${esc(k.name)} (${esc(k.class)})</h3>${reportCardsSection((D.exams || []).filter((e) => e.class_id === k.class_id), D.exam_marks || [], [k])}`).join('') || '<p>No child linked.</p>'}` };
    }
    return { ...mine(), html: `<h2>My Report Card</h2>${D.student ? reportCardsSection(D.exams || [], D.exam_marks || [], [D.student]) : '<p>Student profile not linked yet.</p>'}` };
  },

  fees() {
    const got = D.classes.reduce((a, c) => a + c.got, 0), asked = D.classes.reduce((a, c) => a + c.asked, 0), q = ui.q.toLowerCase();
    const todayGot = (D.collection_today || []).reduce((a, r) => a + r.total, 0);
    const dues = D.dues.filter((d) => (d.name + ' ' + d.class + ' ' + d.title).toLowerCase().includes(q));
    return { ...(asked ? { stage: 'bars', bars: bars() } : mine()), html: `<h2>Fees</h2>${asked ? kpiCards([
      ['Total asked', rs(asked), 'net payable', 'fees'],
      ['Collected', rs(got), `${asked ? Math.round((got / asked) * 100) : 0}% received`, 'attendance'],
      ['Still due', rs(asked - got), `${D.dues.length} unpaid`, 'alerts', asked > got],
      ['Today', rs(todayGot), 'daily collection', 'fees'],
    ]) : `<p>${D.students.length ? 'No fee has been added yet.' : 'Add students first, then their fees.'}</p>`}
      ${collectionBox()}
      ${D.students.length ? fold('fee', 'Add a fee', form('fees/add', field('Fee name', 'title', 'maxlength="40" placeholder="Term 1"') + `<div class="two">${field('Amount, ₹', 'amount', 'type="number" min="1" max="10000000" inputmode="numeric"')}${field('Last date', 'due_on', 'type="date"')}</div><div class="two">${field('Discount, ₹', 'discount', 'type="number" min="0" value="0" optional')}${field('Late fine, ₹', 'fine', 'type="number" min="0" value="0" optional')}</div>` + choose('For', 'class', [['', 'The whole school'], ...D.classes.map((c) => [c.id, c.name])]), 'Add fee', { ok: 'Fee added' })) : ''}
      ${D.dues.length ? `<div class="row" style="margin-bottom:12px">${act('Remind All Unpaid Parents', 'fees/remind', {}, { cls: 'main', ok: 'Fee reminders sent' })}<button type="button" data-do="exportDues">Export Dues CSV</button></div>` : ''}
      ${D.dues.length ? '<h2>Still due</h2>' + field('Find a student', 'q', `type="search" data-find placeholder="Name, class or fee" value="${esc(ui.q)}" optional`) : asked ? '<h2>Everyone has paid</h2>' : ''}
      <ul class="list">${dues.slice(0, 100).map((d) => { const net = netOf(d), left = net - d.paid; return `<li><span>${esc(d.name)}, ${esc(d.class)}<br><small>${esc(d.title)}: ${rs(left)} left${d.discount ? ` (Disc ${rs(d.discount)})` : ''}${d.fine ? ` (Fine ${rs(d.fine)})` : ''}, last date ${day(d.due_on)}</small></span>${d.due_on < today() ? '<span class="pill due">Late</span>' : ''}<div class="row">
        ${ui.pay === d.id ? form('payments/add', `<div class="two">${field('Amount, ₹', 'amount', `type="number" min="1" max="${left}" value="${left}" inputmode="numeric"`, 'pay')}${choose('Paid by', 'method', ['Cash', 'UPI', 'Cheque', 'Bank transfer'].map((m) => [m, m]))}</div>`, 'Record payment', { body: { fee: d.id } }) : `<button data-pay="${d.id}">Take payment</button>`}
        <button type="button" data-adj="${d.id}">Disc / Fine</button>
        ${d.parent_phone ? `<a class="btn" href="https://wa.me/91${esc(d.parent_phone)}?text=${encodeURIComponent(`Namaste, fee ${d.title} of ₹${left} for ${d.name} (${d.class}) is due on ${d.due_on}. - ${D.me.school}`)}" target="_blank">WhatsApp</a>` : ''}
      </div>
      ${ui.adj === d.id ? form('fees/adjust', `<div class="two">${field('Discount, ₹', 'discount', `type="number" min="0" max="${d.amount}" value="${d.discount || 0}"`)}${field('Late fine, ₹', 'fine', `type="number" min="0" value="${d.fine || 0}"`)}</div>`, 'Update Fee', { body: { fee: d.id }, ok: 'Fee updated' }) : ''}
      </li>`; }).join('')}</ul>${dues.length > 100 ? `<p class="note" style="margin-top:12px">Showing 100 of ${num(dues.length)}. Search to find the rest.</p>` : ''}
      ${D.payments.length ? `<h2>Latest receipts</h2><ul class="list">${D.payments.map((p) => `<li><span>Receipt ${p.receipt}, ${rs(p.amount)}<br><small>${esc(p.name)}, ${esc(p.title)}, ${p.method}, ${day(p.day)}, taken by ${esc(p.by)}</small></span>${p.cancelled ? '<span class="pill stop">Cancelled</span>' : `<button type="button" data-print="receipt" data-payload="${js(p)}">Receipt PDF</button>` + (D.me.role === 'principal' ? act('Cancel', 'payments/cancel', { id: p.id }, { cls: 'danger', sure: 'Yes, cancel it', ok: 'Receipt cancelled' }) : '')}</li>`).join('')}</ul>` : ''}` };
  },

  sfees() {
    if (!D.student) return { ...mine(), html: '<h2>No student linked</h2><p>Ask the school office to link your login.</p>' };
    const fees = D.fees || [], left = fees.reduce((a, f) => a + netOf(f) - f.paid, 0), got = D.payments || [];
    return { ...mine(), html: `<h2>My Fees</h2>
      <div class="fact"><span class="big">${left ? rs(left) + ' due' : fees.length ? 'All paid' : 'No fees yet'}</span></div>
      ${fees.filter((f) => f.paid < netOf(f)).map((f) => { const rem = netOf(f) - f.paid; return `<div class="fact">
        <strong>${esc(f.title)}</strong> — ${rs(rem)} due by ${day(f.due_on)}${f.discount ? ` (Disc ${rs(f.discount)})` : ''}${f.fine ? ` (Fine ${rs(f.fine)})` : ''}
        ${ui.payOnline === f.id
          ? form('payments/online', `<div class="two">${field('Amount, ₹', 'amount', `type="number" min="1" max="${rem}" value="${rem}"`)}${choose('Pay via', 'method', [['UPI', 'UPI / QR (Instant)'], ['NetBanking', 'NetBanking / Card']])}</div>`, 'Pay Now', { body: { fee: f.id }, ok: 'Payment successful!' })
          : `<div style="margin-top:8px"><button type="button" class="main" data-payonline="${f.id}">Pay Online (UPI)</button></div>`}
      </div>`; }).join('')}
      ${got.length ? `<h2>Payment Receipts</h2><ul class="list">${got.map((p) => `<li><span>Receipt #${p.receipt}, ${rs(p.amount)}<br><small>${esc(p.title)}, ${p.method}, ${day(p.day)}</small></span><button type="button" data-print="receipt" data-payload="${js({ ...p, student: D.student.name, class: D.student.class })}">Receipt PDF</button></li>`).join('')}</ul>` : ''}` };
  },

  campus() {
    const drivers = D.staff.filter((s) => s.role === 'driver' && s.active);
    const routes = D.routes || [], books = D.books || [], issues = D.book_issues || [];
    return { ...mine(), html: `<h2>School Bus Routes</h2>
      ${fold('route', 'Add a bus route', form('routes/add', `<div class="two">${field('Route name', 'name', 'maxlength="50" placeholder="Route 1 - North"')}${field('Bus number', 'bus_no', 'maxlength="25" placeholder="UP78 AB 1234"')}</div>` + field('Stops (comma separated)', 'stops', 'maxlength="300" placeholder="Station, Civil Lines, School" optional') + (drivers.length ? choose('Driver', 'driver', [['', 'Assign later'], ...drivers.map((d) => [d.id, d.name])]) : ''), 'Add route', { ok: 'Route added' }))}
      <ul class="list">${routes.map((r) => `<li><span><strong>${esc(r.name)}</strong> (${esc(r.bus_no)})<br><small>Driver: ${esc(r.driver || 'Unassigned')} &bull; Riders: ${r.riders}${r.stops ? '<br>Stops: ' + esc(r.stops) : ''}</small></span><span class="pill ${r.status === 'On route' ? 'due' : ''}">${esc(r.status)}</span>
      <div class="row">${ROUTE_STATES.map((st) => act(st, 'routes/status', { id: r.id, status: st }, { cls: r.status === st ? 'main' : '', ok: 'Bus status updated' })).join('')}</div></li>`).join('') || '<li>No bus routes yet.</li>'}</ul>
      <h2>Library</h2>
      ${fold('book', 'Add a book', form('books/add', field('Title', 'title', 'maxlength="100"') + `<div class="two">${field('Author', 'author', 'maxlength="80"')}${field('Copies', 'copies', 'type="number" min="1" max="500" value="1"')}</div>` + field('ISBN (optional)', 'isbn', 'maxlength="30" optional'), 'Add book', { ok: 'Book added' }))}
      ${books.length && D.students.length ? fold('issue', 'Issue a book to student', form('books/issue', choose('Book', 'book', books.filter((b) => b.copies > b.out_count).map((b) => [b.id, `${b.title} (${b.copies - b.out_count} left)`])) + choose('Student', 'student', D.students.map((s) => [s.id, `${s.name} (Roll ${s.roll})`])) + field('Due date', 'due_on', 'type="date"'), 'Issue book', { ok: 'Book issued' })) : ''}
      <ul class="list">${issues.map((i) => `<li><span><strong>${esc(i.title)}</strong> &rarr; ${esc(i.student)} (${esc(i.class)})<br><small>Issued ${day(i.issued_on)} &bull; Due ${day(i.due_on)}${i.returned_on ? ' &bull; Returned ' + day(i.returned_on) : ''}</small></span>${i.returned_on ? '<span class="pill">Returned</span>' : act('Mark returned', 'books/return', { id: i.id }, { cls: 'main', ok: 'Book returned' })}</li>`).join('') || '<li>No library issues yet.</li>'}</ul>` };
  },

  requests() {
    const role = D.me.role;
    const leaves = D.leaves || [], certs = D.certificates || [], enquiries = D.enquiries || [];
    if (role === 'principal') {
      return { ...mine(), html: `<h2>Leave Applications</h2>
        <ul class="list">${leaves.map((l) => `<li><span><strong>${esc(l.student)}</strong> (${esc(l.class)})<br><small>${day(l.from_day)} to ${day(l.to_day)}: ${esc(l.reason)}</small></span><span class="pill ${l.status === 'Rejected' ? 'stop' : l.status === 'Pending' ? 'due' : ''}">${l.status}</span>${l.status === 'Pending' ? `<div class="row">${act('Approve', 'leaves/decide', { id: l.id, status: 'Approved' }, { cls: 'main', ok: 'Leave approved' })}${act('Reject', 'leaves/decide', { id: l.id, status: 'Rejected' }, { cls: 'danger', ok: 'Leave rejected' })}</div>` : ''}</li>`).join('') || '<li>No leave applications yet.</li>'}</ul>
        <h2>Certificate Requests (Bonafide / TC)</h2>
        <ul class="list">${certs.map((k) => `<li><span><strong>${k.kind}: ${esc(k.student)}</strong> (${esc(k.class)})<br><small>${esc(k.reason)}${k.cert_no ? ' &bull; Cert #' + k.cert_no : ''}</small></span><span class="pill ${k.status === 'Rejected' ? 'stop' : k.status === 'Pending' ? 'due' : ''}">${k.status}</span>${k.status === 'Pending' ? `<div class="row">${act('Issue Certificate', 'certificates/decide', { id: k.id, status: 'Issued' }, { cls: 'main', ok: 'Certificate issued' })}${act('Reject', 'certificates/decide', { id: k.id, status: 'Rejected' }, { cls: 'danger', ok: 'Request rejected' })}</div>` : k.status === 'Issued' ? `<button type="button" data-print="cert" data-payload="${js({ cert: k, studentName: k.student, className: k.class, roll: k.roll })}">Print PDF</button>` : ''}</li>`).join('') || '<li>No certificate requests yet.</li>'}</ul>
        <h2>New Admission Enquiries</h2>
        ${fold('enq', 'Add admission enquiry', form('enquiries/add', `<div class="two">${field('Student name', 'student_name', 'maxlength="80"')}${field('Applying for class', 'applying_class', 'maxlength="30" placeholder="Class 6"')}</div><div class="two">${field('Parent name', 'parent_name', 'maxlength="80"')}${field('Phone', 'phone', LOGIN + ' inputmode="tel"')}</div>` + field('Notes', 'notes', 'maxlength="250" optional'), 'Save Enquiry', { ok: 'Enquiry saved' }))}
        <ul class="list">${enquiries.map((e) => `<li><span><strong>${esc(e.student_name)}</strong> (${esc(e.applying_class)})<br><small>${esc(e.parent_name)}, ${esc(e.phone)}${e.notes ? ' &bull; ' + esc(e.notes) : ''} (${day(e.day)})</small></span><span class="pill ${e.status === 'New' ? 'due' : ''}">${esc(e.status)}</span><div class="row">${['Contacted', 'Visited', 'Admitted', 'Closed'].map((st) => act(st, 'enquiries/status', { id: e.id, status: st }, { cls: e.status === st ? 'main' : '', ok: 'Updated' })).join('')}</div></li>`).join('') || '<li>No enquiries yet.</li>'}</ul>` };
    }
    const kids = role === 'parent' ? D.children : (D.student ? [D.student] : []);
    if (!kids.length) return { ...mine(), html: '<h2>No student linked</h2>' };
    return { ...mine(), html: `<h2>Leave Applications</h2>
      ${fold('leave', 'Apply for leave', form('leaves/apply', (role === 'parent' ? choose('Child', 'student', kids.map((k) => [k.id, k.name])) : '') + `<div class="two">${field('From', 'from_day', 'type="date"')}${field('To', 'to_day', 'type="date"')}</div>` + '<label for="f-lreason">Reason<textarea id="f-lreason" name="reason" maxlength="300" required></textarea></label>', 'Submit Leave', { ok: 'Leave sent' }))}
      <ul class="list">${leaves.map((l) => `<li><span>${l.student ? `<strong>${esc(l.student)}</strong>: ` : ''}${day(l.from_day)} to ${day(l.to_day)}<br><small>${esc(l.reason)}</small></span><span class="pill ${l.status === 'Rejected' ? 'stop' : l.status === 'Pending' ? 'due' : ''}">${l.status}</span></li>`).join('') || '<li>No leaves applied yet.</li>'}</ul>
      <h2>Bonafide &amp; TC Certificates</h2>
      ${fold('cert', 'Request a certificate', form('certificates/request', (role === 'parent' ? choose('Child', 'student', kids.map((k) => [k.id, k.name])) : '') + choose('Type', 'kind', [['Bonafide', 'Bonafide Certificate'], ['TC', 'Transfer Certificate (TC)']]) + field('Purpose / Reason', 'reason', 'maxlength="250" placeholder="Scholarship / Bank / Transfer"'), 'Request Certificate', { ok: 'Request sent' }))}
      <ul class="list">${certs.map((k) => { const st = kids.find((x) => x.id === k.student_id) || kids[0]; return `<li><span><strong>${k.kind}</strong>${k.student ? ` (${esc(k.student)})` : ''}<br><small>${esc(k.reason)}${k.cert_no ? ' &bull; Cert #' + k.cert_no : ''}</small></span><span class="pill ${k.status === 'Rejected' ? 'stop' : k.status === 'Pending' ? 'due' : ''}">${k.status}</span>${k.status === 'Issued' ? `<button type="button" data-print="cert" data-payload="${js({ cert: k, studentName: st.name, className: st.class, roll: st.roll })}">Download PDF</button>` : ''}</li>`; }).join('') || '<li>No certificate requests yet.</li>'}</ul>` };
  },

  leaves() {
    const leaves = D.leaves || [];
    return { ...mine(), html: `<h2>Class Leave Requests</h2>
      <ul class="list">${leaves.map((l) => `<li><span><strong>${esc(l.student)}</strong> (${esc(l.class)}, Roll ${l.roll})<br><small>${day(l.from_day)} to ${day(l.to_day)}: ${esc(l.reason)}</small></span><span class="pill ${l.status === 'Rejected' ? 'stop' : l.status === 'Pending' ? 'due' : ''}">${l.status}</span>${l.status === 'Pending' ? `<div class="row">${act('Approve', 'leaves/decide', { id: l.id, status: 'Approved' }, { cls: 'main', ok: 'Leave approved' })}${act('Reject', 'leaves/decide', { id: l.id, status: 'Rejected' }, { cls: 'danger', ok: 'Leave rejected' })}</div>` : ''}</li>`).join('') || '<li>No leave requests for your classes.</li>'}</ul>` };
  },

  attendance() {
    const c = D.classes.find((x) => x.id === ui.cls) || D.classes[0];
    if (!c) return { ...mine(), html: '<h2>No class yet</h2><p>Ask the principal to make you a class teacher.</p>' };
    const list = D.students.filter((s) => s.class_id === c.id);
    const mode = ui.attMode || 'daily';
    if (mode === 'subject') {
      const subAbsent = (ui.subAbsent || []).filter((x) => list.some((s) => s.id === x));
      app.absent = subAbsent;
      return { ...(list.length ? { stage: 'room', room: { title: c.name, kids: list } } : mine()), html: `<h2>${esc(c.name)}, ${day(D.today)}</h2>
        <div class="seg"><button type="button" data-attmode="daily" aria-pressed="false">Daily Roll</button><button type="button" data-attmode="subject" aria-pressed="true">Subject / Lecture</button></div>
        ${D.classes.length > 1 ? choose('Class', '', D.classes.map((x) => [x.id, x.name]), c.id, 'cls') : ''}
        ${list.length ? `
          <div class="two" style="margin-top:10px">${field('Subject', 'sub', `maxlength="50" placeholder="Physics" value="${esc(ui.subName || '')}" data-subname`, 'subname')}${field('Period #', 'per', `type="number" min="1" max="12" value="${esc(ui.subPeriod || '1')}" data-subperiod`, 'subperiod')}</div>
          <p style="margin-top:10px">Tap absent students for this lecture:</p>
          <div class="kids">${list.map((s) => `<button data-smark="${s.id}" aria-pressed="${subAbsent.includes(s.id)}">${s.roll}. ${esc(s.name)}</button>`).join('')}</div>
          <button class="main" style="width:100%" data-do="sendSubAtt">Save Subject Attendance (${list.length - subAbsent.length}/${list.length} present)</button>` : '<p>No students in this class.</p>'}` };
    }
    const sent = list.length > 0 && list.every((s) => s.present !== null);
    const saved = list.filter((s) => s.present === false).map((s) => s.id), absent = (ui.absent[c.id] || saved).filter((x) => list.some((s) => s.id === x));
    app.absent = absent; const same = sent && absent.length === saved.length && absent.every((x) => saved.includes(x));
    return { ...(list.length ? { stage: 'room', room: { title: c.name, kids: list } } : mine()), html: `<h2>${esc(c.name)}, ${day(D.today)}</h2>
      <div class="seg"><button type="button" data-attmode="daily" aria-pressed="true">Daily Roll</button><button type="button" data-attmode="subject" aria-pressed="false">Subject / Lecture</button></div>
      ${D.classes.length > 1 ? choose('Class', '', D.classes.map((x) => [x.id, x.name]), c.id, 'cls') : ''}
      ${list.length ? `<p>Tap whoever is absent, here or in the room.</p><div class="kids">${list.map((s) => `<button data-mark="${s.id}" aria-pressed="${absent.includes(s.id)}">${s.roll}. ${esc(s.name)}</button>`).join('')}</div><p style="font-weight:700;margin-bottom:12px">${list.length - absent.length} present, ${absent.length} absent</p>
      <button class="main" style="width:100%" data-post="attendance" data-body="${js({ class: c.id, absent })}" data-ok="Attendance sent" ${same ? 'disabled' : ''}>${same ? 'Attendance sent' : sent ? 'Send the change' : 'Send attendance'}</button>` : '<p>This class has no students yet. The principal adds them.</p>'}` };
  },

  notices() {
    const role = D.me.role, write = role === 'principal' || (role === 'teacher' && D.classes.length);
    return { ...(role === 'parent' || role === 'student' ? { stage: 'ride' } : mine()), html: `<h2>${role === 'teacher' ? 'Homework and notices' : 'Notices'}</h2>${write ? form('notices', (role === 'teacher' ? `<div class="two">${choose('Class', 'class', D.classes.map((c) => [c.id, c.name]))}${choose('Type', 'kind', [['Homework', 'Homework'], ['Notice', 'Notice']])}</div>` : choose('For', 'class', [['', 'Everyone in the school'], ...D.classes.map((c) => [c.id, c.name])])) + '<label for="f-body">Message<textarea id="f-body" name="body" maxlength="1000" required></textarea></label><label>Attach Photo or PDF Worksheet (optional)<input type="file" accept="image/*,application/pdf" data-att-to="notice"></label><input type="hidden" id="f-att-data" name="attachment_data"><input type="hidden" id="f-att-name" name="attachment_name">', 'Send', { ok: 'Sent' }) + '<h2>Sent earlier</h2>' : ''}${notices(D.notices || [])}` };
  },

  child() {
    if (!D.children.length) return { ...mine(), html: '<h2>No child is linked to this login</h2><p>Ask the school office to add your child with this mobile number.</p>' };
    const unread = (D.notifications || []).filter((n) => !n.read).length;
    return { stage: 'ride', html: D.children.map((k) => {
      const fees = D.fees.filter((f) => f.student_id === k.id), left = fees.reduce((a, f) => a + netOf(f) - f.paid, 0), got = D.payments.filter((p) => p.student_id === k.id), work = D.notices.find((n) => n.kind === 'Homework' && n.class === k.class);
      const subAtt = (D.subject_attendance || []).filter((a) => a.student_id === k.id);
      const books = (D.book_issues || []).filter((b) => b.student_id === k.id && !b.returned_on);
      return `${idCardHtml(k)}
        ${kpiCards([
          ['Today', k.present === null ? 'Pending' : k.present ? 'In school' : 'Absent', k.days ? `${k.came}/${k.days} days this mo.` : '', 'attendance', k.present === false],
          ['Fees due', left ? rs(left) : 'Clear', `${fees.length} fee items`, 'fees', left > 0],
          ['Bus', k.route_status || 'None', k.route_name || 'Self commute', 'route'],
          ['Alerts', num(unread), 'school updates', 'alerts', unread > 0],
        ])}
        <div class="fact"><h3>Attendance Calendar</h3>${k.present === false ? '<p class="err">Marked absent today. Contact office if wrong.</p>' : ''}${attendanceCalendar(D.attendance_log, k.id)}</div>
        ${k.route_name ? `<div class="fact"><h3>School Bus</h3><span class="big">${esc(k.route_status)}</span>${esc(k.route_name)} (${esc(k.bus_no)})${k.stop_name ? ' &bull; Stop: ' + esc(k.stop_name) : ''}${k.route_note ? '<br>' + esc(k.route_note) : ''}${k.route_updated ? '<br><small>Updated ' + esc(k.route_updated) + '</small>' : ''}</div>` : ''}
        <div class="fact"><h3>Fees</h3><span class="big">${left ? rs(left) + ' due' : fees.length ? 'All paid' : 'No fees yet'}</span>
        ${fees.filter((f) => f.paid < netOf(f)).map((f) => { const rem = netOf(f) - f.paid; return `<div style="margin-top:8px">${esc(f.title)}: ${rs(rem)} by ${day(f.due_on)}${f.discount ? ` (Disc ${rs(f.discount)})` : ''}${f.fine ? ` (Fine ${rs(f.fine)})` : ''}
          ${ui.payOnline === f.id
            ? form('payments/online', `<div class="two">${field('Amount, ₹', 'amount', `type="number" min="1" max="${rem}" value="${rem}"`)}${choose('Pay via', 'method', [['UPI', 'UPI / QR (Instant)'], ['NetBanking', 'NetBanking / Card']])}</div>`, 'Pay Now', { body: { fee: f.id }, ok: 'Payment successful!' })
            : `<div><button type="button" class="main" style="margin-top:6px" data-payonline="${f.id}">Pay Online (UPI)</button></div>`}
        </div>`; }).join('')}
        ${got.length ? fold('r' + k.id, 'Receipts &amp; PDFs', `<ul class="list">${got.map((p) => `<li><span>Receipt ${p.receipt}, ${rs(p.amount)}<br><small>${esc(p.title)}, ${p.method}, ${day(p.day)}</small></span><button type="button" data-print="receipt" data-payload="${js({ ...p, student: k.name, class: k.class })}">Receipt PDF</button></li>`).join('')}</ul>`) : ''}</div>
        <div class="fact"><h3>Latest homework</h3>${work ? `${esc(work.body)}<br><small>${day(work.day)}</small>` : 'None yet.'}</div>
        ${subAtt.length ? `<div class="fact"><h3>Lecture attendance</h3><ul class="list">${subAtt.slice(0, 8).map((a) => `<li><span>${esc(a.subject)} (P${a.period_no})<br><small>${day(a.day)}</small></span><span class="pill ${a.present ? '' : 'due'}">${a.present ? 'Present' : 'Absent'}</span></li>`).join('')}</ul></div>` : ''}
        ${books.length ? `<div class="fact"><h3>Library books issued</h3><ul class="list">${books.map((b) => `<li><span>${esc(b.title)}<br><small>Due ${day(b.due_on)}</small></span></li>`).join('')}</ul></div>` : ''}`; }).join('') };
  },

  portal() {
    const s = D.student;
    if (!s) return { ...mine(), html: '<h2>No student profile linked</h2><p>Ask the school office to link your login.</p>' };
    const subAtt = D.subject_attendance || [], books = (D.book_issues || []).filter((b) => !b.returned_on);
    const left = (D.fees || []).reduce((a, f) => a + netOf(f) - f.paid, 0);
    const unread = (D.notifications || []).filter((n) => !n.read).length;
    return { stage: 'ride', html: `${idCardHtml(s)}
      ${kpiCards([
        ['Today', s.present === null ? 'Pending' : s.present ? 'Present' : 'Absent', s.days ? `${s.came}/${s.days} days this mo.` : '', 'attendance', s.present === false],
        ['Fees due', left ? rs(left) : 'Clear', `${(D.fees || []).length} fee items`, 'fees', left > 0],
        ['Bus', s.route_status || 'None', s.route_name || 'Self commute', 'route'],
        ['Alerts', num(unread), 'unread updates', 'alerts', unread > 0],
      ])}
      <div class="fact"><h3>Attendance Calendar</h3>${attendanceCalendar(D.attendance_log, s.id)}</div>
      <div class="fact"><h3>Fees Balance</h3><span class="big">${left ? rs(left) + ' due' : 'Clear'}</span><a href="#app-sfees">Open Fees &amp; Online Pay</a></div>
      ${s.route_name ? `<div class="fact"><h3>My Bus</h3><span class="big">${esc(s.route_status)}</span>${esc(s.route_name)} (${esc(s.bus_no)})${s.stop_name ? ' &bull; Stop: ' + esc(s.stop_name) : ''}${s.route_note ? '<br>' + esc(s.route_note) : ''}</div>` : ''}
      ${subAtt.length ? `<div class="fact"><h3>Subject / Lecture Attendance</h3><ul class="list">${subAtt.slice(0, 12).map((a) => `<li><span>${esc(a.subject)} (P${a.period_no})<br><small>${day(a.day)}</small></span><span class="pill ${a.present ? '' : 'due'}">${a.present ? 'Present' : 'Absent'}</span></li>`).join('')}</ul></div>` : ''}
      ${books.length ? `<div class="fact"><h3>Issued Library Books</h3><ul class="list">${books.map((b) => `<li><span>${esc(b.title)}<br><small>Due ${day(b.due_on)}</small></span></li>`).join('')}</ul></div>` : ''}` };
  },

  route() {
    const routes = D.routes || [], riders = D.riders || [];
    if (!routes.length) return { stage: 'ride', html: '<h2>No bus route assigned</h2><p>Ask the principal to assign your bus route.</p>' };
    return { stage: 'ride', html: `<h2>My Bus Routes</h2>${routes.map((r) => {
      const myRiders = riders.filter((s) => s.route_id === r.id);
      return `<div class="fact">
        <h3>${esc(r.name)} &bull; ${esc(r.bus_no)}</h3>
        <span class="big">${esc(r.status)}</span>
        ${r.stops ? `<p><strong>Stops:</strong> ${esc(r.stops)}</p>` : ''}
        <div style="margin-top:10px">${form('routes/status', choose('Update status', 'status', ROUTE_STATES.map((st) => [st, st]), r.status) + field('Checkpoint note (optional)', 'note', `maxlength="120" value="${esc(r.note || '')}" placeholder="Near Civil Lines" optional`), 'Update & Notify Parents', { body: { id: r.id }, ok: 'Bus status updated' })}</div>
        <h3 style="margin-top:16px">Students on route (${myRiders.length})</h3>
        <ul class="list">${myRiders.map((s) => `<li><span>${esc(s.name)} (${esc(s.class)})<br><small>Stop: ${esc(s.stop_name || 'School gate')}${s.parent_phone ? ' &bull; ' + esc(s.parent_phone) : ''}</small></span></li>`).join('') || '<li>No riders assigned yet.</li>'}</ul>
      </div>`;
    }).join('')}` };
  },

  library() {
    const books = D.books || [], issues = D.issues || [], students = D.students || [];
    return { ...mine(), html: `<h2>Library</h2>
      ${fold('book', 'Add a book', form('books/add', field('Title', 'title', 'maxlength="100"') + `<div class="two">${field('Author', 'author', 'maxlength="80"')}${field('Copies', 'copies', 'type="number" min="1" max="500" value="1"')}</div>` + field('ISBN (optional)', 'isbn', 'maxlength="30" optional'), 'Add book', { ok: 'Book added' }))}
      ${books.length && students.length ? fold('issue', 'Issue a book', form('books/issue', choose('Book', 'book', books.filter((b) => b.copies > b.out_count).map((b) => [b.id, `${b.title} (${b.copies - b.out_count} left)`])) + choose('Student', 'student', students.map((s) => [s.id, `${s.name} (${s.class}, Roll ${s.roll})`])) + field('Due date', 'due_on', 'type="date"'), 'Issue book', { ok: 'Book issued' })) : ''}
      <h3>Catalog (${books.length})</h3>
      <ul class="list">${books.map((b) => `<li><span><strong>${esc(b.title)}</strong><br><small>${esc(b.author)}${b.isbn ? ' &bull; ISBN ' + esc(b.isbn) : ''}</small></span><span class="pill">${b.copies - b.out_count}/${b.copies} free</span></li>`).join('') || '<li>No books yet.</li>'}</ul>
      <h3 style="margin-top:20px">Issued Books</h3>
      <ul class="list">${issues.map((i) => `<li><span><strong>${esc(i.title)}</strong> &rarr; ${esc(i.student)} (${esc(i.class)})<br><small>Issued ${day(i.issued_on)} &bull; Due ${day(i.due_on)}${i.returned_on ? ' &bull; Returned ' + day(i.returned_on) : ''}</small></span>${i.returned_on ? '<span class="pill">Returned</span>' : act('Return', 'books/return', { id: i.id }, { cls: 'main', ok: 'Book returned' })}</li>`).join('') || '<li>No books issued yet.</li>'}</ul>` };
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
  $('who').hidden = !phone; $('who').textContent = 'Evidyalaya';
  if (page === 'home') { $('bnav').hidden = true; $('more-drawer').hidden = true; $('toggle-3d').hidden = true; Object.assign(app, { schools: SAMPLE_TOWN, sel: null }); town?.sync(false); town?.mount(document.querySelector('[data-stage=home]')); scrolled(); return; }
  let title = 'Evidyalaya', sub = '', tabs = '', bnav = '', moreGrid = '', s = { schools: SAMPLE_TOWN, stage: 'panel', html: '' };
  if (D.offline) s.html = `<h2>Cannot reach Evidyalaya</h2><p>${esc(D.offline)}</p><button class="main" data-do="retry" style="margin-top:16px">Try again</button>`;
  else if (me === undefined) s.html = '<p>Opening…</p>';
  else if (!me && D.setup && hash === 'app-setup' && !phone) { title = 'Welcome'; s.html = `<h2>Make the owner account</h2><p>One-time superadmin setup. Protected by your server SETUP_KEY.</p>${form('setup', field('Your name', 'name', 'maxlength="80" autocomplete="name"') + field('Mobile number or email', 'login', LOGIN) + field('Password, at least 8 characters', 'password', 'type="password" minlength="8" autocomplete="new-password"') + (D.needsKey ? field('Setup key from your server settings', 'key', 'type="password" autocomplete="off"') : ''), 'Make account')}<p class="note" style="margin-top:14px"><a href="#app">Back to Sign in</a></p>`; }
  else if (!me) { title = 'Sign in'; s.html = `<h2>Sign in</h2>${ui.forgot ? `
    <p class="note" style="margin-bottom:12px">Reset password using OTP:</p>
    ${form('otp/request', field('Registered mobile number or email', 'login', LOGIN), 'Send OTP', { ok: 'OTP requested' })}
    <div style="height:16px"></div>
    ${form('otp/verify', field('Mobile number or email', 'login', LOGIN, 'otplog') + field('6-digit OTP', 'code', 'maxlength="10" inputmode="numeric"') + field('New password (min 8 chars)', 'password', 'type="password" minlength="8"', 'otppass'), 'Verify OTP &amp; Sign in', { ok: 'Password reset' })}
    <p class="note" style="margin-top:14px"><button type="button" class="plain" data-do="toggleForgot">Back to Sign in</button></p>`
    : `${form('login', field('Mobile number or email', 'login', 'maxlength="100" autocapitalize="none" autocomplete="username" spellcheck="false"') + field('Password', 'password', 'type="password" autocomplete="current-password"'), 'Sign in')}<p class="note" style="margin-top:18px"><button type="button" class="plain" data-do="toggleForgot">Forgot password? Reset with OTP</button></p>${phone ? '' : `<div class="fact" style="margin-top:20px"><h3>Get the Phone App</h3><p class="note" style="margin:6px 0 12px">Android: download the APK directly. iPhone: open in Safari and tap Share &rarr; Add to Home Screen.</p><a class="btn" href="https://github.com/prince-up/ghanti-/releases/download/v1.1.0/evidyalaya.apk" download="Evidyalaya.apk">Download Android App (.apk)</a></div>`}`}`; }
  else if (me.paused) { title = me.school; s.html = '<h2>This school is paused</h2><p>Nobody can use it until it is running again. Ask the school office.</p>'; }
  else if (me.mustChange) { title = me.school; sub = me.name; s.html = `<h2>Choose your own password</h2><p>Only you will know it.</p>${passwordForm()}`; }
  else {
    const list = TABS[me.role]; let tab = hash.slice(4); if (!Object.hasOwn(list, tab)) tab = Object.keys(list)[0];
    if (ui.tab !== tab) { Object.assign(ui, { tab, q: '', kid: null, pay: null, payOnline: null, adj: null, slogin: null, sroute: null, sprof: null }); }
    const unread = (D.notifications || []).filter((n) => !n.read).length;
    title = me.role === 'owner' ? 'All schools' : me.school; sub = `${me.name}, ${me.role}`;
    tabs = Object.entries(list).map(([k, t]) => `<a href="#app-${k}" ${k === tab ? 'class="on" aria-current="page"' : ''}>${icon(k)}<span>${k === 'alerts' && unread ? `${t} (${unread})` : t}</span></a>`).join('');
    const entries = Object.entries(list);
    const primKeys = PRIMARY_NAV[me.role] || entries.map(([k]) => k);
    const prim = primKeys.filter((k) => list[k]);
    bnav = prim.map((k) => `<a href="#app-${k}" class="${k === tab ? 'on' : ''}">${icon(k)}<span>${esc(list[k])}</span>${k === 'alerts' && unread ? `<span class="bdot">${unread}</span>` : ''}</a>`).join('');
    if (entries.length > prim.length) bnav += `<button type="button" id="more-open">${icon('more')}<span>More</span></button>`;
    moreGrid = entries.map(([k, t]) => `<a href="#app-${k}" class="${k === tab ? 'on' : ''}">${icon(k)}<span>${k === 'alerts' && unread ? `${t} (${unread})` : t}</span></a>`).join('');
    s = { ...(me.role === 'owner' ? { stage: 'panel' } : mine()), ...SCREENS[tab]() };
    if (me.role === 'owner') s.schools = D.schools;
  }
  $('title').textContent = title; $('sub').textContent = sub; $('tabs').innerHTML = tabs; $('side').innerHTML = (inside ? loginsBox() : '') + s.html; dirty = false;
  $('bnav').innerHTML = bnav; $('bnav').hidden = !bnav;
  $('more-grid').innerHTML = moreGrid;
  $('toggle-3d').hidden = !inside; $('toggle-3d').textContent = ui.hide3d ? 'Show 3D' : 'Hide 3D';
  const stageEl = document.querySelector('[data-stage=app]');
  stageEl.hidden = Boolean(inside && ui.hide3d);
  $('work').classList.toggle('wide', Boolean(inside && ui.hide3d));
  if (s.schools) app.schools = s.schools; app.sel = s.sel ?? null; if (s.room) app.room = s.room; if (s.bars) app.bars = s.bars;
  town?.sync(Boolean(ui.landed)); ui.landed = false;
  if (!stageEl.hidden) { town?.mount(stageEl); town?.setMode(s.stage); town?.poke(); }
}
function pick(id) { if (!D.schools) return; Object.assign(ui, { school: id, adding: false, records: null }); render(); }
function mark(id) {
  const c = D.students?.find((s) => s.id === id)?.class_id; if (D.me?.role !== 'teacher' || !c) return;
  if (ui.attMode === 'subject') {
    const now = ui.subAbsent || []; ui.subAbsent = now.includes(id) ? now.filter((x) => x !== id) : [...now, id]; render(); return;
  }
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
    if (path === 'students/promote') ui.open.delete('promote'); if (path === 'timetable/save') ui.open.delete('tt');
    if (path === 'exams/add') { ui.exam = out.id; ui.open.delete('exam'); } if (path === 'exams/marks') ui.open.delete('marks');
    if (path === 'routes/add') ui.open.delete('route'); if (path === 'books/add') ui.open.delete('book'); if (path === 'books/issue') ui.open.delete('issue');
    if (path === 'leaves/apply') ui.open.delete('leave'); if (path === 'certificates/request') ui.open.delete('cert');
    if (path === 'enquiries/add') ui.open.delete('enq'); if (path === 'salary/add') ui.open.delete('sal');
    if (path === 'school/profile') ui.open.delete('brand');
    if (path === 'otp/request') { toast(out.message || 'OTP requested'); button.disabled = false; return; }
    if (path === 'otp/verify') { ui = { open: new Set(), q: '', absent: {} }; if (location.hash !== '#app') location.hash = '#app'; }
    if (path === 'attendance') { delete ui.absent[body.class]; ring(); }
    if (path === 'schools/ask') ui.records = null;
    ui.pay = null; ui.payOnline = null; ui.adj = null; ui.kid = null; ui.slogin = null; ui.sroute = null; ui.sprof = null;
    await load();
    const undo = el.dataset.undo, text = out.receipt ? `Saved. Receipt number ${out.receipt}` : out.reminded !== undefined ? `Sent reminders to ${out.reminded} student(s)` : el.dataset.ok;
    if (text) toast(text, undo && (async () => { try { await call(undo, body); } catch (e) { toast(e.message); } load(); }));
    if (ui.logins) $('side').scrollIntoView({ block: 'nearest' });
  } catch (e) { button.disabled = false; showError(e.message); }
}
document.addEventListener('submit', (e) => {
  const f = e.target.closest('form[data-post]'); if (!f) return; e.preventDefault();
  const err = f.querySelector('.err'); err.hidden = true;
  const payload = { ...JSON.parse(f.dataset.body), ...Object.fromEntries(new FormData(f)) };
  for (const cb of f.querySelectorAll('input[type="checkbox"]')) payload[cb.name] = cb.checked;
  if (f.dataset.marksForm) {
    payload.entries = [...f.querySelectorAll('input[data-mark-student]')].map((inp) => ({ student: +inp.dataset.markStudent, marks: +inp.value }));
  }
  send(f, payload, (m) => { err.textContent = m; err.hidden = false; });
});
const DO = {
  back() { Object.assign(ui, { school: null, adding: false, records: null }); render(); },
  add() { ui.adding = true; render(); $('f-name').focus(); },
  noted() { ui.logins = null; render(); },
  retry() { D = { me: undefined }; load(); },
  toggleForgot() { ui.forgot = !ui.forgot; render(); },
  exportAtt() {
    const stu = new Map((D.students || []).map((s) => [s.id, s]));
    const cls = new Map((D.classes || []).map((c) => [c.id, c.name]));
    const rows = [['Date', 'Class', 'Roll', 'Student', 'Status'], ...(D.attendance_log || []).map((a) => {
      const s = stu.get(a.student_id) || {};
      return [a.day, cls.get(a.class_id) || '', s.roll || '', s.name || a.student_id, a.present ? 'Present' : 'Absent'];
    })];
    downloadCsv(`attendance_${D.today.slice(0, 7)}.csv`, rows);
  },
  exportDues() {
    const rows = [['Student', 'Class', 'Fee', 'Amount', 'Discount', 'Fine', 'Net', 'Paid', 'Due', 'Due Date', 'Parent Phone'],
      ...(D.dues || []).map((d) => [d.name, d.class, d.title, d.amount, d.discount || 0, d.fine || 0, netOf(d), d.paid, netOf(d) - d.paid, d.due_on, d.parent_phone || ''])];
    downloadCsv(`fee_dues_${D.today}.csv`, rows);
  },
  async records() { try { ui.records = (await call('schools/records', { id: ui.school })).students; render(); } catch (e) { toast(e.message); load(); } },
  async copy() {
    const text = ui.logins.map((l) => `${l.name}\nLogin: ${l.login}\nPassword: ${l.password}`).join('\n\n');
    let ok = false; try { await navigator.clipboard.writeText(text); ok = true; } catch { const t = document.createElement('textarea'); t.value = text; document.body.append(t); t.select(); ok = document.execCommand('copy'); t.remove(); }
    toast(ok ? 'Copied' : 'Could not copy. Write them down instead.');
  },
  async sendSubAtt() {
    const c = D.classes.find((x) => x.id === ui.cls) || D.classes[0];
    if (!c) return;
    const subject = $('f-subname')?.value?.trim(), period = +($('f-subperiod')?.value || 1);
    if (!subject) return toast('Enter the subject name first.');
    try {
      await call('attendance/subject', { class: c.id, subject, period, absent: ui.subAbsent || [] });
      ui.subAbsent = []; ring(); await load(); toast('Subject attendance saved');
    } catch (e) { toast(e.message); }
  },
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b || b.type === 'submit' && b.closest('form')) return;
  const d = b.dataset;
  if (d.do) DO[d.do]();
  else if (d.school) pick(+d.school);
  else if (d.mark) { mark(+d.mark); document.querySelector(`[data-mark="${d.mark}"]`)?.focus({ preventScroll: true }); }
  else if (d.smark) { const id = +d.smark, now = ui.subAbsent || []; ui.subAbsent = now.includes(id) ? now.filter((x) => x !== id) : [...now, id]; render(); }
  else if (d.attmode) { ui.attMode = d.attmode; render(); }
  else if (d.kid) { ui.kid = ui.kid === +d.kid ? null : +d.kid; render(); }
  else if (d.slogin) { ui.slogin = +d.slogin; ui.sroute = null; ui.sprof = null; render(); }
  else if (d.sroute) { ui.sroute = +d.sroute; ui.slogin = null; ui.sprof = null; render(); }
  else if (d.sprof) { ui.sprof = +d.sprof; ui.slogin = null; ui.sroute = null; render(); }
  else if (d.pay) { ui.pay = +d.pay; ui.adj = null; render(); $('f-pay').focus(); }
  else if (d.adj) { ui.adj = +d.adj; ui.pay = null; render(); }
  else if (d.payonline) { ui.payOnline = +d.payonline; render(); }
  else if (d.print) {
    const p = JSON.parse(d.payload);
    if (d.print === 'receipt') openPrint(receiptDoc(p), `Receipt_${p.receipt}`, `Fee Receipt #${p.receipt}: ${rs(p.amount)} paid by ${p.student || p.name} for ${p.title}`);
    else if (d.print === 'report') openPrint(reportDoc(p.exam, p.student, p.marks), `ReportCard_${p.student.name}`, `Report Card (${p.exam.title}) for ${p.student.name}`);
    else if (d.print === 'idcard') openPrint(idCardHtml(p, true), `ID_${p.name}`, `Student ID Card: ${p.name} (${p.class})`);
    else if (d.print === 'cert') openPrint(certDoc(p.cert, p.studentName, p.className, p.roll), `${p.cert.kind}_${p.studentName}`, `${p.cert.kind} Certificate #${p.cert.cert_no} for ${p.studentName}`);
    else if (d.print === 'salary') openPrint(salaryDoc(p), `Salary_${p.month}`, `Salary Slip (${p.month}): ${rs(p.net)}`);
  }
  else if (d.post) { if (d.sure && !b.armed) { b.armed = true; b.textContent = d.sure; return; } send(b, JSON.parse(d.body), toast); }
});
document.addEventListener('change', async (e) => {
  if (e.target.dataset.imgTo) {
    const f = e.target.files?.[0]; if (!f) return;
    try { const out = await compressFile(f, false, 340); $(e.target.dataset.imgTo).value = out.data; toast('Image ready'); } catch (err) { toast(err.message); }
  }
  if (e.target.dataset.attTo) {
    const f = e.target.files?.[0]; if (!f) return;
    try { const out = await compressFile(f, true, 900); $('f-att-data').value = out.data; $('f-att-name').value = out.name; toast('Attachment ready: ' + out.name); } catch (err) { toast(err.message); }
  }
});
document.addEventListener('toggle', (e) => { const d = e.target.dataset?.id; if (d) ui.open[e.target.open ? 'add' : 'delete'](d); }, true);
document.addEventListener('input', (e) => {
  dirty = true;
  if ('subname' in e.target.dataset) ui.subName = e.target.value;
  if ('subperiod' in e.target.dataset) ui.subPeriod = e.target.value;
  if ('find' in e.target.dataset) { const at = e.target.selectionStart; ui.q = e.target.value; render(); const f = $('f-q'); f.focus(); f.setSelectionRange(at, at); }
});
document.addEventListener('change', async (e) => {
  if (e.target.id === 'f-cls') { ui.cls = +e.target.value; ui.kid = null; render(); }
  if (e.target.id === 'f-exam') { ui.exam = +e.target.value; render(); }
  if (e.target.id === 'f-teacher') { const cls = +$('f-cls').value; try { await call('classes/teacher', { id: cls, teacher: e.target.value }); toast('Class teacher saved'); } catch (x) { toast(x.message); } load(); }
});
$('out').onclick = async () => { try { await call('logout', {}); } catch (e) { return toast(e.message); } ui = { open: new Set(), q: '', absent: {} }; D = { me: undefined }; load(); };
$('ring').onclick = ring;
$('toggle-3d').onclick = () => { ui.hide3d = !ui.hide3d; render(); };
$('more-close').onclick = () => ($('more-drawer').hidden = true);
$('more-drawer').onclick = (e) => { if (e.target.id === 'more-drawer' || e.target.closest('a')) $('more-drawer').hidden = true; };
$('bnav').onclick = (e) => { if (e.target.closest('#more-open')) $('more-drawer').hidden = false; };

/* ---------- PWA install & offline shell ---------- */
if ('serviceWorker' in navigator && !phone) navigator.serviceWorker.register('/sw.js').catch(() => {});
let deferredInstall = null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); deferredInstall = e;
  const btn = $('install-btn'); if (btn) btn.hidden = false;
});
if ($('install-btn')) $('install-btn').onclick = async () => {
  if (!deferredInstall) return;
  deferredInstall.prompt(); await deferredInstall.userChoice;
  deferredInstall = null; $('install-btn').hidden = true;
};

// Fresh numbers when the app comes back to the front, and every minute, but never while someone is typing.
const refresh = () => { if (!document.hidden && D.me && !dirty && !ui.logins && page === 'app' && !document.querySelector('.side input:focus, .side textarea:focus, .side select:focus')) load(); };
document.addEventListener('visibilitychange', refresh); setInterval(refresh, 60000);

const steps = [...document.querySelectorAll('.step')], MODES = ['hero', 'bus', 'roll', 'fees', 'night'];
function scrolled() { if (page !== 'home') return; let i = 0; steps.forEach((s, j) => { if (s.getBoundingClientRect().top < innerHeight * 0.6) i = j; }); town?.setMode(MODES[i]); town?.poke(); }
addEventListener('hashchange', () => { render(); scrollTo(0, 0); });
addEventListener('scroll', scrolled, { passive: true }); addEventListener('resize', scrolled);
render(); load();
}
