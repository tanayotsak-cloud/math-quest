/* ===== Admin dashboard =====
   ล็อกอินด้วยบัญชี Supabase Auth; ฐานข้อมูลตรวจทุกคำขอว่าอีเมลอยู่ในตาราง admins */
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const TOPIC = Object.fromEntries(TOPICS.map(t => [t.id, t]));
const ST = { none: 'ยังไม่เริ่ม', doing: 'กำลังเรียน', done: 'ผ่านแล้ว' };
const ago = (t) => { const s = Date.now() / 1000 - t; return s < 60 ? 'เมื่อสักครู่' : s < 3600 ? Math.floor(s / 60) + ' นาทีที่แล้ว' : s < 86400 ? Math.floor(s / 3600) + ' ชม.ที่แล้ว' : Math.floor(s / 86400) + ' วันที่แล้ว'; };
const dt = (t) => t ? new Date(t * 1000).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }) : '–';
const mins = (s) => Math.round((s || 0) / 60);
let rows = [];

/* ---------- auth (Supabase) ---------- */
let sess = JSON.parse(sessionStorage.getItem('mq_admin') || 'null');
async function authReq(grant, body) {
  const r = await fetch(`${MQ.url}/auth/v1/token?grant_type=${grant}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', apikey: MQ.key }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error_description || j.msg || 'ล็อกอินไม่สำเร็จ');
  sess = { at: j.access_token, rt: j.refresh_token, exp: Date.now() + (j.expires_in - 60) * 1000 };
  sessionStorage.setItem('mq_admin', JSON.stringify(sess));
}
async function rpc(fn, args = {}) {
  if (!sess) throw new Error('auth');
  if (Date.now() > sess.exp) { try { await authReq('refresh_token', { refresh_token: sess.rt }); } catch (e) { signOut(); throw e; } }
  const r = await fetch(`${MQ.url}/rest/v1/rpc/${fn}`, { method: 'POST', cache: 'no-store',
    headers: { 'Content-Type': 'application/json', apikey: MQ.key, Authorization: `Bearer ${sess.at}` }, body: JSON.stringify(args) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 || j.message === 'admin only') { signOut(j.message === 'admin only' ? 'บัญชีนี้ไม่มีสิทธิ์แอดมิน' : ''); throw new Error('auth'); }
    throw new Error(j.message || r.status);
  }
  return j;
}
function signOut(msg = '') { sess = null; sessionStorage.removeItem('mq_admin'); loginView(msg); }
function loginView(msg = '') {
  $('#view').innerHTML = `<div class="auth"><div class="card"><h2>🔐 เข้าสู่ระบบแอดมิน</h2>
    <label class="small mut">อีเมล</label><input class="inp" id="em" type="email" autocomplete="username">
    <div style="height:10px"></div><label class="small mut">รหัสผ่าน</label><input class="inp" id="pw" type="password" autocomplete="current-password">
    <div class="err" id="er">${esc(msg)}</div><button class="btn" id="go" style="width:100%;justify-content:center">เข้าสู่ระบบ</button></div></div>`;
  const go = async () => { $('#er').textContent = ''; try { await authReq('password', { email: $('#em').value.trim(), password: $('#pw').value }); load(); } catch (e) { $('#er').textContent = e.message; } };
  $('#go').onclick = go; $('#pw').onkeydown = (e) => { if (e.key === 'Enter') go(); };
}

/* ---------- สรุปผลรายคน (ตรรกะเดียวกับหน้านักเรียน) ---------- */
const isDone = (r) => !!(r && r.read && r.bestTotal && r.best / r.bestTotal >= 0.6);
const statusOf = (r) => !r || !r.visits ? 'none' : isDone(r) ? 'done' : 'doing';
function summarize(s) {
  const reals = (s.exams || []).filter(e => e.kind === 'real').map(e => e.score / e.total * 100);
  const status = Object.fromEntries(TOPICS.map(t => [t.id, statusOf(s.topics[t.id])]));
  return { ...s, status, done: Object.values(status).filter(x => x === 'done').length, total: TOPICS.length,
           bestReal: reals.length ? Math.max(...reals) : null };
}
async function get(p) {
  if (p === '/api/admin/students') return (await rpc('admin_students')).map(summarize);
  const s = await rpc('admin_student', { p_id: p.split('/').pop() });
  s.summary = summarize(s); return s;
}
async function post(p, b) {
  if (p === '/api/admin/resetpin') return rpc('admin_reset_pin', { p_id: b.id, p_pin: b.pin });
  if (p === '/api/admin/delete') return rpc('admin_delete', { p_id: b.id });
}

async function load() {
  if (!sess) return loginView();
  try { rows = await get('/api/admin/students'); } catch (e) { if (e.message !== 'auth') $('#view').textContent = 'โหลดข้อมูลไม่สำเร็จ: ' + e.message; return; }
  rows.sort((a, b) => b.lastSeen - a.lastSeen);
  location.hash.startsWith('#s/') ? detail(location.hash.slice(3)) : overview();
}
window.onhashchange = () => { if (!sess) return; location.hash.startsWith('#s/') ? detail(location.hash.slice(3)) : overview(); };
$('#rf').onclick = load;
$('#lo').onclick = () => signOut();
$('#q').oninput = () => { if (!sess) return; if (location.hash.startsWith('#s/')) location.hash = ''; else overview(); };

function overview() {
  const q = $('#q').value.trim().toLowerCase();
  const list = rows.filter(r => !q || r.name.toLowerCase().includes(q));
  const active7 = rows.filter(r => Date.now() / 1000 - r.lastSeen < 7 * 86400).length;
  const avgDone = rows.length ? (rows.reduce((s, r) => s + r.done, 0) / rows.length).toFixed(1) : 0;
  // บทที่นักเรียนค้างมากที่สุด
  const stuck = TOPICS.map(t => ({ t, n: rows.filter(r => r.status[t.id] === 'doing').length })).filter(x => x.n).sort((a, b) => b.n - a.n).slice(0, 5);
  $('#view').innerHTML = `<h1>📊 ภาพรวมนักเรียน</h1>
  <div class="kpi">
    <div class="card stat"><b>${rows.length}</b><span class="small mut">นักเรียนทั้งหมด</span></div>
    <div class="card stat"><b>${active7}</b><span class="small mut">เข้าเรียนใน 7 วัน</span></div>
    <div class="card stat"><b>${avgDone}</b><span class="small mut">บทที่ผ่านเฉลี่ย / ${TOPICS.length}</span></div>
    <div class="card stat"><b>${mins(rows.reduce((s, r) => s + r.seconds, 0))}</b><span class="small mut">นาทีเรียนรวม</span></div>
  </div>
  ${stuck.length ? `<div class="card" style="margin-top:14px"><b class="kan">⏳ บทที่มีนักเรียนค้างอยู่มากที่สุด</b><div class="row" style="margin-top:8px">${stuck.map(x => `<span class="pill doing">${x.t.icon} ${x.t.title} · ${x.n} คน</span>`).join('')}</div></div>` : ''}
  <h2 style="margin-top:20px">ความคืบหน้ารายคน <span class="small mut">(คลิกชื่อเพื่อดูละเอียด)</span></h2>
  <div class="row small mut" style="margin-bottom:8px"><span><span class="st none"></span> ยังไม่เริ่ม</span><span><span class="st doing"></span> กำลังเรียน/ค้าง</span><span><span class="st done"></span> ผ่านแล้ว</span></div>
  <div class="card tbwrap" style="padding:8px">${list.length ? `<table class="mtx" style="border-collapse:collapse;width:100%">
    <tr><th>นักเรียน</th><th>ผ่าน</th><th>XP</th><th>เวลา</th><th>สอบจริงสูงสุด</th><th>เข้าล่าสุด</th>${TOPICS.map(t => `<th title="${t.title}">${t.icon}</th>`).join('')}</tr>
    ${list.map(r => `<tr class="click" onclick="location.hash='s/${r.id}'"><td><b>${esc(r.name)}</b></td>
      <td><div class="bar"><i style="width:${r.done / r.total * 100}%"></i></div><span class="small">${r.done}/${r.total}</span></td>
      <td>${r.xp}</td><td>${mins(r.seconds)} น.</td><td>${r.bestReal == null ? '–' : Math.round(r.bestReal) + '%'}</td><td class="small">${ago(r.lastSeen)}</td>
      ${TOPICS.map(t => `<td><span class="st ${r.status[t.id]}" title="${t.title}: ${ST[r.status[t.id]]}"></span></td>`).join('')}</tr>`).join('')}
  </table>` : '<p class="mut">ยังไม่มีนักเรียน</p>'}</div>`;
}

async function detail(id) {
  let s;
  try { s = await get('/api/admin/student/' + id); } catch (e) { location.hash = ''; return; }
  const sum = s.summary;
  const groups = { done: [], doing: [], none: [] };
  TOPICS.forEach(t => groups[sum.status[t.id]].push(t));
  const exams = [...s.exams].reverse();
  const tr = (t) => s.topics[t.id] || {};
  $('#view').innerHTML = `<a href="#" class="small">← กลับภาพรวม</a>
  <div class="card hero" style="margin-top:8px"><h1>${esc(s.name)}</h1>
    <div class="mut small">สมัคร ${dt(s.created)} · เข้าล่าสุด ${dt(s.lastSeen)} (${ago(s.lastSeen)})</div>
    <div class="kpi" style="margin-top:12px">
      <div class="stat"><b>${sum.done}/${sum.total}</b><span class="small mut">บทที่ผ่าน</span></div>
      <div class="stat"><b>${groups.doing.length}</b><span class="small mut">บทที่ค้างอยู่</span></div>
      <div class="stat"><b>${mins(s.seconds)}</b><span class="small mut">นาทีที่เรียน</span></div>
      <div class="stat"><b>${s.xp}</b><span class="small mut">XP</span></div>
      <div class="stat"><b>${s.exams.length}</b><span class="small mut">ครั้งที่สอบ/ฝึกรวม</span></div>
    </div></div>
  <div class="grid g3" style="margin-top:14px">
    <div class="card"><b class="kan" style="color:var(--acc)">✔ ผ่านแล้ว (${groups.done.length})</b><div class="small" style="margin-top:6px">${groups.done.map(t => t.icon + ' ' + t.title).join('<br>') || '–'}</div></div>
    <div class="card"><b class="kan" style="color:var(--warn)">⏳ ค้างอยู่ (${groups.doing.length})</b><div class="small" style="margin-top:6px">${groups.doing.map(t => t.icon + ' ' + t.title).join('<br>') || '–'}</div></div>
    <div class="card"><b class="kan" style="color:var(--mut)">○ ยังไม่เข้าเรียน (${groups.none.length})</b><div class="small" style="margin-top:6px">${groups.none.map(t => t.icon + ' ' + t.title).join('<br>') || '–'}</div></div>
  </div>
  <h2 style="margin-top:20px">รายละเอียดแต่ละบท</h2>
  <div class="card tbwrap"><table class="tb"><tr><th>บท</th><th>สถานะ</th><th>เปิดดู</th><th>หัวข้อที่อ่าน</th><th>อ่านจบ</th><th>แบบฝึกหัด (ดีสุด)</th><th>ทำกี่รอบ</th><th>เวลา</th><th>เปิดล่าสุด</th></tr>
  ${TOPICS.map(t => { const r = tr(t); const st = sum.status[t.id]; return `<tr><td>${t.icon} ${t.title}</td>
    <td><span class="pill ${st}">${ST[st]}</span></td><td>${r.visits || 0}</td>
    <td>${(r.sections || []).length}/${t.sections.length}</td><td>${r.read ? '✔ ' + dt(r.readAt) : '–'}</td>
    <td>${r.bestTotal ? `${r.best}/${r.bestTotal} (${Math.round(r.best / r.bestTotal * 100)}%)` : '–'}</td><td>${r.attempts || 0}</td>
    <td>${mins(r.seconds)} น.</td><td class="small">${r.visits ? ago(r.last) : '–'}</td></tr>`; }).join('')}</table></div>
  <h2 style="margin-top:20px">ผลสอบ</h2>
  <div class="card tbwrap">${exams.length ? `<table class="tb"><tr><th>ชนิด</th><th>วันที่</th><th>คะแนน</th><th>เวลา</th><th>บทที่ทำพลาด (&lt;60%)</th></tr>
    ${exams.map(e => `<tr><td>${{ real: '🏟️ เสมือนจริง', mock: '⏱️ Mock', arena: '🎯 ฝึกรวม' }[e.kind] || e.kind}</td><td>${dt(e.at)}</td><td><b>${+(+e.score).toFixed(1)}/${e.total}</b> (${Math.round(e.score / e.total * 100)}%)</td><td>${e.seconds ? mins(e.seconds) + ' น.' : '–'}</td>
    <td class="small">${Object.entries(e.byTopic || {}).filter(([, v]) => v[0] / v[1] < 0.6).map(([k]) => TOPIC[k]?.title).join(', ') || '–'}</td></tr>`).join('')}</table>` : '<p class="mut">ยังไม่เคยสอบ</p>'}</div>
  <h2 style="margin-top:20px">เกม & เหรียญ</h2>
  <div class="card"><div class="row">${Object.entries(s.games).map(([g, r]) => `<span class="pill">${{ speed: '⚡ Speed', match: '🧩 Match', boss: '🐉 Boss' }[g] || g}: สูงสุด ${r.best} · เล่น ${r.plays} ครั้ง</span>`).join('') || '<span class="mut">ยังไม่เคยเล่น</span>'}</div>
  <div class="small mut" style="margin-top:8px">เหรียญ: ${s.badges.join(', ') || '–'}</div></div>
  <h2 style="margin-top:20px">ไทม์ไลน์กิจกรรมล่าสุด</h2>
  <div class="card tbwrap" style="max-height:420px;overflow:auto"><table class="log" style="width:100%;border-collapse:collapse">${[...s.log].reverse().map(l => `<tr><td class="small mut">${dt(l.t)}</td><td>${esc(l.k)}</td><td>${esc(['เปิดบทเรียน', 'อ่านจบ', 'ทำแบบฝึกหัด'].includes(l.k) ? (l.d || '').replace(/^(\w+)/, m => TOPIC[m]?.title || m) : ({ real: 'เสมือนจริง', mock: 'Mock', arena: 'ฝึกรวม' }[(l.d || '').split(' ')[0]] ? (l.d || '').replace(/^\w+/, m => ({ real: 'เสมือนจริง', mock: 'Mock', arena: 'ฝึกรวม' }[m])) : (l.d || '')))}</td></tr>`).join('')}</table></div>
  <h2 style="margin-top:20px">จัดการบัญชี</h2>
  <div class="card row"><button class="btn sec sm" id="rp">🔑 ตั้ง PIN ใหม่ให้นักเรียน</button><button class="btn sm" style="background:var(--bad);color:#fff" id="del">🗑 ลบนักเรียนคนนี้</button></div>`;
  $('#rp').onclick = async () => { const pin = prompt('PIN ใหม่ 4 หลัก'); if (pin && /^\d{4}$/.test(pin)) { await post('/api/admin/resetpin', { id, pin }); alert('ตั้ง PIN ใหม่แล้ว'); } else if (pin) alert('PIN ต้องเป็นตัวเลข 4 หลัก'); };
  $('#del').onclick = async () => { if (confirm(`ลบ "${s.name}" และข้อมูลทั้งหมดถาวร? (กู้คืนไม่ได้)`)) { await post('/api/admin/delete', { id }); location.hash = ''; load(); } };
}

load();
setInterval(() => { if (sess && !location.hash.startsWith('#s/')) load(); }, 60000);
