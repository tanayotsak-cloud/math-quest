/* ===== MATH QUEST : student app ===== */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const TOPIC = Object.fromEntries(TOPICS.map(t => [t.id, t]));
const KEYS = ['ก', 'ข', 'ค', 'ง', 'จ'];

let token = localStorage.getItem('mq_token') || '';
let me = null;
let curTopic = null;      // บทที่เปิดอยู่ (ใช้จับเวลา)
let guard = null;         // ป้องกันออกจากหน้าสอบกลางคัน
let timers = [];

/* ---------- API ---------- */
/* เรียกฟังก์ชันใน Supabase (RPC) */
async function rpc(fn, args) {
  let r;
  try {
    r = await fetch(`${MQ.url}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: MQ.key, Authorization: `Bearer ${MQ.key}` },
      body: JSON.stringify(args)
    });
  } catch (e) { throw new Error('เชื่อมต่อไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (j.message === 'login' && fn !== 'student_login') { logout(true); throw new Error('login'); }
    throw new Error(j.message || 'เกิดข้อผิดพลาด');
  }
  return j;
}
async function api(path, body) {
  switch (path) {
    case '/api/login': return rpc('student_login', { p_name: body.name, p_pin: body.pin, p_mode: body.mode });
    case '/api/me': return rpc('student_me', { p_token: token });
    case '/api/logout': return rpc('student_logout', { p_token: token });
    case '/api/leaderboard': return rpc('leaderboard', { p_token: token });
    case '/api/event': return rpc('student_event', { p_token: token, p_events: body.events || [body] });
  }
  throw new Error('unknown ' + path);
}
async function send(ev) {
  try {
    const before = level(me ? me.xp : 0).lv;
    const j = await api('/api/event', ev);
    me = j.me;
    if (j.gain > 0) toast(`+${j.gain} XP`);
    const after = level(me.xp).lv;
    if (after > before) toast(`🎉 เลเวลอัป! Lv${after} · ${level(me.xp).rank}`, 'badge');
    checkBadges();
    paintTop();
  } catch (e) { /* offline: ข้าม */ }
}
function toast(msg, cls = '') {
  const d = document.createElement('div'); d.className = 'toast ' + cls; d.textContent = msg;
  $('#toast').appendChild(d); setTimeout(() => d.remove(), 2500);
}

/* ---------- level / rank ---------- */
const RANKS = [[1,'🥚 มือใหม่หัดบวก'],[3,'🥉 Bronze Solver'],[5,'🥈 Silver Calculator'],[7,'🥇 Gold Mathlete'],[9,'💎 Diamond Brain'],[12,'👑 A-Level Legend']];
function level(xp) {
  const lv = Math.floor(Math.sqrt(xp / 60)) + 1;
  const base = 60 * (lv - 1) ** 2, next = 60 * lv ** 2;
  const rank = RANKS.filter(r => lv >= r[0]).pop()[1];
  return { lv, rank, pct: Math.round((xp - base) / (next - base) * 100), need: next - xp };
}
const trec = (id) => (me && me.topics[id]) || null;
const isDone = (r) => !!(r && r.read && r.bestTotal && r.best / r.bestTotal >= 0.6);
const status = (id) => { const r = trec(id); return !r || !r.visits ? 'none' : isDone(r) ? 'done' : 'doing'; };
const doneCount = () => TOPICS.filter(t => status(t.id) === 'done').length;
const pillOf = (s) => s === 'done' ? '<span class="pill done">✔ ผ่านแล้ว</span>' : s === 'doing' ? '<span class="pill doing">⏳ กำลังเรียน</span>' : '<span class="pill">ยังไม่เริ่ม</span>';

/* ---------- badges ---------- */
const BADGES = [
  {id:'first', ic:'📖', name:'เปิดตำราครั้งแรก', d:'อ่านจบ 1 บท', ok:() => TOPICS.some(t => trec(t.id)?.read)},
  {id:'five', ic:'🔥', name:'ไฟลุก', d:'ผ่าน 5 บท', ok:() => doneCount() >= 5},
  {id:'half', ic:'⚔️', name:'ครึ่งทางแล้ว', d:'ผ่าน 9 บท', ok:() => doneCount() >= 9},
  {id:'all', ic:'🏆', name:'เคลียร์ทุกบท', d:'ผ่านครบ 18 บท', ok:() => doneCount() >= TOPICS.length},
  {id:'perfect', ic:'🎯', name:'แม่นเป๊ะ', d:'แบบฝึกหัดบทใดบทหนึ่งได้เต็ม', ok:() => TOPICS.some(t => { const r = trec(t.id); return r && r.bestTotal && r.best === r.bestTotal; })},
  {id:'exam1', ic:'📝', name:'ลงสนามจริง', d:'ทำข้อสอบเสมือนจริงครบ 1 ชุด', ok:() => me.exams.some(e => e.kind === 'real')},
  {id:'exam70', ic:'🚀', name:'พร้อมสอบ', d:'ข้อสอบเสมือนจริง ได้ 70+', ok:() => me.exams.some(e => e.kind === 'real' && e.score / e.total >= 0.7)},
  {id:'speed', ic:'⚡', name:'มือไว', d:'Speed Run ได้ 500+', ok:() => (me.games.speed?.best || 0) >= 500},
  {id:'match', ic:'🧩', name:'ความจำเทพ', d:'เล่น Formula Match จบ', ok:() => (me.games.match?.plays || 0) >= 1},
  {id:'boss', ic:'🐉', name:'ล้มบอส', d:'ชนะ Boss Battle', ok:() => (me.games.boss?.best || 0) >= 500},
];
let badgeBusy = false;
function checkBadges() {
  if (!me || badgeBusy) return;
  const nb = BADGES.filter(b => !me.badges.includes(b.id) && b.ok());
  if (!nb.length) return;
  badgeBusy = true;
  nb.forEach(b => toast(`${b.ic} ปลดล็อก: ${b.name}`, 'badge'));
  api('/api/event', { events: nb.map(b => ({ type: 'badge', badge: b.id })) })
    .then(j => { me = j.me; paintTop(); }).catch(() => {}).finally(() => { badgeBusy = false; setTimeout(checkBadges, 300); });
}

/* ---------- auth ---------- */
let authMode = 'login';
function showAuth() {
  $('#app').classList.add('hide'); $('#auth').classList.remove('hide');
  const set = (m) => { authMode = m; $('#tLogin').classList.toggle('on', m === 'login'); $('#tReg').classList.toggle('on', m === 'register'); $('#aErr').textContent = ''; };
  $('#tLogin').onclick = () => set('login'); $('#tReg').onclick = () => set('register');
  const go = async () => {
    $('#aErr').textContent = '';
    try {
      const j = await api('/api/login', { name: $('#aName').value, pin: $('#aPin').value, mode: authMode });
      token = j.token; localStorage.setItem('mq_token', token); me = j.me; start();
    } catch (e) { $('#aErr').textContent = e.message; }
  };
  $('#aGo').onclick = go; $('#aPin').onkeydown = (e) => { if (e.key === 'Enter') go(); };
}
function logout(silent) {
  if (!silent) api('/api/logout', {}).catch(() => {});
  token = ''; localStorage.removeItem('mq_token'); me = null; showAuth();
}

/* ---------- shell ---------- */
const NAV = [['home','🏠','หน้าหลัก'],['learn','📚','บทเรียน'],['arena','🎯','ฝึกโจทย์'],['exam','📝','สนามสอบ'],['games','🎮','เกม'],['me','👤','โปรไฟล์']];
function paintTop() {
  if (!me) return;
  const L = level(me.xp);
  $('#lvMini').textContent = 'Lv' + L.lv; $('#xpMini').style.width = L.pct + '%';
}
function paintNav(r) {
  const h = NAV.map(([id, ic, name]) => `<a href="#/${id}" class="${r === id ? 'on' : ''}"><span>${ic}</span>${name}</a>`).join('');
  $('#bnav').innerHTML = h;
  $('#dnav').innerHTML = NAV.map(([id, , name]) => `<a href="#/${id}" class="${r === id ? 'on' : ''}">${name}</a>`).join('');
}
function start() {
  $('#auth').classList.add('hide'); $('#app').classList.remove('hide');
  paintTop(); route(); checkBadges();
}
window.addEventListener('hashchange', () => {
  if (guard && !guard()) { history.pushState(null, '', guard.hash); return; }
  guard = null; route();
});
function route() {
  timers.forEach(clearInterval); timers = [];
  curTopic = null;
  const [r, a] = (location.hash.replace(/^#\/?/, '') || 'home').split('/');
  paintNav(r === 'topic' ? 'learn' : r === 'game' ? 'games' : r);
  const v = $('#view'); window.scrollTo(0, 0);
  const pages = { home, learn, topic: () => topicPage(a), arena, exam: () => examHub(a), games, game: () => gamePage(a), me: profile };
  (pages[r] || home)(v);
}
/* heartbeat: นับเวลาเรียน (เฉพาะตอนเปิดหน้าอยู่) */
setInterval(() => { if (me && document.visibilityState === 'visible') send({ type: 'heartbeat', seconds: 30, topic: curTopic }); }, 30000);

/* ---------- HOME ---------- */
function nextTopic() { return TOPICS.find(t => status(t.id) === 'doing') || TOPICS.find(t => status(t.id) === 'none'); }
function home(v) {
  const L = level(me.xp), nx = nextTopic(), d = doneCount();
  const mins = Math.round(me.seconds / 60);
  const lastReal = [...me.exams].reverse().find(e => e.kind === 'real');
  v.innerHTML = `
  <div class="card hero">
    <div class="mut">ยินดีต้อนรับกลับมา</div>
    <h1>${esc(me.name)} 👊</h1>
    <div class="rank">${L.rank}</div>
    <div class="row small mut" style="justify-content:space-between;margin-top:6px"><span>Lv${L.lv} · ${me.xp} XP</span><span>อีก ${L.need} XP เลเวลอัป</span></div>
    <div class="bigbar"><i style="width:${L.pct}%"></i></div>
    <div class="grid g3" style="margin-top:14px;grid-template-columns:repeat(3,1fr)">
      <div class="stat"><b>${d}/${TOPICS.length}</b><span class="small mut">บทที่ผ่าน</span></div>
      <div class="stat"><b>${mins}</b><span class="small mut">นาทีที่เรียน</span></div>
      <div class="stat"><b>${lastReal ? Math.round(lastReal.score) : '–'}</b><span class="small mut">คะแนนสอบล่าสุด</span></div>
    </div>
  </div>
  ${nx ? `<div class="card" style="margin-top:14px;border-color:#39ff8866">
    <div class="small mut kan">🎯 ภารกิจต่อไป</div>
    <div class="row" style="justify-content:space-between;margin-top:6px">
      <div><h2 style="margin:0">${nx.icon} ${nx.title}</h2><div class="mut small">${nx.hook}</div></div>
      <a class="btn" href="#/topic/${nx.id}">ลุยเลย ▶</a></div></div>`
  : `<div class="card" style="margin-top:14px"><h2>🏆 ผ่านครบทุกบทแล้ว!</h2><p>ไปลองสนามสอบเสมือนจริงเพื่อวัดผลกัน</p><a class="btn hot" href="#/exam">ไปสนามสอบ</a></div>`}
  <h2 style="margin-top:22px">แผนอ่านเร็ว (เวลาน้อยก็ผ่านได้)</h2>
  <div class="grid g2">
    <div class="card"><b class="kan">① อ่านสรุป 15–30 นาที/บท</b><p class="mut small" style="margin:4px 0 0">อ่านแค่กล่องสูตรสีฟ้า + ทริค + ดูตัวอย่าง 1 ข้อ</p></div>
    <div class="card"><b class="kan">② ทำแบบฝึกหัดท้ายบท</b><p class="mut small" style="margin:4px 0 0">ได้ 60% ขึ้นไป = ผ่านบทนั้น ผิดข้อไหนอ่านเฉลยทันที</p></div>
    <div class="card"><b class="kan">③ เล่นเกมทบทวนสูตร</b><p class="mut small" style="margin:4px 0 0">วันละ 5 นาที สูตรจะติดหัวโดยไม่ต้องท่อง</p></div>
    <div class="card"><b class="kan">④ ลงสนามสอบเสมือนจริง</b><p class="mut small" style="margin:4px 0 0">จับเวลา 90 นาที ดูว่าบทไหนยังอ่อน แล้วกลับไปซ่อม</p></div>
  </div>
  <h2 style="margin-top:22px">ความคืบหน้าแต่ละบท</h2>
  <div class="grid g3">${TOPICS.map(t => `<a class="card tcard ${status(t.id)}" href="#/topic/${t.id}" style="padding:12px"><div class="ic" style="width:40px;height:40px;font-size:1.4rem">${t.icon}</div><div><b class="kan">${t.title}</b><br>${pillOf(status(t.id))}</div></a>`).join('')}</div>`;
}

/* ---------- LEARN ---------- */
function learn(v) {
  const groups = [...new Set(TOPICS.map(t => t.group))];
  v.innerHTML = `<h1>📚 บทเรียนทั้งหมด</h1>
  <p class="mut">⭐ = ความถี่ที่ออกสอบ (⭐⭐⭐ ออกเยอะ ควรอ่านก่อน) · ⏱ = เวลาอ่านโดยประมาณ</p>
  <div class="row"><span class="chip on" data-f="all">ทั้งหมด</span><span class="chip" data-f="3">เฉพาะ ⭐⭐⭐</span><span class="chip" data-f="todo">ยังไม่ผ่าน</span></div>
  <div id="tl"></div>`;
  const draw = (f) => {
    $('#tl').innerHTML = groups.map(g => {
      const ts = TOPICS.filter(t => t.group === g && (f === 'all' || (f === '3' && t.stars === 3) || (f === 'todo' && status(t.id) !== 'done')));
      if (!ts.length) return '';
      return `<div class="group-h">${g}</div><div class="grid g2">${ts.map(t => `
        <a class="card tcard ${status(t.id)}" href="#/topic/${t.id}"><div class="ic">${t.icon}</div>
        <div><h3>${t.title}</h3><div class="small mut">${t.hook}</div>
        <div class="row small" style="margin-top:6px"><span class="stars">${'⭐'.repeat(t.stars)}</span><span class="mut">⏱ ${t.min} นาที</span>${pillOf(status(t.id))}</div></div></a>`).join('')}</div>`;
    }).join('');
  };
  $$('.chip', v).forEach(c => c.onclick = () => { $$('.chip', v).forEach(x => x.classList.remove('on')); c.classList.add('on'); draw(c.dataset.f); });
  draw('all');
}

/* ---------- TOPIC ---------- */
function topicPage(id) {
  const t = TOPIC[id]; const v = $('#view');
  if (!t) return home(v);
  curTopic = id;
  send({ type: 'visit', topic: id });
  const r = trec(id) || {};
  const idx = TOPICS.indexOf(t);
  v.innerHTML = `
  <a href="#/learn" class="small">← กลับไปหน้าบทเรียน</a>
  <div class="card hero" style="margin-top:8px">
    <div class="row" style="gap:14px"><div style="font-size:3rem">${t.icon}</div>
    <div><h1 style="margin:0">${t.title}</h1><div class="mut small">${t.en} · ⏱ ${t.min} นาที · <span class="stars">${'⭐'.repeat(t.stars)}</span></div></div></div>
    <p class="hookline">${t.hook}</p>
    <div class="row small mut">${pillOf(status(id))} ${r.bestTotal ? `แบบฝึกหัดดีที่สุด ${r.best}/${r.bestTotal}` : ''}</div>
  </div>
  ${t.sections.map((s, i) => `<section class="card sec ${r.sections?.includes(i) ? 'seen' : ''}" data-i="${i}"><h2><span class="n">${i + 1}</span>${s.t}</h2><div class="tbwrap">${s.h}</div></section>`).join('')}
  ${t.examples.map(ex => `<section class="card sec ex"><h2>🔥 ตัวอย่างโจทย์</h2><p class="q">${ex.q}</p>
    <button class="btn sec sm" onclick="this.nextElementSibling.classList.toggle('hide')">ดูวิธีทำ</button>
    <ol class="hide">${ex.s.map(x => `<li>${x}</li>`).join('')}</ol></section>`).join('')}
  <div class="card" style="text-align:center;margin:18px 0">
    ${r.read ? '<div class="pill done">✔ อ่านจบบทนี้แล้ว</div>' : '<button class="btn blue" id="readBtn">✅ อ่านจบแล้ว รับ +50 XP</button>'}
    <p class="small mut" style="margin:8px 0 0">ผ่านบท = กดอ่านจบ + ทำแบบฝึกหัดได้ 60% ขึ้นไป</p>
  </div>
  <h2>🎯 แบบฝึกหัดท้ายบท (${t.practice.length} ข้อ)</h2>
  <div id="quiz"></div>
  <div class="row" style="justify-content:space-between;margin-top:18px">
    ${idx > 0 ? `<a class="btn sec sm" href="#/topic/${TOPICS[idx - 1].id}">← ${TOPICS[idx - 1].title}</a>` : '<span></span>'}
    ${idx < TOPICS.length - 1 ? `<a class="btn sec sm" href="#/topic/${TOPICS[idx + 1].id}">${TOPICS[idx + 1].title} →</a>` : ''}
  </div>`;
  const rb = $('#readBtn');
  if (rb) rb.onclick = () => { send({ type: 'read', topic: id }); rb.outerHTML = '<div class="pill done">✔ อ่านจบบทนี้แล้ว</div>'; };
  // จับว่าเลื่อนอ่านถึงหัวข้อไหนแล้ว
  const io = new IntersectionObserver((ents) => ents.forEach(e => {
    if (e.isIntersecting) {
      const i = +e.target.dataset.i; io.unobserve(e.target);
      setTimeout(() => { if (curTopic === id && !e.target.classList.contains('seen')) { e.target.classList.add('seen'); send({ type: 'section', topic: id, index: i }); } }, 4000);
    }
  }), { threshold: 0.5 });
  $$('section[data-i]', v).forEach(s => io.observe(s));
  runQuiz($('#quiz'), t.practice.map(q => ({ ...q, t: id })), (score, total) => send({ type: 'practice', topic: id, score, total }));
}

/* ---------- QUIZ (ทีละข้อ เฉลยทันที) ---------- */
function runQuiz(el, qs, onDone) {
  let i = 0, score = 0; const res = [];
  const draw = () => {
    if (i >= qs.length) {
      const pct = Math.round(score / qs.length * 100);
      el.innerHTML = `<div class="card" style="text-align:center">
        <div class="score-big">${score}/${qs.length}</div>
        <p class="kan" style="font-size:1.2rem">${pct >= 80 ? '🔥 สุดยอด! เข้าใจแล้วจริงๆ' : pct >= 60 ? '👍 ผ่าน! ไปบทต่อไปได้' : '💪 ยังไม่ผ่าน ลองอ่านกล่องสูตรอีกรอบแล้วทำใหม่'}</p>
        <button class="btn" id="again">ทำอีกรอบ 🔁</button></div>`;
      $('#again', el).onclick = () => { i = 0; score = 0; res.length = 0; qs = shuffle(qs); draw(); };
      onDone && onDone(score, qs.length);
      return;
    }
    const q = qs[i];
    const order = shuffle(q.c.map((c, k) => k));
    el.innerHTML = `<div class="card">
      <div class="qprog">${qs.map((_, k) => `<i class="${k < i ? (res[k] ? 'ok' : 'no') : k === i ? 'cur' : ''}"></i>`).join('')}</div>
      <div class="small mut">ข้อ ${i + 1}/${qs.length}${q.t && qs.some(x => x.t !== q.t) ? ' · ' + TOPIC[q.t].title : ''}</div>
      <div class="q">${q.q}</div>
      <div class="choices">${order.map((k, n) => `<button class="choice" data-k="${k}"><span class="k">${KEYS[n]}</span><span>${q.c[k]}</span></button>`).join('')}</div>
      <div class="explain hide"></div></div>`;
    $$('.choice', el).forEach(b => b.onclick = () => {
      const k = +b.dataset.k, ok = k === q.a;
      if (ok) score++; res[i] = ok;
      $$('.choice', el).forEach(x => { x.disabled = true; if (+x.dataset.k === q.a) x.classList.add('ok'); });
      if (!ok) b.classList.add('no');
      const ex = $('.explain', el); ex.classList.remove('hide');
      ex.innerHTML = `<b>${ok ? '✅ ถูกต้อง!' : '❌ ยังไม่ถูก'}</b> ${q.e}<div style="margin-top:10px"><button class="btn sm" id="nx">${i < qs.length - 1 ? 'ข้อต่อไป →' : 'ดูผล'}</button></div>`;
      $('#nx', el).onclick = () => { i++; draw(); };
    });
  };
  draw();
}

/* ---------- ARENA (ฝึกรวม) ---------- */
function arena(v) {
  const sel = new Set();
  v.innerHTML = `<h1>🎯 ฝึกโจทย์รวม</h1><p class="mut">เลือกบทที่อยากฝึก (ไม่เลือก = สุ่มทุกบท) ระบบจะสุ่มมา 10 ข้อ</p>
  <div class="row" id="chips">${TOPICS.map(t => `<span class="chip" data-id="${t.id}">${t.icon} ${t.title}</span>`).join('')}</div>
  <div class="row" style="margin:14px 0"><button class="btn" id="go">เริ่มฝึก 10 ข้อ ▶</button><button class="btn sec" id="weak">🩹 ซ่อมบทที่อ่อน</button></div>
  <div id="quiz"></div>`;
  $$('.chip', v).forEach(c => c.onclick = () => { c.classList.toggle('on'); c.classList.contains('on') ? sel.add(c.dataset.id) : sel.delete(c.dataset.id); });
  const go = (ids) => {
    const pool = TOPICS.filter(t => !ids.size || ids.has(t.id)).flatMap(t => t.practice.map(q => ({ ...q, t: t.id })));
    const qs = shuffle(pool).slice(0, 10);
    runQuiz($('#quiz'), qs, (s, n) => send({ type: 'exam', kind: 'arena', score: s, total: n, byTopic: tally(qs, qs.map(() => null)) }));
    $('#quiz').scrollIntoView({ behavior: 'smooth' });
  };
  $('#go').onclick = () => go(sel);
  $('#weak').onclick = () => {
    const weak = TOPICS.filter(t => status(t.id) !== 'done').slice(0, 4).map(t => t.id);
    if (!weak.length) return toast('ไม่มีบทที่อ่อนแล้ว เก่งมาก! 🔥');
    toast('สุ่มจาก: ' + weak.map(w => TOPIC[w].title).join(', '));
    go(new Set(weak));
  };
}
function tally(qs, correct) {
  const out = {};
  qs.forEach((q, i) => { if (!q.t) return; out[q.t] = out[q.t] || [0, 0]; out[q.t][1]++; if (correct[i]) out[q.t][0]++; });
  return out;
}

/* ---------- EXAM ---------- */
function examHub(a) {
  const v = $('#view');
  if (a === 'real') return runExam(v, 'real');
  if (a === 'mock') return runExam(v, 'mock');
  const hist = [...me.exams].filter(e => e.kind !== 'arena').reverse().slice(0, 8);
  v.innerHTML = `<h1>📝 สนามสอบ</h1>
  <div class="grid g2">
    <div class="card"><div style="font-size:2.4rem">⏱️</div><h2>Mock Test (20 ข้อ · 30 นาที)</h2>
      <p class="mut small">สุ่มข้อสอบพื้นฐานจากทุกบท เปลี่ยนชุดทุกครั้ง เหมาะวอร์มอัป</p><a class="btn blue" href="#/exam/mock">เริ่มสอบ</a></div>
    <div class="card" style="border-color:#ff6b2c88"><div style="font-size:2.4rem">🏟️</div><h2>ข้อสอบเสมือนจริง A-Level</h2>
      <p class="mut small">รูปแบบเดียวกับสนามจริง: ปรนัย 5 ตัวเลือก 25 ข้อ (ข้อละ 3) + เติมคำตอบ 5 ข้อ (ข้อละ 5) = 100 คะแนน · 90 นาที</p><a class="btn hot" href="#/exam/real">ลงสนาม</a></div>
  </div>
  <h2 style="margin-top:22px">ประวัติการสอบ</h2>
  ${hist.length ? `<div class="card"><table class="lb">${hist.map(e => `<tr><td>${e.kind === 'real' ? '🏟️ เสมือนจริง' : '⏱️ Mock'}</td><td>${new Date(e.at * 1000).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })}</td><td class="kan">${+e.score.toFixed(1)}/${e.total}</td></tr>`).join('')}</table></div>` : '<p class="mut">ยังไม่เคยสอบ</p>'}`;
}
function runExam(v, kind) {
  let qs, limit, pts;
  if (kind === 'real') { qs = REAL_EXAM; limit = 90 * 60; pts = (q) => q.fill ? 5 : 3; }
  else { qs = shuffle(TOPICS.flatMap(t => t.practice.map(q => ({ ...q, t: t.id })))).slice(0, 20); limit = 30 * 60; pts = () => 1; }
  const total = qs.reduce((s, q) => s + pts(q), 0);
  const ans = qs.map(() => null), flag = qs.map(() => false);
  const orders = qs.map(q => q.fill ? null : (kind === 'real' ? q.c.map((_, k) => k) : shuffle(q.c.map((_, k) => k))));
  let cur = 0, left = limit, done = false; const t0 = Date.now();
  guard = () => done || confirm('กำลังสอบอยู่ ถ้าออกตอนนี้คะแนนจะไม่ถูกบันทึก ออกจริงไหม?');
  guard.hash = location.hash;
  const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  v.innerHTML = `<div class="arena-top"><div><b>${kind === 'real' ? '🏟️ ข้อสอบเสมือนจริง' : '⏱️ Mock Test'}</b><div class="small mut">${qs.length} ข้อ · ${total} คะแนน</div></div><div class="timer" id="tm">${fmt(left)}</div></div>
  <div class="card"><div class="exgrid" id="eg"></div></div><div id="eq" style="margin-top:14px"></div>
  <div class="row" style="justify-content:space-between;margin-top:14px"><button class="btn sec" id="pv">← ก่อนหน้า</button><button class="btn sec" id="fl">🚩 ทำเครื่องหมาย</button><button class="btn sec" id="nx">ถัดไป →</button></div>
  <div style="text-align:center;margin-top:18px"><button class="btn hot" id="sub">ส่งข้อสอบ</button></div>`;
  const grid = () => $('#eg').innerHTML = qs.map((q, i) => `<button class="${ans[i] !== null && ans[i] !== '' ? 'ans' : ''} ${i === cur ? 'cur' : ''} ${flag[i] ? 'flag' : ''}" data-i="${i}">${i + 1}</button>`).join('');
  const drawQ = () => {
    const q = qs[cur];
    $('#eq').innerHTML = `<div class="card"><div class="small mut">ข้อ ${cur + 1} ${q.fill ? '· เติมคำตอบเป็นตัวเลข' : ''} · ${pts(q)} คะแนน</div><div class="q">${q.q}</div>
    ${q.fill ? `<input class="fill" id="fi" inputmode="decimal" placeholder="พิมพ์คำตอบ" value="${ans[cur] ?? ''}">`
      : `<div class="choices">${orders[cur].map((k, n) => `<button class="choice ${ans[cur] === k ? 'sel' : ''}" data-k="${k}"><span class="k">${n + 1}</span><span>${q.c[k]}</span></button>`).join('')}</div>`}</div>`;
    if (q.fill) $('#fi').oninput = (e) => { ans[cur] = e.target.value.trim(); grid(); };
    $$('#eq .choice').forEach(b => b.onclick = () => { ans[cur] = +b.dataset.k; drawQ(); grid(); });
    $('#fl').textContent = flag[cur] ? '🚩 ยกเลิกเครื่องหมาย' : '🚩 ทำเครื่องหมาย';
    grid();
  };
  $('#eg').onclick = (e) => { const b = e.target.closest('button'); if (b) { cur = +b.dataset.i; drawQ(); } };
  $('#pv').onclick = () => { if (cur > 0) { cur--; drawQ(); } };
  $('#nx').onclick = () => { if (cur < qs.length - 1) { cur++; drawQ(); } };
  $('#fl').onclick = () => { flag[cur] = !flag[cur]; drawQ(); };
  const finish = () => {
    done = true; timers.forEach(clearInterval); timers = [];
    const correct = qs.map((q, i) => q.fill ? (ans[i] !== null && ans[i] !== '' && Math.abs(parseFloat(String(ans[i]).replace(',', '.')) - q.a) < 1e-6) : ans[i] === q.a);
    const score = qs.reduce((s, q, i) => s + (correct[i] ? pts(q) : 0), 0);
    const by = tally(qs, correct);
    const secs = Math.round((Date.now() - t0) / 1000);
    send({ type: 'exam', kind, score, total, seconds: secs, byTopic: by });
    const weak = Object.entries(by).filter(([, [c, n]]) => c / n < 0.6).map(([t]) => t);
    v.innerHTML = `<div class="card hero" style="text-align:center"><div class="mut">คะแนนของคุณ</div><div class="score-big">${score}/${total}</div>
      <p class="kan" style="font-size:1.2rem">${score / total >= 0.7 ? '🚀 พร้อมสอบแล้ว!' : score / total >= 0.5 ? '👍 มาถูกทาง ซ่อมอีกนิด' : '💪 ยังมีเวลา กลับไปทบทวนบทที่อ่อน'}</p>
      <div class="mut small">ใช้เวลา ${fmt(secs)} · ถูก ${correct.filter(Boolean).length}/${qs.length} ข้อ</div></div>
      ${weak.length ? `<div class="card" style="margin-top:14px;border-color:#ff4d6d66"><b class="kan">🩹 บทที่ควรกลับไปทบทวน</b><div class="row" style="margin-top:8px">${weak.map(w => `<a class="btn sec sm" href="#/topic/${w}">${TOPIC[w].icon} ${TOPIC[w].title}</a>`).join('')}</div></div>` : ''}
      <h2 style="margin-top:20px">เฉลยละเอียด</h2>
      ${qs.map((q, i) => `<div class="card" style="margin-bottom:10px;border-color:${correct[i] ? '#39ff8866' : '#ff4d6d66'}">
        <div class="small mut">ข้อ ${i + 1} · ${TOPIC[q.t]?.title || ''} ${correct[i] ? '✅' : '❌'}</div><div class="q">${q.q}</div>
        <div class="small">ตอบ: <b>${ans[i] === null || ans[i] === '' ? '— ไม่ได้ตอบ —' : q.fill ? esc(ans[i]) : q.c[ans[i]]}</b> · เฉลย: <b style="color:var(--acc)">${q.fill ? q.a : q.c[q.a]}</b></div>
        <div class="explain">${q.e}</div></div>`).join('')}
      <div class="row" style="justify-content:center"><a class="btn" href="#/exam">กลับสนามสอบ</a></div>`;
    window.scrollTo(0, 0);
  };
  $('#sub').onclick = () => {
    const blank = ans.filter(x => x === null || x === '').length;
    if (confirm(blank ? `ยังไม่ได้ตอบ ${blank} ข้อ ส่งเลยไหม?` : 'ส่งข้อสอบเลยไหม?')) finish();
  };
  timers.push(setInterval(() => {
    left--; const tm = $('#tm'); if (!tm) return;
    tm.textContent = fmt(Math.max(0, left)); tm.classList.toggle('low', left < 300);
    if (left <= 0) { toast('⏰ หมดเวลา! ส่งข้อสอบอัตโนมัติ'); finish(); }
  }, 1000));
  drawQ();
}

/* ---------- GAMES ---------- */
function games(v) {
  const g = me.games;
  v.innerHTML = `<h1>🎮 เกมฝึกสมอง</h1><p class="mut">เล่นวันละนิด สูตรติดหัวเอง · คะแนนสูงสุดของคุณจะโชว์บนกระดาน</p>
  <div class="grid g2">
    <a class="card gcard speed" href="#/game/speed" style="text-decoration:none;color:inherit"><div class="emoji">⚡</div><div><h2>Speed Run</h2><p class="mut small">60 วินาที ตอบให้ไว ตอบถูกติดกันได้คอมโบ x2 x3!</p><span class="pill">สถิติ: ${g.speed?.best || 0}</span></div></a>
    <a class="card gcard match" href="#/game/match" style="text-decoration:none;color:inherit"><div class="emoji">🧩</div><div><h2>Formula Match</h2><p class="mut small">เปิดการ์ดจับคู่ "สูตร ↔ คำตอบ" ยิ่งเร็ว ยิ่งได้คะแนน</p><span class="pill">สถิติ: ${g.match?.best || 0}</span></div></a>
    <a class="card gcard boss" href="#/game/boss" style="text-decoration:none;color:inherit"><div class="emoji">🐉</div><div><h2>Boss Battle</h2><p class="mut small">ตอบถูก = โจมตีบอส ตอบผิด = เสียหัวใจ มี 3 ชีวิต</p><span class="pill">สถิติ: ${g.boss?.best || 0}</span></div></a>
  </div>
  <h2 style="margin-top:22px">🏆 กระดานผู้นำ (XP)</h2><div class="card" id="lb">กำลังโหลด...</div>`;
  api('/api/leaderboard').then(rows => {
    $('#lb').innerHTML = `<table class="lb">${rows.map((r, i) => `<tr class="${r.name === me.name ? 'me' : ''}"><td>${['🥇','🥈','🥉'][i] || i + 1}</td><td>${esc(r.name)}</td><td>${r.done} บท</td><td class="kan">${r.xp} XP</td></tr>`).join('')}</table>`;
  }).catch(() => {});
}
function gamePage(a) { const v = $('#view'); ({ speed: speedGame, match: matchGame, boss: bossGame }[a] || games)(v); }

/* Speed Run: โจทย์สุ่มสร้างใหม่ทุกครั้ง */
const SUP = { '0':'⁰','1':'¹','2':'²','3':'³','4':'⁴','5':'⁵','6':'⁶','7':'⁷','8':'⁸','9':'⁹' };
const sup = (n) => String(n).split('').map(c => SUP[c] || c).join('');
const C = (n, r) => { let x = 1; for (let i = 0; i < r; i++) x = x * (n - i) / (i + 1); return x; };
function numChoices(ans) {
  const s = new Set([ans]); const cand = [ans + 1, ans - 1, ans + 2, ans * 2, ans - 2, ans + 10, Math.max(0, ans - 3)];
  for (const c of shuffle(cand)) { if (s.size >= 4) break; if (c !== ans) s.add(c); }
  while (s.size < 4) s.add(ans + rnd(3, 20));
  return shuffle([...s]).map(String);
}
const GEN = [
  () => { const a = pick([2, 3]), m = rnd(1, 3), n = rnd(1, 3); return { q: `${a}${sup(m)} × ${a}${sup(n)} = ?`, a: String(a ** (m + n)), c: numChoices(a ** (m + n)) }; },
  () => { const b = pick([2, 3, 5, 10]), k = rnd(1, b === 10 ? 4 : 4); return { q: `log<sub>${b}</sub> ${b ** k} = ?`, a: String(k), c: numChoices(k) }; },
  () => { const c = rnd(1, 5), n = rnd(2, 5); return { q: `f(x) = ${c === 1 ? '' : c}x${sup(n)} แล้ว f'(1) = ?`, a: String(c * n), c: numChoices(c * n) }; },
  () => { const T = [['sin 30°','½'],['cos 60°','½'],['sin 90°','1'],['cos 0°','1'],['tan 45°','1'],['sin 60°','√3/2'],['cos 30°','√3/2'],['sin 45°','√2/2'],['tan 60°','√3'],['tan 30°','1/√3'],['cos 90°','0'],['sin 0°','0']];
          const [q, a] = pick(T); const all = ['½','1','√3/2','√2/2','√3','1/√3','0','−½']; return { q: `${q} = ?`, a, c: shuffle([a, ...shuffle(all.filter(x => x !== a)).slice(0, 3)]) }; },
  () => { const n = rnd(4, 7), r = rnd(1, 3); return { q: `C(${n}, ${r}) = ?`, a: String(C(n, r)), c: numChoices(C(n, r)) }; },
  () => { const n = rnd(2, 40); const v = ['1','i','−1','−i'][n % 4]; return { q: `i${sup(n)} = ?`, a: v, c: shuffle(['1','i','−1','−i']) }; },
  () => { const a1 = rnd(1, 9), d = rnd(2, 6), n = rnd(5, 12); const ans = a1 + (n - 1) * d; return { q: `${a1}, ${a1 + d}, ${a1 + 2 * d}, ... พจน์ที่ ${n} = ?`, a: String(ans), c: numChoices(ans) }; },
  () => { const x = rnd(1, 9), y = rnd(1, 9), m = rnd(1, 4) * 3; const z = m * 3 - x - y; if (z < 0) return GEN[0](); return { q: `ค่าเฉลี่ยของ ${x}, ${y}, ${z} = ?`, a: String(m), c: numChoices(m) }; },
  () => { const n = rnd(3, 6); return { q: `${n}! = ?`, a: String([1,1,2,6,24,120,720][n]), c: numChoices([1,1,2,6,24,120,720][n]) }; },
  () => { const a = rnd(1, 5); return { q: `ขนาดเวกเตอร์ (${3 * a}, ${4 * a}) = ?`, a: String(5 * a), c: numChoices(5 * a) }; },
];
function speedGame(v) {
  let score = 0, combo = 0, left = 60, q = null, n = 0, ok = 0;
  v.innerHTML = `<a href="#/games" class="small">← เกมทั้งหมด</a>
  <div class="card" style="margin-top:8px;text-align:center" id="sg"><div style="font-size:3rem">⚡</div><h1>Speed Run</h1><p class="mut">60 วินาที ตอบให้ได้มากที่สุด ถูก +10 × คอมโบ · ผิด −1 วินาที</p><button class="btn hot" id="st">เริ่ม!</button></div>`;
  $('#st').onclick = () => {
    $('#sg').innerHTML = `<div class="arena-top"><div class="timer" id="tm">60</div><div class="combo" id="cb"></div><div class="kan">คะแนน <b id="sc">0</b></div></div><div class="q kan" id="qq" style="font-size:1.6rem;text-align:center;margin:18px 0"></div><div class="choices" id="ch" style="grid-template-columns:1fr 1fr"></div>`;
    const next = () => {
      q = pick(GEN)(); n++;
      $('#qq').innerHTML = q.q;
      $('#ch').innerHTML = q.c.map((c, i) => `<button class="choice" style="justify-content:center;font-size:1.2rem" data-v="${esc(c)}">${c}</button>`).join('');
      $$('#ch .choice').forEach(b => b.onclick = () => {
        if (b.dataset.v === q.a) { combo++; ok++; const mul = combo >= 6 ? 3 : combo >= 3 ? 2 : 1; score += 10 * mul; b.classList.add('ok'); }
        else { combo = 0; left = Math.max(0, left - 1); b.classList.add('no'); }
        $('#sc').textContent = score; $('#cb').textContent = combo >= 3 ? `🔥 COMBO x${combo >= 6 ? 3 : 2}` : '';
        setTimeout(next, 180);
      });
    };
    next();
    timers.push(setInterval(() => {
      left--; const tm = $('#tm'); if (!tm) return; tm.textContent = left; tm.classList.toggle('low', left <= 10);
      if (left <= 0) {
        timers.forEach(clearInterval); timers = [];
        send({ type: 'game', game: 'speed', score });
        $('#sg').innerHTML = `<div style="font-size:3rem">🏁</div><div class="score-big">${score}</div><p>ตอบถูก ${ok} จาก ${n - 1} ข้อ ${score > (me.games.speed?.best || 0) ? '<br><b class="combo">🎉 สถิติใหม่!</b>' : ''}</p><div class="row" style="justify-content:center"><button class="btn hot" onclick="route()">เล่นอีกรอบ</button><a class="btn sec" href="#/games">กลับ</a></div>`;
      }
    }, 1000));
  };
}

