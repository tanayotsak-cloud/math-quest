-- =====================================================================
-- MATH QUEST : ฐานข้อมูล Supabase
-- วิธีใช้: Supabase Dashboard → SQL Editor → New query → วางทั้งไฟล์ → Run
-- (รันซ้ำได้ ไม่ลบข้อมูลเดิม)
--
-- ความปลอดภัย:
--  * ทุกตารางเปิด RLS และไม่มี policy → anon key อ่าน/เขียนตารางตรงๆ ไม่ได้เลย
--  * นักเรียนเข้าถึงได้เฉพาะผ่านฟังก์ชัน student_* ที่ต้องใช้ token ของตัวเอง
--  * ฟังก์ชัน admin_* ใช้ได้เฉพาะผู้ที่ล็อกอิน Supabase Auth และมีอีเมลอยู่ในตาราง admins
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.students (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  name_key   text not null unique,
  pin_hash   text not null,
  fails      int  not null default 0,
  lock_until timestamptz,
  data       jsonb not null default '{"seconds":0,"xp":0,"topics":{},"exams":[],"games":{},"badges":[]}',
  created    timestamptz not null default now(),
  last_seen  timestamptz not null default now()
);
create table if not exists public.sessions (
  token      text primary key,
  student_id uuid not null references public.students on delete cascade,
  created    timestamptz not null default now()
);
create table if not exists public.activity (
  id         bigserial primary key,
  student_id uuid not null references public.students on delete cascade,
  t          timestamptz not null default now(),
  k          text,
  d          text
);
create index if not exists activity_student_t on public.activity(student_id, t desc);
create table if not exists public.admins (email text primary key);

alter table public.students enable row level security;
alter table public.sessions enable row level security;
alter table public.activity enable row level security;
alter table public.admins   enable row level security;
revoke all on public.students, public.sessions, public.activity, public.admins from anon, authenticated;

-- ---------------------------------------------------------------- helpers
create or replace function public._topics() returns text[] language sql immutable as $$
  select array['set','logic','real','power','func','explog','line','conic','trig',
               'matrix','vector','complex','seq','calc','count','prob','stat','dist']
$$;

create or replace function public._ep(ts timestamptz) returns bigint language sql immutable as $$
  select extract(epoch from ts)::bigint
$$;

create or replace function public._me(s public.students) returns jsonb language sql stable as $$
  select s.data || jsonb_build_object('id', s.id, 'name', s.name,
         'created', public._ep(s.created), 'lastSeen', public._ep(s.last_seen))
$$;

create or replace function public._sid(p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  select student_id into v from sessions where token = p_token;
  if v is null then raise exception 'login' using errcode = 'P0001'; end if;
  return v;
end $$;

create or replace function public._is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.role() = 'authenticated', false)
     and exists (select 1 from admins where lower(email) = lower(auth.jwt() ->> 'email'))
$$;

-- ใช้ตรรกะเดียวกับเว็บ: ผ่านบท = อ่านจบ + แบบฝึกหัดได้ ≥ 60%
create or replace function public._done(d jsonb) returns int language sql immutable as $$
  select count(*)::int from jsonb_each(coalesce(d->'topics','{}')) t(k, r)
  where (r->>'read')::boolean and coalesce((r->>'bestTotal')::int,0) > 0
    and (r->>'best')::numeric / (r->>'bestTotal')::numeric >= 0.6
$$;

