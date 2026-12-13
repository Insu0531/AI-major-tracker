-- KNU 시간표 · 전체 오픈 채팅 (Supabase)
-- schema.sql 을 먼저 실행한 뒤, 이 파일을 SQL Editor 에 붙여 넣고 Run. 여러 번 실행해도 안전하다.
--
-- 원칙
--   - 로그인한 사람만 읽고 쓴다. 이름은 구글 이름이 아니라 무작위 닉네임(직접 입력 불가 → 욕설 닉네임 없음)
--   - 한 번에 300자, 2초에 1번 · 1분에 10번까지. 간단한 금칙어는 DB에서 막는다
--   - 서로 다른 3명이 신고하면 자동으로 지워진다(운영자 검토용으로 chat_removed 에 30일 보관)
--   - 대화는 7일 뒤 자동 삭제. 회원 탈퇴 시 내 메시지도 즉시 삭제
--   - 지워진 메시지는 실시간 DELETE 이벤트로 모든 화면에서 바로 사라진다
--
-- 운영자 할 일 (대시보드 Table Editor)
--   - 메시지 지우기: chat_messages 에서 행 삭제
--   - 이용 정지: chat_bans 에 (user_id, until, reason) 추가. 영구 정지는 until 을 비워 둠
--   - 신고로 지워진 메시지 보기: chat_removed


-- ── 표 ─────────────────────────────────────────────

create table if not exists public.chat_nicks (
  user_id uuid primary key references auth.users (id) on delete cascade,
  nick text not null,
  reroll_day date,
  reroll_count int not null default 0
);

create table if not exists public.chat_messages (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  nick text not null default '',
  body text not null check (char_length(body) between 1 and 300),
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_time_idx on public.chat_messages (created_at desc);
create index if not exists chat_messages_user_idx on public.chat_messages (user_id, created_at desc);

create table if not exists public.chat_reports (
  message_id bigint not null references public.chat_messages (id) on delete cascade,
  reporter uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (message_id, reporter)
);

create table if not exists public.chat_blocks (
  user_id uuid not null references auth.users (id) on delete cascade,
  blocked uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, blocked)
);

create table if not exists public.chat_bans (
  user_id uuid primary key references auth.users (id) on delete cascade,
  until timestamptz,            -- 비우면 영구
  reason text not null default '',
  created_at timestamptz not null default now()
);

-- 신고로 지워진 메시지 (운영자만 봄, 30일 보관)
create table if not exists public.chat_removed (
  id bigint primary key,
  user_id uuid,
  nick text,
  body text,
  created_at timestamptz,
  removed_at timestamptz not null default now(),
  reason text not null default 'reports'
);

-- ── 닉네임 ─────────────────────────────────────────

create or replace function public.random_chat_nick()
returns text
language sql
volatile
as $$
  select (array['졸린','배고픈','성실한','느긋한','용감한','수줍은','부지런한','행복한','조용한','씩씩한','엉뚱한','다정한','명랑한','침착한','반짝이는','포근한'])[1 + floor(random() * 16)::int]
      || ' '
      || (array['도토리','다람쥐','고양이','부엉이','수달','펭귄','너구리','토끼','고슴도치','판다','여우','오리','거북이','햄스터','참새','강아지'])[1 + floor(random() * 16)::int]
      || ' ' || lpad((floor(random() * 10000))::int::text, 4, '0');
$$;

-- 내 닉네임 (없으면 만든다)
create or replace function public.get_chat_nick()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare v text;
begin
  if auth.uid() is null then raise exception '로그인이 필요해요'; end if;
  select nick into v from chat_nicks where user_id = auth.uid();
  if v is null then
    insert into chat_nicks (user_id, nick) values (auth.uid(), random_chat_nick())
    on conflict (user_id) do nothing;
    select nick into v from chat_nicks where user_id = auth.uid();
  end if;
  return v;
end;
$$;

-- 닉네임 새로 뽑기 (하루 3번까지 — 신고를 피하려고 계속 바꾸는 것 방지)
create or replace function public.reroll_chat_nick()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare v text; v_day date := (now() at time zone 'Asia/Seoul')::date;
begin
  if auth.uid() is null then raise exception '로그인이 필요해요'; end if;
  perform get_chat_nick();
  update chat_nicks
     set nick = random_chat_nick(),
         reroll_count = case when reroll_day = v_day then reroll_count + 1 else 1 end,
         reroll_day = v_day
   where user_id = auth.uid()
     and (reroll_day is distinct from v_day or reroll_count < 3)
   returning nick into v;
  if v is null then raise exception '닉네임은 하루에 3번까지 바꿀 수 있어요'; end if;
  return v;
end;
$$;

-- ── 보내기 검사 (트리거) ───────────────────────────

