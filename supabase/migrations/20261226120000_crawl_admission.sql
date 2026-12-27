-- Only the crawl dispatcher stamps a claim. A generic queue still consumes
-- an item when it claims it. Drain old crawl dispatchers before activation.
alter table public.queue add column slot_key text, add column slot_token uuid;

-- The provisional counted row takes the marker lock even on first use.
-- It is never visible to another transaction until admission commits.
create function public.store_count_once(
  p_marker text, p_counter text, p_limit integer, p_ttl_seconds double precision,
  p_ends_at_ms bigint, p_wait_ms integer, p_deadline_ms bigint default null
)
returns text language plpgsql security invoker set search_path = ''
set lock_timeout = '1s' set statement_timeout = '1s' as $$
declare
  v_until timestamptz := coalesce(pg_catalog.to_timestamp(p_ends_at_ms / 1000.0),
    pg_catalog.clock_timestamp() + public.store_ttl(p_ttl_seconds));
  -- The caller's budget also covers time spent reaching the database.
  v_deadline timestamptz := least(v_until, pg_catalog.to_timestamp(p_deadline_ms / 1000.0), pg_catalog.statement_timestamp()
    + pg_catalog.make_interval(secs => least(1000, coalesce(p_wait_ms, 0)) / 1000.0));
  v_window timestamptz;
  v_count bigint;
  v_decision text;
begin
  if p_limit is null or pg_catalog.clock_timestamp() >= v_deadline then return 'undecided'; end if;
  perform pg_catalog.set_config('lock_timeout', greatest(1, floor(extract(epoch from v_deadline - pg_catalog.clock_timestamp()) * 1000))::text, true);
  insert into public.kv as prior(key, value, version, expires_at)
    values (p_marker, '{"version":2,"state":"counted"}', 1, v_until)
    on conflict (key) do update set value = excluded.value, version = prior.version + 1, expires_at = excluded.expires_at
      where prior.expires_at <= pg_catalog.clock_timestamp();
  if not found then
    -- ON CONFLICT has locked the live row, including a legacy pending one.
    if exists (select 1 from public.kv where key = p_marker and value ->> 'state' = 'counted'
          and least(expires_at, v_deadline) > pg_catalog.clock_timestamp()) then return 'admitted'; end if;
    return 'undecided';
  end if;

  -- The existing increment uses the transaction start as its clock and
  -- serializes with ordinary per-attempt counts on the same advisory lock.
  if pg_catalog.clock_timestamp() >= v_deadline then raise sqlstate 'P7001'; end if;
  perform pg_catalog.set_config('lock_timeout', greatest(1, floor(extract(epoch from v_deadline - pg_catalog.clock_timestamp()) * 1000))::text, true);
  v_count := public.store_increment_window(p_counter, extract(epoch from v_until - pg_catalog.now())::double precision);
  select expires_at into v_window from public.counters where key = p_counter and expires_at > pg_catalog.now();
  if v_count > p_limit then
    delete from public.kv where key = p_marker;
    v_decision := 'refused';
  else
    -- A shared window can predate this marker. An aligned marker can never
    -- outlive its bucket, even if a legacy TTL rounded the window up.
    if v_window < v_until or (p_ends_at_ms is null and v_window <> v_until) then
      update public.kv set expires_at = v_window where key = p_marker;
    end if;
    v_decision := 'admitted';
  end if;
  if v_window is null or least(v_window, v_deadline) <= pg_catalog.clock_timestamp() then raise sqlstate 'P7001'; end if;
  return v_decision;
exception when lock_not_available or query_canceled or sqlstate 'P7001' then
  -- Roll back both the provisional marker and any late increment.
  return 'undecided';
end;
$$;

create function public.store_admit_crawl(
  p_job jsonb, p_expected jsonb, p_job_ttl_seconds double precision,
  p_alias_ttl_seconds double precision, p_queue_ttl_seconds double precision,
  p_marker text, p_counter text, p_limit integer, p_ends_at_ms bigint, p_wait_ms integer,
  p_deadline_ms bigint default null
)
returns text language plpgsql security invoker set search_path = ''
set lock_timeout = '1s' set statement_timeout = '1s' as $$
declare
  v_id text := p_job ->> 'id';
  v_key text := 'crawl:origin:' || (p_job ->> 'inputOrigin');
  v_alias jsonb := pg_catalog.jsonb_build_object('version', coalesce((p_expected ->> 'version')::integer, 0) + 1, 'jobId', v_id);
  v_previous timestamptz;
  v_end timestamptz := pg_catalog.to_timestamp(p_ends_at_ms / 1000.0);
  v_queued_until timestamptz := coalesce(pg_catalog.to_timestamp((p_job ->> 'queuedAt')::double precision / 1000),
    pg_catalog.clock_timestamp()) + public.store_ttl(p_queue_ttl_seconds);
  v_deadline timestamptz := least(v_end, v_queued_until, pg_catalog.to_timestamp(p_deadline_ms / 1000.0), pg_catalog.statement_timestamp()
    + pg_catalog.make_interval(secs => least(1000, coalesce(p_wait_ms, 0)) / 1000.0));
  v_decision text;