/* Formula Match */
function matchGame(v) {
  const pairs = shuffle(FORMULA_PAIRS).slice(0, 6);
  const cards = shuffle(pairs.flatMap((p, i) => [{ i, s: p[0] }, { i, s: p[1] }]));
  let open = [], gone = 0, moves = 0, t0 = Date.now(), lock = false;
  v.innerHTML = `<a href="#/games" class="small">← เกมทั้งหมด</a><div class="arena-top" style="margin-top:8px"><h2 style="margin:0">🧩 Formula Match</h2><div class="kan">ครั้งที่เปิด <b id="mv">0</b> · <span id="tm">0</span> วิ</div></div>
  <div class="mgrid" id="mg">${cards.map((c, k) => `<div class="mcard" data-k="${k}"><div class="in"><div class="f">∑</div><div class="b">${c.s}</div></div></div>`).join('')}</div><div id="res"></div>`;
  timers.push(setInterval(() => { const e = $('#tm'); if (e) e.textContent = Math.round((Date.now() - t0) / 1000); }, 1000));
  $$('.mcard', v).forEach(el => el.onclick = () => {
    if (lock || el.classList.contains('open') || el.classList.contains('gone')) return;
    el.classList.add('open'); open.push(el);
    if (open.length === 2) {
      moves++; $('#mv').textContent = moves;
      const [a, b] = open.map(e => cards[+e.dataset.k]);
      if (a.i === b.i) { open.forEach(e => { e.classList.remove('open'); e.classList.add('gone'); }); open = []; gone++;
        if (gone === pairs.length) {
          timers.forEach(clearInterval); timers = [];
          const secs = Math.round((Date.now() - t0) / 1000), score = Math.max(50, 1000 - moves * 25 - secs * 4);
          send({ type: 'game', game: 'match', score });
          $('#res').innerHTML = `<div class="card" style="text-align:center;margin-top:14px"><div class="score-big">${score}</div><p>${moves} ครั้ง · ${secs} วินาที</p><div class="row" style="justify-content:center"><button class="btn" onclick="route()">เล่นอีกรอบ</button><a class="btn sec" href="#/games">กลับ</a></div></div>`;
        }
      } else { lock = true; setTimeout(() => { open.forEach(e => e.classList.remove('open')); open = []; lock = false; }, 850); }
    }
  });
}

