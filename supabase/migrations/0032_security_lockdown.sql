-- ============================================================================
-- 0032_security_lockdown.sql — Phase 1 critical security remediation
-- ============================================================================
-- Run this once after 0030_repo_indexing.sql.
--
-- Schema compatibility:
--   - Targets the actual 12-table `public` schema (migrations 0001 -> 0030).
--   - Has ZERO dependency on 0031_payments.sql.
--   - Does NOT create or modify any payment tables, payment functions, or
--     storage buckets (payments are deferred until a gateway is selected).
--
-- Remediates audit findings:
--   - P0-01: Restrict public.set_user_tier(text) strictly to self-serve 'free'.
--   - P0-03: Lock down public.match_code_chunks to service_role only.
--   - P0-04: Drop unused public.set_user_tier_by_admin, drop stale vector(1024)
--            match_memories overload, add strict service_role guards, and
--            revoke PUBLIC/anon/authenticated on spend_credits, reserve_credits,
--            settle_reserved_credits, match_memories, and match_code_chunks.
--   - P0-05: Fix public.conversations RLS policy composition (WITH CHECK on
--            conversations_update_own; AS RESTRICTIVE on project ownership
--            insert/update policies).
--   - P1-01: Drop exposed public.credit_usage_daily view (unused in src/).
--   - P3:    Pin search_path = public on public.touch_updated_at().
--
-- Preserves:
--   - Self-serve downgrade to 'free' via /api/profile/tier
--   - Server credit reserve/settle/spend & memory/code search (service_role)
--   - All existing 12 public tables and user-facing RLS flows
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. P3 — Pin search_path on trigger helper function (defense-in-depth)
-- ----------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. P0-01 — Restrict public.set_user_tier(p_tier) strictly to 'free'
-- ----------------------------------------------------------------------------
-- Drop first inside the transaction so older return signatures are replaced
-- cleanly while keeping grants explicit below.
drop function if exists public.set_user_tier(text);