begin
  if nullif(v_id, '') is null or v_key is null or p_job ->> 'status' is distinct from 'queued'
      or p_job -> 'version' is distinct from '1'::jsonb then
    raise exception 'invalid queued job' using errcode = '22023';
  end if;
  if v_end is null or pg_catalog.clock_timestamp() >= v_deadline then return 'undecided'; end if;
  perform pg_catalog.set_config('lock_timeout', greatest(1, floor(extract(epoch from v_deadline - pg_catalog.clock_timestamp()) * 1000))::text, true);
  if p_expected is null then
    -- Reserve absence before counting, even against a legacy putIfAbsent.
    insert into public.kv as prior(key, value, version, expires_at)
      values (v_key, v_alias, 1, pg_catalog.clock_timestamp() + public.store_ttl(p_alias_ttl_seconds))
      on conflict (key) do update set value = excluded.value, version = prior.version + 1, expires_at = excluded.expires_at
        where prior.expires_at <= pg_catalog.clock_timestamp();
    if not found then return 'conflict'; end if;
  else
    select expires_at into v_previous from public.kv where key = v_key and value = p_expected for update;
    if not found or v_previous <= pg_catalog.clock_timestamp() then return 'conflict'; end if;
  end if;

  if pg_catalog.clock_timestamp() >= v_deadline then raise sqlstate 'P7001'; end if;
  v_decision := public.store_count_once(p_marker, p_counter, p_limit, null, p_ends_at_ms, p_wait_ms, p_deadline_ms);
  if v_decision <> 'admitted' then
    if p_expected is null then delete from public.kv where key = v_key; end if;
  else
    if pg_catalog.clock_timestamp() >= v_deadline then raise sqlstate 'P7001'; end if;
    perform pg_catalog.set_config('lock_timeout', greatest(1, floor(extract(epoch from v_deadline - pg_catalog.clock_timestamp()) * 1000))::text, true);
    insert into public.kv(key, value, version, expires_at)
      values ('crawl-job:' || v_id, p_job, 1, pg_catalog.clock_timestamp() + public.store_ttl(p_job_ttl_seconds));
    insert into public.queue(queue, item_id, expires_at) values ('crawl-queue', v_id, v_queued_until);
    if p_expected is not null then
      update public.kv set value = v_alias, version = version + 1,
        expires_at = pg_catalog.clock_timestamp() + public.store_ttl(p_alias_ttl_seconds) where key = v_key;
    end if;
  end if;
  if least(v_previous, v_deadline) <= pg_catalog.clock_timestamp() then raise sqlstate 'P7001'; end if;
  return v_decision;
exception when lock_not_available or query_canceled or sqlstate 'P7001' then
  return 'undecided';
end;
$$;

-- Take one row at a time. A cursor can prefetch and lock the next workers'
-- rows. Do not follow new arrivals indefinitely when existing work is busy.
create function public.store_claim_crawl(p_lease_keys text[], p_ttl_seconds double precision)
returns jsonb language plpgsql security invoker set search_path = '' set lock_timeout = '50ms' as $$
declare
  v_ttl interval := public.store_ttl(p_ttl_seconds);
  v_after bigint := 0;
  v_last bigint;
  v_item public.queue;
  v_job public.kv;
  v_expiry timestamptz;
  v_slot_expiry timestamptz;
  v_slot text;
  v_token uuid;