-- ---------------------------------------------------------------- event logic
create or replace function public._apply(st jsonb, ev jsonb, sid uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  typ  text := ev->>'type';
  tid  text := ev->>'topic';
  nowe bigint := public._ep(now());
  gain int := 0;
  r    jsonb;
  i int; sc int; tot int; sec int; best int; btot int;
  scn numeric; totn numeric; kind text; g text; rec jsonb; b text; bt jsonb; e jsonb;
begin
  if tid is not null and not (tid = any(public._topics())) then
    return jsonb_build_object('data', st, 'gain', 0);
  end if;
  if tid is not null then
    r := coalesce(st->'topics'->tid, jsonb_build_object('visits',0,'first',nowe,'last',nowe,'read',false,
         'readAt',null,'best',0,'bestTotal',0,'attempts',0,'seconds',0,'sections','[]'::jsonb));
  end if;

  if typ = 'visit' and tid is not null then
    if (r->>'visits')::int = 0 then gain := 10; end if;
    r := r || jsonb_build_object('visits', (r->>'visits')::int + 1, 'last', nowe);
    insert into activity(student_id, k, d) values (sid, 'เปิดบทเรียน', tid);

  elsif typ = 'section' and tid is not null then
    i := coalesce((ev->>'index')::int, -1);
    if i between 0 and 29 and not ((r->'sections') @> to_jsonb(i)) then
      r := jsonb_set(r, '{sections}', (r->'sections') || to_jsonb(i));
      gain := 3;
    end if;

  elsif typ = 'read' and tid is not null then
    if not (r->>'read')::boolean then
      r := r || jsonb_build_object('read', true, 'readAt', nowe);
      gain := 50;
      insert into activity(student_id, k, d) values (sid, 'อ่านจบ', tid);
    end if;

  elsif typ = 'practice' and tid is not null then
    tot  := greatest(1, coalesce((ev->>'total')::int, 1));
    sc   := least(greatest(coalesce((ev->>'score')::int, 0), 0), tot);
    best := (r->>'best')::int; btot := (r->>'bestTotal')::int;
    r := r || jsonb_build_object('attempts', (r->>'attempts')::int + 1);
    if btot = 0 or sc::numeric / tot > best::numeric / greatest(1, btot) then
      gain := gain + greatest(0, sc - best) * 15;
      r := r || jsonb_build_object('best', sc, 'bestTotal', tot);
    end if;
    gain := gain + 5;
    insert into activity(student_id, k, d) values (sid, 'ทำแบบฝึกหัด', tid || ' ' || sc || '/' || tot);

  elsif typ = 'heartbeat' then
    sec := least(greatest(coalesce((ev->>'seconds')::int, 0), 0), 120);
    st := jsonb_set(st, '{seconds}', to_jsonb(coalesce((st->>'seconds')::int, 0) + sec));
    if tid is not null then r := r || jsonb_build_object('seconds', (r->>'seconds')::int + sec); end if;

  elsif typ = 'exam' then
    kind := left(coalesce(ev->>'kind', 'mock'), 20);
    scn  := coalesce((ev->>'score')::numeric, 0);
    totn := coalesce(nullif((ev->>'total')::numeric, 0), 1);
    select coalesce(jsonb_object_agg(key, value), '{}') into bt
      from jsonb_each(case when jsonb_typeof(ev->'byTopic') = 'object' then ev->'byTopic' else '{}' end)
      where key = any(public._topics());
    e := jsonb_build_object('kind', kind, 'score', scn, 'total', totn, 'at', nowe,
                            'seconds', coalesce((ev->>'seconds')::int, 0), 'byTopic', bt);
    st := jsonb_set(st, '{exams}', (
      select coalesce(jsonb_agg(x order by o), '[]') from (
        select x, o from jsonb_array_elements(coalesce(st->'exams', '[]') || jsonb_build_array(e))
          with ordinality t(x, o) order by o desc limit 60) q));
    gain := 20 + floor(100 * scn / totn)::int;
    insert into activity(student_id, k, d) values (sid, 'สอบ', kind || ' ' || trim_scale(scn) || '/' || trim_scale(totn));

  elsif typ = 'game' then
    g := left(coalesce(ev->>'game', ''), 20);
    sc := coalesce((ev->>'score')::int, 0);
    rec := coalesce(st->'games'->g, jsonb_build_object('best', 0, 'plays', 0, 'last', 0));
    rec := rec || jsonb_build_object('plays', (rec->>'plays')::int + 1, 'last', nowe,
                                     'best', greatest((rec->>'best')::int, sc));
    st := jsonb_set(st, array['games', g], rec);
    gain := least(60, 5 + sc / 20);
    insert into activity(student_id, k, d) values (sid, 'เล่นเกม', g || ' ' || sc);

  elsif typ = 'badge' then
    b := left(coalesce(ev->>'badge', ''), 30);
    if b <> '' and not ((st->'badges') @> to_jsonb(b)) then
      st := jsonb_set(st, '{badges}', (st->'badges') || to_jsonb(b));
      gain := 25;
    end if;
  end if;

  if tid is not null then st := jsonb_set(st, array['topics', tid], r); end if;
  st := jsonb_set(st, '{xp}', to_jsonb(coalesce((st->>'xp')::int, 0) + gain));
  return jsonb_build_object('data', st, 'gain', gain);
end $$;

-- ---------------------------------------------------------------- student API
create or replace function public.student_login(p_name text, p_pin text, p_mode text default 'login') returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare s students; v_key text := lower(trim(p_name)); tok text;
begin
  p_name := left(trim(coalesce(p_name, '')), 30);
  if length(p_name) < 2 or p_pin !~ '^\d{4}$' then
    raise exception 'ชื่อต้องยาว 2 ตัวขึ้นไป และ PIN เป็นตัวเลข 4 หลัก';
  end if;
  select * into s from students where name_key = v_key;
  if not found then
    if p_mode <> 'register' then raise exception 'ยังไม่มีชื่อนี้ กด "สมัครใหม่" ได้เลย'; end if;
    insert into students(name, name_key, pin_hash) values (p_name, v_key, crypt(p_pin, gen_salt('bf')))
      returning * into s;
    insert into activity(student_id, k, d) values (s.id, 'สมัคร', '');
  else
    if s.lock_until is not null and s.lock_until > now() then
      raise exception 'ใส่ PIN ผิดหลายครั้ง รอ 5 นาทีแล้วลองใหม่';
    end if;
    if crypt(p_pin, s.pin_hash) <> s.pin_hash then
      update students set fails = fails + 1,
        lock_until = case when fails + 1 >= 5 then now() + interval '5 minutes' else null end
        where id = s.id;
      if p_mode = 'register' then raise exception 'ชื่อนี้มีคนใช้แล้ว ลองชื่ออื่น หรือกด "เข้าสู่ระบบ"'; end if;
      raise exception 'PIN ไม่ถูกต้อง';
    end if;
    update students set fails = 0, lock_until = null, last_seen = now() where id = s.id returning * into s;
    insert into activity(student_id, k, d) values (s.id, 'เข้าสู่ระบบ', '');
  end if;
  tok := encode(gen_random_bytes(24), 'hex');
  insert into sessions(token, student_id) values (tok, s.id);
  return jsonb_build_object('token', tok, 'me', public._me(s));
end $$;

create or replace function public.student_me(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s students;
begin
  select * into s from students where id = public._sid(p_token);
  return public._me(s);
end $$;

create or replace function public.student_logout(p_token text) returns jsonb
language sql security definer set search_path = public as $$
  delete from sessions where token = p_token returning jsonb_build_object('ok', true)
$$;

create or replace function public.student_event(p_token text, p_events jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare sid uuid := public._sid(p_token); s students; st jsonb; res jsonb; ev jsonb; total int := 0; n int := 0;
begin
  select * into s from students where id = sid for update;
  st := s.data;
  for ev in select * from jsonb_array_elements(case when jsonb_typeof(p_events) = 'array' then p_events else jsonb_build_array(p_events) end) loop
    n := n + 1; exit when n > 50;
    if jsonb_typeof(ev) = 'object' then
      res := public._apply(st, ev, sid);
      st := res->'data'; total := total + (res->>'gain')::int;
    end if;
  end loop;
  update students set data = st, last_seen = now() where id = sid returning * into s;
  return jsonb_build_object('gain', total, 'me', public._me(s));
end $$;

create or replace function public.leaderboard(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public._sid(p_token);
  return (select coalesce(jsonb_agg(x), '[]') from (
    select jsonb_build_object('name', name, 'xp', (data->>'xp')::int, 'done', public._done(data)) x
    from students order by (data->>'xp')::int desc limit 20) q);
end $$;

-- ---------------------------------------------------------------- admin API
create or replace function public.admin_students() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public._is_admin() then raise exception 'admin only'; end if;
  return (select coalesce(jsonb_agg(public._me(s) order by s.last_seen desc), '[]') from students s);
end $$;

create or replace function public.admin_student(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s students;
begin
  if not public._is_admin() then raise exception 'admin only'; end if;
  select * into s from students where id = p_id;
  if not found then raise exception 'notfound'; end if;
  return public._me(s) || jsonb_build_object('log', (
    select coalesce(jsonb_agg(jsonb_build_object('t', public._ep(t), 'k', k, 'd', d) order by t), '[]')
    from (select * from activity where student_id = p_id order by t desc limit 150) a));
end $$;

create or replace function public.admin_reset_pin(p_id uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public._is_admin() then raise exception 'admin only'; end if;
  if p_pin !~ '^\d{4}$' then raise exception 'PIN ต้องเป็นตัวเลข 4 หลัก'; end if;
  update students set pin_hash = crypt(p_pin, gen_salt('bf')), fails = 0, lock_until = null where id = p_id;
  delete from sessions where student_id = p_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_delete(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public._is_admin() then raise exception 'admin only'; end if;
  delete from students where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- permissions
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.student_login(text, text, text), public.student_me(text),
  public.student_logout(text), public.student_event(text, jsonb), public.leaderboard(text) to anon, authenticated;
grant execute on function public.admin_students(), public.admin_student(uuid),
  public.admin_reset_pin(uuid, text), public.admin_delete(uuid) to authenticated;