create function public.set_user_tier(p_tier text)
returns table (
  user_id uuid,
  tier text,
  daily_limit integer,
  used_today integer,
  remaining integer,
  tier_expires_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Not authenticated';
  end if;
  if p_tier is distinct from 'free' then
    raise exception 'Pro tier activation requires verified payment';
  end if;

  update public.user_credits c
     set tier = 'free',
         daily_limit = 50,
         tier_expires_at = null
   where c.user_id = v_user;

  if not found then
    insert into public.user_credits (user_id, tier, daily_limit, tier_expires_at)
    values (v_user, 'free', 50, null);
  end if;

  return query
    select c.user_id,
           c.tier,
           c.daily_limit,
           c.used_today,
           greatest(0, c.daily_limit - c.used_today) as remaining,
           c.tier_expires_at
      from public.user_credits c
     where c.user_id = v_user;
end;
$$;

revoke all on function public.set_user_tier(text) from public, anon;
grant execute on function public.set_user_tier(text) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. P0-03 & P0-04 — Lock down server-only SECURITY DEFINER RPCs
-- ----------------------------------------------------------------------------
drop function if exists public.set_user_tier_by_admin(uuid, text);
drop function if exists public.match_memories(vector(1024), float, int, uuid);

create or replace function public.spend_credits(
  p_user_id         uuid,
  p_kind            text,
  p_cost            integer,
  p_model_id        text default null,
  p_conversation_id uuid default null,
  p_tool_count      integer default 0
)
returns table (
  user_id      uuid,
  tier         text,
  daily_limit  integer,
  used_today   integer,
  total_used   bigint,
  remaining    integer,
  resets_at    bigint,
  over_limit   boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today         date := (now() at time zone 'utc')::date;
  v_row           public.user_credits%rowtype;
  v_updated       boolean := false;
  v_next_used     integer;
  v_next_total    bigint;
begin
  if coalesce(
       nullif(current_setting('request.jwt.claim.role', true), ''),
       (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'),
       ''
     ) <> 'service_role'
     and session_user not in ('postgres', 'supabase_admin', 'service_role') then
    raise exception 'forbidden: service_role required';
  end if;

  if p_kind not in ('chat', 'agent') then
    raise exception 'Invalid kind: %', p_kind;
  end if;
  if p_cost < 0 then
    raise exception 'Cost must be non-negative';
  end if;

  insert into public.user_credits (user_id)
  values (p_user_id)
  on conflict on constraint user_credits_pkey do nothing;

  select * into v_row
    from public.user_credits
   where public.user_credits.user_id = p_user_id
   for update;

  if v_row.day_started_on <> v_today then
    v_row.used_today := 0;
    v_row.day_started_on := v_today;
  end if;

  v_next_used  := v_row.used_today + p_cost;
  v_next_total := coalesce(v_row.total_used, 0) + p_cost;

  if v_next_used <= v_row.daily_limit then
    update public.user_credits
       set used_today     = v_next_used,
           total_used     = v_next_total,
           day_started_on = v_today,
           updated_at     = now()
     where public.user_credits.user_id = p_user_id;
    v_updated := true;

    insert into public.credit_usage_log
      (user_id, conversation_id, kind, cost, model_id, tool_count)
    values
      (p_user_id, p_conversation_id, p_kind, p_cost, p_model_id, p_tool_count);
  end if;

  return query
    select
      v_row.user_id,
      v_row.tier,
      v_row.daily_limit,
      case when v_updated then v_next_used else v_row.used_today end as used_today,
      case when v_updated then v_next_total else coalesce(v_row.total_used, 0) end
        as total_used,
      greatest(0, v_row.daily_limit -
        case when v_updated then v_next_used else v_row.used_today end
      ) as remaining,
      extract(epoch from
        (date_trunc('day', now() at time zone 'utc')::timestamptz + interval '1 day')
      )::bigint * 1000 as resets_at,
      not v_updated as over_limit;
end;
$$;

create or replace function public.reserve_credits(
  p_user_id uuid,
  p_amount  integer
)
returns table (
  ok         boolean,
  remaining  integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'utc')::date;
  v_row   public.user_credits%rowtype;
begin
  if coalesce(
       nullif(current_setting('request.jwt.claim.role', true), ''),
       (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'),
       ''
     ) <> 'service_role'
     and session_user not in ('postgres', 'supabase_admin', 'service_role') then
    raise exception 'forbidden: service_role required';
  end if;

  if p_amount <= 0 then
    raise exception 'Reservation amount must be positive';
  end if;

  insert into public.user_credits (user_id)
  values (p_user_id)
  on conflict on constraint user_credits_pkey do nothing;

  select * into v_row
    from public.user_credits
   where public.user_credits.user_id = p_user_id
   for update;

  if v_row.day_started_on <> v_today then
    v_row.used_today := 0;
    v_row.day_started_on := v_today;
  end if;

  if v_row.used_today + p_amount <= v_row.daily_limit then
    update public.user_credits
       set used_today     = v_row.used_today + p_amount,
           day_started_on = v_today,
           updated_at     = now()
     where public.user_credits.user_id = p_user_id;

    return query select
      true,
      greatest(0, v_row.daily_limit - (v_row.used_today + p_amount));
  else
    update public.user_credits
       set used_today     = v_row.used_today,
           day_started_on = v_today,
           updated_at     = now()
     where public.user_credits.user_id = p_user_id;

    return query select
      false,
      greatest(0, v_row.daily_limit - v_row.used_today);
  end if;
end;
$$;

create or replace function public.settle_reserved_credits(
  p_user_id         uuid,
  p_reserved        integer,
  p_final_cost      integer,
  p_success         boolean,
  p_kind            text default 'chat',
  p_model_id        text default null,
  p_conversation_id uuid default null,
  p_tool_count      integer default 0
)
returns table (
  used_today integer,
  over_limit boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today    date := (now() at time zone 'utc')::date;
  v_row      public.user_credits%rowtype;
  v_new_used integer;
begin
  if coalesce(
       nullif(current_setting('request.jwt.claim.role', true), ''),
       (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'),
       ''
     ) <> 'service_role'
     and session_user not in ('postgres', 'supabase_admin', 'service_role') then
    raise exception 'forbidden: service_role required';
  end if;

  if p_kind not in ('chat', 'agent') then
    raise exception 'Invalid kind: %', p_kind;
  end if;
  if p_reserved < 0 or p_final_cost < 0 then
    raise exception 'Amounts must be non-negative';
  end if;

  select * into v_row
    from public.user_credits
   where public.user_credits.user_id = p_user_id
   for update;

  if v_row.day_started_on <> v_today then
    v_row.used_today := 0;
    v_row.day_started_on := v_today;
  end if;

  if p_success then
    v_new_used := greatest(0, v_row.used_today + (p_final_cost - p_reserved));

    update public.user_credits
       set used_today     = v_new_used,
           total_used     = coalesce(v_row.total_used, 0) + p_final_cost,
           day_started_on = v_today,
           updated_at     = now()
     where public.user_credits.user_id = p_user_id;

    insert into public.credit_usage_log
      (user_id, conversation_id, kind, cost, model_id, tool_count)
    values
      (p_user_id, p_conversation_id, p_kind, p_final_cost, p_model_id, p_tool_count);

    return query select v_new_used, v_new_used > v_row.daily_limit;
  else
    v_new_used := greatest(0, v_row.used_today - p_reserved);

    update public.user_credits
       set used_today     = v_new_used,
           day_started_on = v_today,
           updated_at     = now()
     where public.user_credits.user_id = p_user_id;

    return query select v_new_used, false;
  end if;
end;
$$;

create or replace function public.match_memories (
  query_embedding vector(384),
  match_threshold float,
  match_count int,
  p_user_id uuid
)
returns table (
  id uuid,
  content text,
  similarity float
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(
       nullif(current_setting('request.jwt.claim.role', true), ''),
       (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'),
       ''
     ) <> 'service_role'
     and session_user not in ('postgres', 'supabase_admin', 'service_role') then
    raise exception 'forbidden: service_role required';
  end if;

  return query
  select
    m.id,
    m.content,
    (1 - (m.embedding <=> query_embedding))::float as similarity
  from public.user_memories m
  where m.user_id = p_user_id
    and (1 - (m.embedding <=> query_embedding)) > match_threshold
  order by m.embedding <=> query_embedding
  limit match_count;
end;
$$;

create or replace function public.match_code_chunks (
  query_embedding vector(384),
  match_threshold float,
  match_count int,
  p_user_id uuid,
  p_repo_full_name text
)
returns table (
  path text,
  start_line int,
  end_line int,
  content text,
  similarity float
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(
       nullif(current_setting('request.jwt.claim.role', true), ''),
       (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'),
       ''
     ) <> 'service_role'
     and session_user not in ('postgres', 'supabase_admin', 'service_role') then
    raise exception 'forbidden: service_role required';
  end if;

  return query
  select
    c.path, c.start_line, c.end_line, c.content,
    (1 - (c.embedding <=> query_embedding))::float as similarity
  from public.code_chunks c
  join public.repo_indexes ri on ri.id = c.index_id
  where ri.user_id = p_user_id
    and ri.repo_full_name = p_repo_full_name
    and (1 - (c.embedding <=> query_embedding)) > match_threshold
  order by c.embedding <=> query_embedding
  limit match_count;
end;
$$;

revoke all on function public.spend_credits(uuid, text, integer, text, uuid, integer) from public, anon, authenticated;
grant execute on function public.spend_credits(uuid, text, integer, text, uuid, integer) to service_role;

revoke all on function public.reserve_credits(uuid, integer) from public, anon, authenticated;
grant execute on function public.reserve_credits(uuid, integer) to service_role;

revoke all on function public.settle_reserved_credits(uuid, integer, integer, boolean, text, text, uuid, integer) from public, anon, authenticated;
grant execute on function public.settle_reserved_credits(uuid, integer, integer, boolean, text, text, uuid, integer) to service_role;

revoke all on function public.match_memories(vector(384), float, int, uuid) from public, anon, authenticated;
grant execute on function public.match_memories(vector(384), float, int, uuid) to service_role;

revoke all on function public.match_code_chunks(vector(384), float, int, uuid, text) from public, anon, authenticated;
grant execute on function public.match_code_chunks(vector(384), float, int, uuid, text) to service_role;

-- ----------------------------------------------------------------------------
-- 4. P1-01 — Drop exposed public.credit_usage_daily view (unused in src/)
-- ----------------------------------------------------------------------------
drop view if exists public.credit_usage_daily;

-- ----------------------------------------------------------------------------
-- 5. P0-05 — Fix public.conversations RLS policy composition
-- ----------------------------------------------------------------------------
alter table public.conversations enable row level security;

-- Clean up any pre-existing conversation pointing to another user's project
-- so the restrictive policy never fails legitimate updates later.
update public.conversations c
   set project_id = null
 where c.project_id is not null
   and not exists (
     select 1 from public.projects p
      where p.id = c.project_id
        and p.user_id = c.user_id
   );

drop policy if exists "conversations_update_own" on public.conversations;
create policy "conversations_update_own"
  on public.conversations for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "conversations_insert_project_own" on public.conversations;
create policy "conversations_insert_project_own"
  on public.conversations
  as restrictive
  for insert
  with check (
    project_id is null or exists (
      select 1 from public.projects p
       where p.id = conversations.project_id
         and p.user_id = auth.uid()
    )
  );

drop policy if exists "conversations_update_project_own" on public.conversations;
create policy "conversations_update_project_own"
  on public.conversations
  as restrictive
  for update
  using (
    project_id is null or exists (
      select 1 from public.projects p
       where p.id = conversations.project_id
         and p.user_id = auth.uid()
    )
  )
  with check (
    project_id is null or exists (
      select 1 from public.projects p
       where p.id = conversations.project_id
         and p.user_id = auth.uid()
    )
  );

commit;