create or replace function public.chat_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_last timestamptz; v_recent int;
begin
  if new.user_id is distinct from auth.uid() then raise exception '로그인이 필요해요'; end if;
  if exists (select 1 from chat_bans b where b.user_id = new.user_id and (b.until is null or b.until > now())) then
    raise exception '채팅 이용이 제한된 계정이에요';
  end if;
  new.body := btrim(new.body);
  if char_length(new.body) = 0 then raise exception '내용을 입력해 주세요'; end if;
  if char_length(new.body) > 300 then raise exception '300자까지 보낼 수 있어요'; end if;
  -- 간단한 금칙어 (띄어쓰기·특수문자 넣어 피하는 것까지 완벽히 막지는 못함 → 신고로 보완)
  if regexp_replace(lower(new.body), '[\s\.\-_*~!@#$%^&()]', '', 'g')
     ~ '(씨발|시발|ㅅㅂ|ㅆㅂ|병신|ㅂㅅ|좆|존나|느금|니애미|니미|애미|애비|개새|새끼|썅|fuck|shit|bitch|섹스|야동|카지노|토토|바카라)' then
    raise exception '쓸 수 없는 말이 들어 있어요';
  end if;
  select max(created_at), count(*) filter (where created_at > now() - interval '1 minute')
    into v_last, v_recent
    from chat_messages where user_id = new.user_id and created_at > now() - interval '1 minute';
  if v_last is not null and v_last > now() - interval '2 seconds' then raise exception '조금 천천히 보내 주세요'; end if;
  if v_recent >= 10 then raise exception '1분에 10개까지 보낼 수 있어요. 잠시 후 다시 보내 주세요'; end if;
  new.nick := get_chat_nick();
  new.created_at := now();
  -- 오래된 대화 정리 (7일), 신고 보관함 정리 (30일)
  delete from chat_messages where created_at < now() - interval '7 days';
  delete from chat_removed where removed_at < now() - interval '30 days';
  return new;
end;
$$;

drop trigger if exists chat_before_insert on public.chat_messages;
create trigger chat_before_insert
  before insert on public.chat_messages
  for each row execute function public.chat_before_insert();

-- ── 신고 · 숨기기 ──────────────────────────────────

-- 신고: 같은 메시지를 서로 다른 3명이 신고하면 지운다(보관함으로). 지워졌으면 true
create or replace function public.report_chat_message(p_id bigint)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare v_owner uuid; v_count int;
begin
  if auth.uid() is null then raise exception '로그인이 필요해요'; end if;
  select user_id into v_owner from chat_messages where id = p_id;
  if v_owner is null then return true; end if;
  if v_owner = auth.uid() then raise exception '내 메시지는 신고할 수 없어요'; end if;
  insert into chat_reports (message_id, reporter) values (p_id, auth.uid()) on conflict do nothing;
  select count(*) into v_count from chat_reports where message_id = p_id;
  if v_count >= 3 then
    insert into chat_removed (id, user_id, nick, body, created_at)
      select id, user_id, nick, body, created_at from chat_messages where id = p_id
      on conflict (id) do nothing;
    delete from chat_messages where id = p_id;
    return true;
  end if;
  return false;
end;
$$;

-- 이 사람 메시지 안 보기 (메시지 번호로. 상대 계정 식별자는 화면에 안 씀)
create or replace function public.block_chat_author(p_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_owner uuid;
begin
  if auth.uid() is null then raise exception '로그인이 필요해요'; end if;
  select user_id into v_owner from chat_messages where id = p_id;
  if v_owner is null or v_owner = auth.uid() then return; end if;
  insert into chat_blocks (user_id, blocked) values (auth.uid(), v_owner) on conflict do nothing;
end;
$$;

create or replace function public.clear_chat_blocks()
returns void
language sql
security definer
set search_path = public
as $$
  delete from chat_blocks where user_id = auth.uid();
$$;

-- ── RLS ────────────────────────────────────────────

alter table public.chat_nicks enable row level security;
alter table public.chat_messages enable row level security;
alter table public.chat_reports enable row level security;
alter table public.chat_blocks enable row level security;
alter table public.chat_bans enable row level security;
alter table public.chat_removed enable row level security;

-- 메시지: 로그인한 사람은 읽기(내가 숨긴 사람 것 제외), 내 이름으로만 쓰기, 내 것만 지우기. 수정은 없음
drop policy if exists "chat: 읽기" on public.chat_messages;
create policy "chat: 읽기" on public.chat_messages for select to authenticated
  using (not exists (select 1 from public.chat_blocks b where b.user_id = auth.uid() and b.blocked = chat_messages.user_id));
drop policy if exists "chat: 쓰기" on public.chat_messages;
create policy "chat: 쓰기" on public.chat_messages for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "chat: 내 것 지우기" on public.chat_messages;
create policy "chat: 내 것 지우기" on public.chat_messages for delete to authenticated using (user_id = auth.uid());

drop policy if exists "chat_blocks: 내 것 읽기" on public.chat_blocks;
create policy "chat_blocks: 내 것 읽기" on public.chat_blocks for select to authenticated using (user_id = auth.uid());

revoke all on public.chat_nicks, public.chat_messages, public.chat_reports, public.chat_blocks, public.chat_bans, public.chat_removed from anon, authenticated;
grant select, delete on public.chat_messages to authenticated;
grant insert (body) on public.chat_messages to authenticated;
grant select on public.chat_blocks to authenticated;

revoke all on function public.random_chat_nick(), public.get_chat_nick(), public.reroll_chat_nick(), public.chat_before_insert(),
  public.report_chat_message(bigint), public.block_chat_author(bigint), public.clear_chat_blocks() from public, anon;
grant execute on function public.get_chat_nick(), public.reroll_chat_nick(),
  public.report_chat_message(bigint), public.block_chat_author(bigint), public.clear_chat_blocks() to authenticated;

-- ── 실시간 ─────────────────────────────────────────
-- 새 메시지(INSERT)와 지워진 메시지(DELETE)를 화면에 바로 보낸다. 실시간도 위 읽기 규칙(RLS)을 따른다.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_messages') then
    alter publication supabase_realtime add table public.chat_messages;
  end if;
end $$;
