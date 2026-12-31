-- ============================================================================
-- Security verification suite for supabase/migrations/0032_security_lockdown.sql
-- ============================================================================
-- Run against a disposable PostgreSQL 16 + pgvector instance matching the
-- actual 12-table production schema (migrations 0001 -> 0030, NO 0031, NO
-- storage schema required), followed by 0032_security_lockdown.sql:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/0032_security_lockdown.test.sql
--
-- NEVER run against production data.
-- ============================================================================

begin;

-- Seed two isolated users, one project each, one conversation each, and one
-- memory/code chunk for Bob.
insert into auth.users (id, email, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', 'alice@example.test', '{}'::jsonb),
  ('22222222-2222-2222-2222-222222222222', 'bob@example.test', '{}'::jsonb)
on conflict (id) do nothing;

insert into public.projects (id, user_id, name, color)
values
  ('aaaaaaa1-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', 'Alice Project', 'default'),
  ('bbbbbbb2-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222', 'Bob Project', 'default')
on conflict (id) do nothing;

insert into public.conversations (id, user_id, title, model_id, project_id)
values
  ('ccccccc1-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', 'Alice Conv', 'test-model', 'aaaaaaa1-1111-1111-1111-111111111111'),
  ('ccccccc2-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222', 'Bob Conv', 'test-model', 'bbbbbbb2-2222-2222-2222-222222222222')
on conflict (id) do nothing;

insert into public.user_memories (user_id, content, embedding)
values (
  '22222222-2222-2222-2222-222222222222',
  'Bob private secret memory',
  array_fill(0.1::real, array[384])::vector(384)
);

insert into public.repo_indexes (id, user_id, repo_full_name, status)
values (
  'ddddddd2-2222-2222-2222-222222222222',
  '22222222-2222-2222-2222-222222222222',
  'bob/private-repo',
  'ready'
);

insert into public.code_chunks (index_id, path, chunk_index, start_line, end_line, content, embedding)
values (
  'ddddddd2-2222-2222-2222-222222222222',
  'src/secret.ts',
  0, 1, 5,
  'export const SECRET = "bob-only";',
  array_fill(0.1::real, array[384])::vector(384)
);

-- ── 1. Verify actual 12-table schema invariants & dropped objects ───────────
do $$
declare
  v_table_count integer;
begin
  select count(*) into v_table_count
    from pg_tables
   where schemaname = 'public';
  if v_table_count <> 12 then
    raise exception 'FAIL: expected 12 public tables, got %', v_table_count;
  end if;

  if exists (
    select 1 from pg_tables
     where schemaname = 'public' and not rowsecurity
  ) then
    raise exception 'FAIL: at least one public table does not have RLS enabled';
  end if;

  if to_regclass('public.payments') is not null then
    raise exception 'FAIL: public.payments must not exist';
  end if;

  if exists (
    select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'set_user_tier_by_admin'
  ) then
    raise exception 'FAIL: set_user_tier_by_admin still exists';
  end if;

  if exists (
    select 1 from pg_views
     where schemaname = 'public' and viewname = 'credit_usage_daily'
  ) then
    raise exception 'FAIL: credit_usage_daily view still exists';
  end if;

  if (
    select count(*) from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'match_memories'
  ) <> 1 then
    raise exception 'FAIL: expected exactly 1 match_memories overload';
  end if;

  if not exists (
    select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'touch_updated_at'
       and 'search_path=public' = any(coalesce(p.proconfig, array[]::text[]))
  ) then
    raise exception 'FAIL: touch_updated_at missing search_path=public';
  end if;

  -- Confirm restrictive policies exist on public.conversations
  if (
    select count(*) from pg_policies
     where schemaname = 'public'
       and tablename = 'conversations'
       and permissive = 'RESTRICTIVE'
       and policyname in ('conversations_insert_project_own', 'conversations_update_project_own')
  ) <> 2 then
    raise exception 'FAIL: conversations project policies must be RESTRICTIVE';
  end if;

  raise notice 'PASS: 12-table schema invariants, RLS, drops, and search_path checks';
end $$;

-- Simulate PostgREST session (non-superuser authenticator switching role)
set session authorization authenticator;

-- ── 2. anon role cannot execute any of the 6 active RPCs ────────────────────
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select set_config('request.jwt.claim.role', 'anon', true);

do $$
declare
  v_vec vector(384) := array_fill(0.1::real, array[384])::vector(384);
begin
  begin
    perform public.spend_credits('11111111-1111-1111-1111-111111111111', 'chat', 1);
    raise exception 'FAIL: anon executed spend_credits';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.reserve_credits('11111111-1111-1111-1111-111111111111', 1);
    raise exception 'FAIL: anon executed reserve_credits';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.settle_reserved_credits('11111111-1111-1111-1111-111111111111', 1, 0, false);
    raise exception 'FAIL: anon executed settle_reserved_credits';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.match_memories(v_vec, 0.0, 5, '22222222-2222-2222-2222-222222222222');
    raise exception 'FAIL: anon executed match_memories';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.match_code_chunks(v_vec, 0.0, 5, '22222222-2222-2222-2222-222222222222', 'bob/private-repo');
    raise exception 'FAIL: anon executed match_code_chunks';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.set_user_tier('free');
    raise exception 'FAIL: anon executed set_user_tier';
  exception when insufficient_privilege then null;
  end;

  raise notice 'PASS: anon blocked on all 6 RPCs';
end $$;

reset role;

-- ── 3. authenticated User A tests (P0-01, P0-03, P0-04, P0-05) ──────────────
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111"}', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

do $$
declare
  v_vec vector(384) := array_fill(0.1::real, array[384])::vector(384);
  v_row record;
  v_cnt integer;
begin
  begin
    perform public.spend_credits('11111111-1111-1111-1111-111111111111', 'chat', 1);
    raise exception 'FAIL: authenticated executed spend_credits';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.reserve_credits('11111111-1111-1111-1111-111111111111', 1);
    raise exception 'FAIL: authenticated executed reserve_credits';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.settle_reserved_credits('11111111-1111-1111-1111-111111111111', 1, 0, false);
    raise exception 'FAIL: authenticated executed settle_reserved_credits';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.match_memories(v_vec, 0.0, 5, '22222222-2222-2222-2222-222222222222');
    raise exception 'FAIL: authenticated executed match_memories';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.match_code_chunks(v_vec, 0.0, 5, '22222222-2222-2222-2222-222222222222', 'bob/private-repo');
    raise exception 'FAIL: authenticated executed match_code_chunks';
  exception when insufficient_privilege then null;
  end;

  -- P0-01: set_user_tier('pro') must fail; set_user_tier('free') must succeed.
  begin
    perform public.set_user_tier('pro');
    raise exception 'FAIL: authenticated upgraded self to pro';
  exception when raise_exception then
    if sqlerrm not ilike '%requires verified payment%' then
      raise exception 'FAIL: unexpected error on set_user_tier(pro): %', sqlerrm;
    end if;
  end;

  select * into v_row from public.set_user_tier('free');
  if v_row.tier <> 'free' or v_row.daily_limit <> 50 or v_row.tier_expires_at is not null then
    raise exception 'FAIL: set_user_tier(free) returned unexpected row: %', v_row;
  end if;

  -- P0-05: conversations RLS isolation.
  select count(*) into v_cnt
    from public.conversations
   where id = 'ccccccc2-2222-2222-2222-222222222222';
  if v_cnt <> 0 then
    raise exception 'FAIL: Alice read Bob conversation';
  end if;

  begin
    insert into public.conversations (user_id, title, model_id, project_id)
    values ('22222222-2222-2222-2222-222222222222', 'Injected into Bob', 'test-model', null);
    raise exception 'FAIL: Alice inserted conversation for Bob';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.conversations (user_id, title, model_id, project_id)
    values ('11111111-1111-1111-1111-111111111111', 'Foreign Project', 'test-model', 'bbbbbbb2-2222-2222-2222-222222222222');
    raise exception 'FAIL: Alice inserted conversation pointing to Bob project';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.conversations
       set user_id = '22222222-2222-2222-2222-222222222222'
     where id = 'ccccccc1-1111-1111-1111-111111111111';
    raise exception 'FAIL: Alice transferred conversation ownership to Bob';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.conversations
       set project_id = 'bbbbbbb2-2222-2222-2222-222222222222'
     where id = 'ccccccc1-1111-1111-1111-111111111111';
    raise exception 'FAIL: Alice linked own conversation to Bob project';
  exception when insufficient_privilege then null;
  end;

  -- Legitimate own conversation insert & update (null project and own project) still work.
  insert into public.conversations (id, user_id, title, model_id, project_id)
  values ('ccccccc3-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', 'Alice Own', 'test-model', null);

  update public.conversations
     set project_id = 'aaaaaaa1-1111-1111-1111-111111111111'
   where id = 'ccccccc3-1111-1111-1111-111111111111';

  raise notice 'PASS: authenticated User A isolation & RPC checks';
end $$;

reset role;

-- ── 4. service_role retains full access to all 5 server-only RPCs ───────────
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);