begin
  if coalesce(pg_catalog.cardinality(p_lease_keys), 0) = 0 then return null; end if;
  select max(seq) into v_last from public.queue where queue = 'crawl-queue';
  while v_after < v_last loop
    select q.* into v_item from public.queue q
      where q.queue = 'crawl-queue' and q.seq > v_after and q.seq <= v_last
        and (q.expires_at <= pg_catalog.clock_timestamp() or not exists (
          select 1 from public.leases l where l.key = q.slot_key and l.token = q.slot_token
            and l.expires_at > pg_catalog.clock_timestamp()))
      order by q.seq limit 1 for update skip locked;
    exit when not found;
    v_after := v_item.seq;
    if v_item.expires_at <= pg_catalog.clock_timestamp() then
      delete from public.queue where queue = 'crawl-queue' and item_id = v_item.item_id;
      continue;
    end if;
    begin
      -- A renewal can still be in flight after the visible expiry. Skip a
      -- locked old owner even when this claimant can take a different slot.
      if v_item.slot_key is not null then
        select expires_at into v_expiry from public.leases
          where key = v_item.slot_key and token = v_item.slot_token for update nowait;
        if found and v_expiry > pg_catalog.clock_timestamp() then continue; end if;
      end if;

      -- Reserve a slot before touching the job, as in store_start_crawl.
      -- A skipped item rolls back this block, restoring even an expired
      -- slot's old token. The queue lock belongs to the enclosing loop.
      v_token := null;
      for v_slot in
        select u.k from pg_catalog.unnest(p_lease_keys) with ordinality as u(k, n)
          where u.k is not null and not exists (
            select 1 from public.leases where key = u.k and expires_at > pg_catalog.clock_timestamp())
          order by u.n
      loop
        begin
          -- Two reclaims can hold opposite expired slots. Skip a locked
          -- candidate without waiting for the other claim's prior slot.
          perform 1 from public.leases where key = v_slot for update nowait;
          insert into public.leases as prior(key, token, expires_at)
            values (v_slot, pg_catalog.gen_random_uuid(), pg_catalog.clock_timestamp() + v_ttl)
            on conflict (key) do update set token = excluded.token, expires_at = pg_catalog.clock_timestamp() + v_ttl
              where prior.expires_at <= pg_catalog.clock_timestamp()
            returning token, expires_at into v_token, v_slot_expiry;
          exit when found;
        exception when lock_not_available then
          continue;
        end;
      end loop;
      if v_token is null then return null; end if;

      select * into v_job from public.kv where key = 'crawl-job:' || v_item.item_id for update nowait;
      if not found or v_job.value ->> 'status' is distinct from 'queued'
          or v_job.value ->> 'id' is distinct from v_item.item_id then raise sqlstate 'P7002'; end if;
      select expires_at into v_expiry from public.leases where key = 'crawl-lease:' || v_item.item_id for update nowait;
      if least(v_item.expires_at, v_job.expires_at) <= pg_catalog.clock_timestamp() then raise sqlstate 'P7002'; end if;
      if v_expiry > pg_catalog.clock_timestamp() or v_slot_expiry <= pg_catalog.clock_timestamp() then raise sqlstate 'P7003'; end if;
      update public.queue set slot_key = v_slot, slot_token = v_token
        where queue = 'crawl-queue' and item_id = v_item.item_id;
      return pg_catalog.jsonb_build_object('itemId', v_item.item_id, 'leaseKey', v_slot, 'token', v_token);
    exception when lock_not_available or sqlstate 'P7003' then
      continue;
    when sqlstate 'P7002' then
      delete from public.queue where queue = 'crawl-queue' and item_id = v_item.item_id;
    end;
  end loop;
  return null;
end;
$$;

-- Fence the start in queue, slot, job, job-lease order. Phase 4 terminal
-- writes also lock the job before the job lease. Readback never starts work.
create function public.store_start_crawl(
  p_id text, p_version integer, p_slot text, p_token text, p_ttl_seconds double precision,
  p_job_ttl_seconds double precision, p_max_age_seconds double precision, p_latest_start_ms bigint, p_verify_only boolean
)
returns jsonb language plpgsql security invoker set search_path = '' set lock_timeout = '1s' as $$
declare
  v_deadline timestamptz := pg_catalog.to_timestamp(p_latest_start_ms / 1000.0);
  v_key text := 'crawl-job:' || p_id;
  v_lease_key text := 'crawl-lease:' || p_id;
  v_slot public.leases;
  v_job public.kv;
  v_lease public.leases;
  v_until timestamptz;
  v_now timestamptz;
  v_ttl interval := public.store_ttl(p_ttl_seconds);
  v_next jsonb;
