/* ===== Admin dashboard (เข้าได้เฉพาะผู้ที่มีรหัสแอดมิน — server ตรวจทุก request) ===== */
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const TOPIC = Object.fromEntries(TOPICS.map(t => [t.id, t]));
const ST = { none: 'ยังไม่เริ่ม', doing: 'กำลังเรียน', done: 'ผ่านแล้ว' };
const ago = (t) => { const s = Date.now() / 1000 - t; return s < 60 ? 'เมื่อสักครู่' : s < 3600 ? Math.floor(s / 60) + ' นาทีที่แล้ว' : s < 86400 ? Math.floor(s / 3600) + ' ชม.ที่แล้ว' : Math.floor(s / 86400) + ' วันที่แล้ว'; };
const dt = (t) => t ? new Date(t * 1000).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }) : '–';
const mins = (s) => Math.round((s || 0) / 60);
let rows = [];

async function get(p) { const r = await fetch(location.origin + p, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status); return r.json(); }
async function post(p, b) { const r = await fetch(location.origin + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return r.json(); }

async function load() {
  rows = await get('/api/admin/students');
  rows.sort((a, b) => b.lastSeen - a.lastSeen);
  location.hash.startsWith('#s/') ? detail(location.hash.slice(3)) : overview();
}
window.onhashchange = () => location.hash.startsWith('#s/') ? detail(location.hash.slice(3)) : overview();
$('#rf').onclick = load;
$('#q').oninput = () => { if (location.hash.startsWith('#s/')) location.hash = ''; else overview(); };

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
  <div class="card tbwrap" style="max-height:420px;overflow:auto"><table class="log" style="width:100%;border-collapse:collapse">${[...s.log].reverse().map(l => `<tr><td class="small mut">${dt(l.t)}</td><td>${esc(l.k)}</td><td>${esc((l.d || '').replace(/^(\w+)/, m => TOPIC[m]?.title || m))}</td></tr>`).join('')}</table></div>
  <h2 style="margin-top:20px">จัดการบัญชี</h2>
  <div class="card row"><button class="btn sec sm" id="rp">🔑 ตั้ง PIN ใหม่ให้นักเรียน</button><button class="btn sm" style="background:var(--bad);color:#fff" id="del">🗑 ลบนักเรียนคนนี้</button></div>`;
  $('#rp').onclick = async () => { const pin = prompt('PIN ใหม่ 4 หลัก'); if (pin && /^\d{4}$/.test(pin)) { await post('/api/admin/resetpin', { id, pin }); alert('ตั้ง PIN ใหม่แล้ว'); } else if (pin) alert('PIN ต้องเป็นตัวเลข 4 หลัก'); };
  $('#del').onclick = async () => { if (confirm(`ลบ "${s.name}" และข้อมูลทั้งหมดถาวร? (กู้คืนไม่ได้)`)) { await post('/api/admin/delete', { id }); location.hash = ''; load(); } };
}

load();
setInterval(() => { if (!location.hash.startsWith('#s/')) load(); }, 60000);