do $$
declare
  v_vec vector(384) := array_fill(0.1::real, array[384])::vector(384);
  v_res record;
  v_cnt integer;
begin
  select * into v_res from public.reserve_credits('11111111-1111-1111-1111-111111111111', 2);
  if not v_res.ok then
    raise exception 'FAIL: service_role reserve_credits returned ok=false';
  end if;

  select * into v_res from public.settle_reserved_credits('11111111-1111-1111-1111-111111111111', 2, 1, true, 'chat', 'test-model', null, 0);
  if v_res.used_today <> 1 then
    raise exception 'FAIL: expected used_today=1, got %', v_res.used_today;
  end if;

  select * into v_res from public.spend_credits('11111111-1111-1111-1111-111111111111', 'chat', 1, 'test-model', null, 0);
  if v_res.over_limit or v_res.used_today <> 2 then
    raise exception 'FAIL: spend_credits unexpected result: %', v_res;
  end if;

  select count(*) into v_cnt
    from public.match_memories(v_vec, 0.5, 5, '22222222-2222-2222-2222-222222222222');
  if v_cnt <> 1 then
    raise exception 'FAIL: service_role match_memories expected 1 row, got %', v_cnt;
  end if;

  select count(*) into v_cnt
    from public.match_code_chunks(v_vec, 0.5, 5, '22222222-2222-2222-2222-222222222222', 'bob/private-repo');
  if v_cnt <> 1 then
    raise exception 'FAIL: service_role match_code_chunks expected 1 row, got %', v_cnt;
  end if;

  raise notice 'PASS: service_role RPCs work cleanly';
end $$;

reset role;
reset session authorization;

rollback;