/* Boss Battle */
function bossGame(v) {
  v.innerHTML = `<a href="#/games" class="small">← เกมทั้งหมด</a><div class="card" style="margin-top:8px;text-align:center"><div style="font-size:3.5rem">🐉</div><h1>Boss Battle</h1><p class="mut">เลือกด่าน (บท) ที่จะไปล้มบอส</p>
  <div class="row" style="justify-content:center"><span class="chip on" data-id="all">🌋 ทุกบท (บอสใหญ่)</span>${TOPICS.map(t => `<span class="chip" data-id="${t.id}">${t.icon} ${t.title}</span>`).join('')}</div></div>`;
  $$('.chip', v).forEach(c => c.onclick = () => fight(c.dataset.id));
  function fight(tid) {
    const pool = shuffle((tid === 'all' ? TOPICS : [TOPIC[tid]]).flatMap(t => t.practice.map(q => ({ ...q, t: t.id }))));
    const bosses = ['👾', '🐲', '🦖', '🤖', '👹'];
    let hp = 100, hearts = 3, i = 0, streak = 0, hits = 0; const face = pick(bosses);
    const dmg = tid === 'all' ? 15 : 20;
    const draw = () => {
      if (hp <= 0 || hearts <= 0 || i >= pool.length) {
        const win = hp <= 0, score = win ? 500 + hearts * 150 + hits * 20 : hits * 30;
        send({ type: 'game', game: 'boss', score });
        v.innerHTML = `<div class="card" style="text-align:center"><div style="font-size:4rem">${win ? '🏆' : '💀'}</div><h1>${win ? 'ล้มบอสสำเร็จ!' : 'พ่ายแพ้...'}</h1><div class="score-big">${score}</div><p class="mut">${win ? 'สุดยอด! ลองด่านอื่นต่อ' : 'กลับไปอ่านกล่องสูตรแล้วมาแก้มือ'}</p><div class="row" style="justify-content:center"><button class="btn hot" onclick="route()">ท้าใหม่</button><a class="btn sec" href="#/games">กลับ</a></div></div>`;
        return;
      }
      const q = pool[i], order = shuffle(q.c.map((_, k) => k));
      v.innerHTML = `<div class="card"><div class="arena-top"><span class="hearts">${'❤️'.repeat(hearts)}${'🖤'.repeat(3 - hearts)}</span><span class="combo">${streak >= 2 ? '🔥 คริติคอล x2' : ''}</span></div>
        <div class="boss-face" id="bf">${face}</div><div class="boss-hp"><i style="width:${hp}%"></i></div><div class="small mut" style="text-align:right">HP ${hp}</div>
        <div class="q" style="margin-top:10px">${q.q}</div><div class="choices">${order.map((k, n) => `<button class="choice" data-k="${k}"><span class="k">${KEYS[n]}</span><span>${q.c[k]}</span></button>`).join('')}</div><div class="explain hide"></div></div>`;
      $$('.choice', v).forEach(b => b.onclick = () => {
        const ok = +b.dataset.k === q.a;
        $$('.choice', v).forEach(x => { x.disabled = true; if (+x.dataset.k === q.a) x.classList.add('ok'); });
        if (ok) { streak++; hits++; hp = Math.max(0, hp - dmg * (streak >= 3 ? 2 : 1)); $('#bf').classList.add('hit'); $('.boss-hp i').style.width = hp + '%'; }
        else { streak = 0; hearts--; b.classList.add('no'); }
        const ex = $('.explain', v); ex.classList.remove('hide'); ex.innerHTML = `${ok ? '⚔️ โจมตีโดน!' : '💥 โดนบอสสวน!'} ${q.e}<div style="margin-top:8px"><button class="btn sm" id="go">ต่อไป →</button></div>`;
        $('#go').onclick = () => { i++; draw(); };
      });
    };
    draw();
  }
}

