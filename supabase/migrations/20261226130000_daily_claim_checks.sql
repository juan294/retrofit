-- last_checked_at remains the actual counted completion, including for weekly checks and queue order.
-- Only a run that crosses midnight needs a separate date. Old rows use their existing completion.
alter table public.site_claims add column recheck_started_at timestamptz;

-- A manual pass, restart or other counted result replaces the prior window. A visitor's failed
-- check of a verified site writes only visitor_checked_at and does not fire this trigger.
create function public.reset_claim_recheck() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.recheck_started_at := null;
  new.visitor_checked_at := null;
  return new;
end;
$$;

create trigger reset_claim_recheck before update of last_checked_at on public.site_claims
for each row execute function public.reset_claim_recheck();

-- Preserve the existing signature, grants and partial index order. The caller passes UTC midnight
-- for the ordinary cutoff and elapsed-time cutoffs for the long-lapsed branch.
create or replace function public.claims_due(p_checked_before timestamptz, p_slow_lapsed_before timestamptz, p_slow_checked_before timestamptz, p_limit integer)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(pg_catalog.jsonb_agg(public.claim_json(d.claim) order by d.rank, d.tried nulls first, d.id), '[]'::jsonb)
  from (
    (select c as claim, 0 as rank, greatest(c.last_checked_at, c.last_attempt_at) as tried, c.id
     from public.site_claims c
     where c.status = 'verified' and (c.last_checked_at is null or coalesce(c.recheck_started_at, c.last_checked_at) < p_checked_before)
     order by greatest(c.last_checked_at, c.last_attempt_at) nulls first, c.id
     limit greatest(p_limit, 0))
    union all
    (select c, 1, greatest(c.last_checked_at, c.last_attempt_at), c.id
     from public.site_claims c
     where c.status = 'lapsed' and (c.last_checked_at is null or
       (coalesce(c.recheck_started_at, c.last_checked_at) < p_checked_before and
        (c.lapsed_at >= p_slow_lapsed_before or c.last_checked_at < p_slow_checked_before)))
     order by greatest(c.last_checked_at, c.last_attempt_at) nulls first, c.id
     limit greatest(p_limit, 0))
    order by 2, 3 nulls first, 4
    limit greatest(p_limit, 0)
  ) d;
$$;

-- Check the exact observation again after locking. Verification and publishing acquire the host
-- lock before the row lock. Reuse the same verification and failure writers inside this transaction.
create function public.record_claim_recheck(
  p_claim_id uuid, p_token_hash text, p_started_at timestamptz, p_status text, p_counted_at timestamptz,
  p_now timestamptz, p_result text, p_detail integer, p_lapse_after integer)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_claim public.site_claims;
  v_answer jsonb;
  v_day timestamptz := pg_catalog.date_trunc('day', p_started_at, 'UTC');
begin
  if p_claim_id is null or p_token_hash is null or p_started_at is null or p_status is null or p_now is null or p_lapse_after is null then
    raise exception 'record_claim_recheck: missing check identity' using errcode = '22004';
  end if;
  select * into v_claim from public.site_claims c where c.id = p_claim_id;
  if not found then return pg_catalog.jsonb_build_object('outcome', 'missing'); end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('site_claims_host:' || v_claim.host, 0));
  select * into v_claim from public.site_claims c where c.id = p_claim_id for update;
  if not found then return pg_catalog.jsonb_build_object('outcome', 'missing'); end if;
  if v_claim.status = 'superseded' then
    return pg_catalog.jsonb_build_object('outcome', 'superseded', 'claim', public.claim_json(v_claim));
  end if;
  if v_claim.status not in ('verified', 'lapsed') or v_claim.status <> p_status or v_claim.token_hash <> p_token_hash
     or v_claim.last_checked_at is distinct from p_counted_at or p_now < p_started_at
     or coalesce(v_claim.recheck_started_at, v_claim.last_checked_at) >= v_day
     or (v_claim.status = 'lapsed' and v_claim.lapsed_at < p_started_at - interval '720 hours'
         and v_claim.last_checked_at >= p_started_at - interval '168 hours') then
    return pg_catalog.jsonb_build_object('outcome', 'stale', 'claim', public.claim_json(v_claim));
  end if;

  if p_result is null then
    update public.site_claims set last_attempt_at = greatest(last_attempt_at, p_now) where id = p_claim_id;
    return pg_catalog.jsonb_build_object('outcome', 'updated', 'claim', public.claim_json(v_claim));
  elsif p_result = 'verified' then
    v_answer := public.verify_claim(p_claim_id, p_token_hash, p_now);
  else
    v_answer := public.record_claim_failure(p_claim_id, p_token_hash, p_result, p_detail, p_now, p_lapse_after, false);
  end if;
  if p_now >= v_day + interval '24 hours' then
    update public.site_claims set recheck_started_at = p_started_at where id = p_claim_id;
  end if;
  return v_answer;
end;
$$;

-- Metadata only. A missing or disabled reset trigger must not pass the health check.
create function public.claim_recheck_ready() returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.has_function_privilege(
    'public.record_claim_recheck(uuid,text,timestamptz,text,timestamptz,timestamptz,text,integer,integer)', 'EXECUTE')
    and exists (
      select 1 from pg_catalog.pg_trigger
      where tgrelid = 'public.site_claims'::regclass and tgname = 'reset_claim_recheck' and tgenabled in ('O', 'A')
    );
$$;

revoke all on function public.reset_claim_recheck() from public, anon, authenticated;
revoke all on function public.record_claim_recheck(uuid, text, timestamptz, text, timestamptz, timestamptz, text, integer, integer) from public, anon, authenticated;
revoke all on function public.claim_recheck_ready() from public, anon, authenticated;
grant execute on function public.reset_claim_recheck() to service_role;
grant execute on function public.record_claim_recheck(uuid, text, timestamptz, text, timestamptz, timestamptz, text, integer, integer) to service_role;
grant execute on function public.claim_recheck_ready() to service_role;