begin
  if v_deadline is null or p_verify_only is null or p_version is null or p_slot = v_lease_key
      or pg_catalog.clock_timestamp() > v_deadline then return null; end if;
  if not p_verify_only then
    select expires_at into v_until from public.queue where queue = 'crawl-queue' and item_id = p_id
      and slot_key = p_slot and slot_token::text = p_token for update;
    if not found then return null; end if;
  end if;
  select * into v_slot from public.leases where key = p_slot and token::text = p_token for update;
  if not found or v_slot.expires_at <= pg_catalog.clock_timestamp() then return null; end if;
  select * into v_job from public.kv where key = v_key for update;
  select * into v_lease from public.leases where key = v_lease_key for update;
  v_now := pg_catalog.clock_timestamp();
  if v_now > v_deadline or v_slot.expires_at <= v_now then return null; end if;

  if p_verify_only then
    if v_lease.token = v_slot.token and least(v_lease.expires_at, v_job.expires_at) > v_now
        and v_job.value ->> 'id' = p_id and v_job.value ->> 'status' = 'crawling'
        and v_job.value -> 'version' = pg_catalog.to_jsonb(p_version + 1) then
      return v_job.value;
    end if;
    return null;
  end if;

  v_until := least(v_until, pg_catalog.to_timestamp(coalesce(v_job.value ->> 'queuedAt',
    v_job.value ->> 'createdAt')::double precision / 1000) + public.store_ttl(p_max_age_seconds));
  if v_until <= v_now or v_job.expires_at <= v_now or v_job.value ->> 'id' is distinct from p_id
      or v_job.value ->> 'status' is distinct from 'queued' or v_job.value ->> 'createdAt' is null then
    delete from public.queue where queue = 'crawl-queue' and item_id = p_id;
    return null;
  end if;
  if v_job.value -> 'version' is distinct from pg_catalog.to_jsonb(p_version) or v_lease.expires_at > v_now then return null; end if;

  insert into public.leases as prior(key, token, expires_at)
    values (v_lease_key, v_slot.token, v_now + v_ttl)
    on conflict (key) do update set token = excluded.token, expires_at = excluded.expires_at
      where prior.expires_at <= v_now;
  if not found then return null; end if;
  -- The claim reply may have consumed most of the slot TTL. Guarantee a
  -- complete first heartbeat interval without shortening a prior renewal.
  update public.leases set expires_at = v_now + v_ttl
    where key = p_slot and token = v_slot.token and expires_at < v_now + v_ttl;
  v_next := v_job.value || pg_catalog.jsonb_build_object(
    'status', 'crawling', 'step', 'home', 'version', p_version + 1,
    'updatedAt', floor(extract(epoch from v_now) * 1000)::bigint,
    'leaseExpiresAt', floor(extract(epoch from v_now + v_ttl) * 1000)::bigint);
  update public.kv set value = v_next, version = version + 1, expires_at = v_now + public.store_ttl(p_job_ttl_seconds)
    where key = v_key;
  delete from public.queue where queue = 'crawl-queue' and item_id = p_id;
  -- Check the original slot deadline so a wait cannot revive a dead owner.
  if least(v_deadline, v_until, v_slot.expires_at, v_job.expires_at, v_now + v_ttl) <= pg_catalog.clock_timestamp() then
    raise sqlstate 'P7001';
  end if;
  return v_next;
exception when lock_not_available or sqlstate 'P7001' then
  return null;
end;
$$;

-- No synthetic queue traffic on the health path.
create function public.store_crawl_ready()
returns boolean language sql stable security invoker set search_path = '' as $$
  select (select count(*) = 4 from pg_catalog.pg_proc p
    where p.oid in (
      pg_catalog.to_regprocedure('public.store_count_once(text,text,integer,double precision,bigint,integer,bigint)'),
      pg_catalog.to_regprocedure('public.store_admit_crawl(jsonb,jsonb,double precision,double precision,double precision,text,text,integer,bigint,integer,bigint)'),
      pg_catalog.to_regprocedure('public.store_claim_crawl(text[],double precision)'),
      pg_catalog.to_regprocedure('public.store_start_crawl(text,integer,text,text,double precision,double precision,double precision,bigint,boolean)'))
      and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE'))
    and (select count(*) = 2 from pg_catalog.pg_attribute a
      where a.attrelid = 'public.queue'::regclass and not a.attisdropped and not a.attnotnull
        and ((a.attname = 'slot_key' and a.atttypid = 'text'::regtype)
          or (a.attname = 'slot_token' and a.atttypid = 'uuid'::regtype)));
$$;

revoke all on function
  public.store_count_once(text,text,integer,double precision,bigint,integer,bigint),
  public.store_admit_crawl(jsonb,jsonb,double precision,double precision,double precision,text,text,integer,bigint,integer,bigint),
  public.store_claim_crawl(text[],double precision),
  public.store_start_crawl(text,integer,text,text,double precision,double precision,double precision,bigint,boolean),
  public.store_crawl_ready()
from public, anon, authenticated;
grant execute on function
  public.store_count_once(text,text,integer,double precision,bigint,integer,bigint),
  public.store_admit_crawl(jsonb,jsonb,double precision,double precision,double precision,text,text,integer,bigint,integer,bigint),
  public.store_claim_crawl(text[],double precision),
  public.store_start_crawl(text,integer,text,text,double precision,double precision,double precision,bigint,boolean),
  public.store_crawl_ready()
to service_role;