/* ---------- PROFILE ---------- */
function profile(v) {
  const L = level(me.xp);
  v.innerHTML = `<div class="card hero"><h1>${esc(me.name)}</h1><div class="rank">${L.rank}</div><div class="mut small">Lv${L.lv} · ${me.xp} XP · เรียนไปแล้ว ${Math.round(me.seconds / 60)} นาที</div><div class="bigbar"><i style="width:${L.pct}%"></i></div></div>
  <h2 style="margin-top:20px">🏅 เหรียญรางวัล (${me.badges.length}/${BADGES.length})</h2>
  <div class="grid g2">${BADGES.map(b => `<div class="badge-i ${me.badges.includes(b.id) ? 'got' : ''}"><span>${b.ic}</span><div><b class="kan">${b.name}</b><div class="small mut">${b.d}</div></div></div>`).join('')}</div>
  <h2 style="margin-top:20px">📈 ผลแต่ละบท</h2>
  <div class="card tbwrap"><table class="tb"><tr><th>บท</th><th>สถานะ</th><th>แบบฝึกหัด</th></tr>${TOPICS.map(t => { const r = trec(t.id); return `<tr><td>${t.icon} ${t.title}</td><td>${pillOf(status(t.id))}</td><td>${r?.bestTotal ? r.best + '/' + r.bestTotal : '–'}</td></tr>`; }).join('')}</table></div>
  <div style="text-align:center;margin-top:20px"><button class="btn sec" id="lo">ออกจากระบบ</button></div>`;
  $('#lo').onclick = () => logout();
}

/* ---------- boot ---------- */
(async function boot() {
  if (!token) return showAuth();
  try { me = await api('/api/me'); start(); } catch (e) { showAuth(); }
})();
