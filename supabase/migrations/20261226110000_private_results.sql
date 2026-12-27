-- A crawl-job row fences both public completion and its crawl-private row.
-- Only registration or a join can extend demand. Neither operation follows
-- private pointers to find a destination for new work.
create function public.store_lock_crawl(p_start text, p_source text)
returns table (target jsonb, live_until timestamptz)
language plpgsql security invoker set search_path = '' as $$
declare
  v_source text := 'crawl-job:' || p_source;
  v_keys text[];
  v_key text;
  v_next text;
  v_count integer;
  v_pos integer;
  r record;
begin
  for attempt in 1..2 loop
    begin
      -- Discover the path before locking so opposite joins use the same order.
      v_keys := '{}';
      v_key := 'crawl-job:' || p_start;
      loop
        if v_key is null or v_key = v_source or v_key = any(v_keys) or pg_catalog.cardinality(v_keys) > 3 then
          raise exception 'invalid crawl join' using errcode = '22023';
        end if;
        v_keys := pg_catalog.array_append(v_keys, v_key);
        select value ->> 'joinedTo' into v_next from public.kv where key = v_key and value ->> 'status' = 'joined';
        exit when not found;
        v_key := 'crawl-job:' || nullif(v_next, '');
      end loop;

      live_until := 'infinity';
      v_count := 0;
      for r in select key, value, expires_at from public.kv
          where key = any(pg_catalog.array_append(v_keys, v_source)) order by key for update loop
        if r.key = v_source then continue; end if;
        if r.key is distinct from 'crawl-job:' || (r.value ->> 'id') then return; end if;
        live_until := least(live_until, r.expires_at);
        v_count := v_count + 1;
        v_pos := pg_catalog.array_position(v_keys, r.key);
        if r.value ->> 'status' = 'joined' then
          if v_pos = pg_catalog.cardinality(v_keys)
              or v_keys[v_pos + 1] is distinct from 'crawl-job:' || (r.value ->> 'joinedTo') then
            raise sqlstate 'P4001' using message = 'crawl path changed';
          end if;
        elsif v_pos <> pg_catalog.cardinality(v_keys) then
          raise sqlstate 'P4001' using message = 'crawl path changed';
        elsif r.value ->> 'status' in ('queued', 'crawling', 'ready', 'failed') then
          target := r.value;
        else
          return;
        end if;
      end loop;
      if v_count = pg_catalog.cardinality(v_keys) and live_until > pg_catalog.clock_timestamp() then return next; end if;
      return;
    exception when sqlstate 'P4001' then
      -- Rolling back this block releases all locks before the one retry.
      if attempt = 2 then raise; end if;
    end;
  end loop;
end;
$$;

create function public.store_register_analysis(p_analysis jsonb, p_ttl_seconds double precision, p_adopt boolean)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_key text := 'analysis:' || (p_analysis ->> 'id');
  v_record jsonb := p_analysis;
  v_job jsonb;
  v_until timestamptz;
  v_expiry timestamptz;
begin
  if pg_catalog.jsonb_typeof(p_analysis -> 'expiresAt') is distinct from 'number' then return null; end if;
  v_expiry := pg_catalog.to_timestamp((p_analysis ->> 'expiresAt')::double precision / 1000);
  if v_expiry <= pg_catalog.clock_timestamp() then return null; end if;
  if p_adopt then
    select value into v_record from public.kv where key = v_key and expires_at > pg_catalog.clock_timestamp() for update;
    if not found or v_record ->> 'ownerHash' is distinct from p_analysis ->> 'ownerHash' then return null; end if;
    if v_record -> 'version' is distinct from p_analysis -> 'version' or v_record ? 'privateHops' then return v_record; end if;
    if v_record -> 'expiresAt' is distinct from p_analysis -> 'expiresAt' then return null; end if;
    v_record := v_record || pg_catalog.jsonb_build_object('version', (v_record ->> 'version')::bigint + 1);
  end if;

  select target, live_until into v_job, v_until from public.store_lock_crawl(v_record ->> 'jobId', null);
  if not found or v_expiry <= pg_catalog.clock_timestamp() then return null; end if;
  v_record := v_record || pg_catalog.jsonb_build_object('jobId', v_job -> 'id', 'privateHops', 0);
  if v_job ->> 'status' = 'ready' then
    v_record := v_record || pg_catalog.jsonb_build_object('snapshot', v_job -> 'snapshot', 'readyAt', v_job -> 'updatedAt');
    if v_job ? 'score' then v_record := v_record || pg_catalog.jsonb_build_object('score', v_job -> 'score'); end if;
  elsif v_job ->> 'status' = 'failed' then
    v_record := v_record || pg_catalog.jsonb_build_object('jobFailure', v_job -> 'failure');
  end if;

  if p_adopt then
    -- Preserve the original deadline for the expired notice.
    update public.kv set value = v_record, version = version + 1 where key = v_key;
  else
    insert into public.kv(key, value, version, expires_at)
      values (v_key, v_record, 1, pg_catalog.clock_timestamp() + public.store_ttl(p_ttl_seconds))
      on conflict (key) do nothing;
    if not found then return null; end if;
  end if;

  if v_job ->> 'status' in ('queued', 'crawling') then
    insert into public.kv as prior(key, value, version, expires_at)
      values ('crawl-private:' || (v_job ->> 'id'), '{"depth":0}', 1, v_expiry)
      on conflict (key) do update set
        value = case when prior.expires_at > pg_catalog.clock_timestamp() then prior.value else excluded.value end,
        version = prior.version + 1, expires_at = excluded.expires_at
      where prior.expires_at < excluded.expires_at;
  end if;
  -- The account guard or a concurrent cleanup may have delayed the insert.
  if least(v_expiry, v_until) <= pg_catalog.clock_timestamp() then
    raise exception 'registration expired' using errcode = '40001';
  end if;
  return v_record;
end;
$$;

create function public.store_finish_crawl(p_next jsonb, p_token text, p_ttl_seconds double precision)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  v_id text := p_next ->> 'id';
  v_key text := 'crawl-job:' || v_id;
  v_private text := 'crawl-private:' || v_id;
  v_join boolean := p_next ->> 'status' = 'joined';
  v_next jsonb := p_next;
  v_target jsonb;
  v_destination text;
  v_until timestamptz;
  v_job_until timestamptz;
  v_lease_until timestamptz;
  v_now timestamptz;
  v_expiry timestamptz;
  v_depth integer;
  v_demand jsonb;
  r record;
begin
  if v_join then
    select target, live_until into v_target, v_until from public.store_lock_crawl(p_next ->> 'joinedTo', v_id);
    v_destination := 'crawl-private:' || (v_target ->> 'id');
  elsif (p_next ->> 'status' in ('ready', 'failed')) is not true then
    raise exception 'nonterminal crawl' using errcode = '22023';
  end if;

  select expires_at into v_job_until from public.kv
    where key = v_key and value ->> 'status' = 'crawling' and value ->> 'id' = v_id
      and p_next -> 'version' = pg_catalog.to_jsonb((value ->> 'version')::bigint + 1) for update;
  if not found then return false; end if;

  -- Both public job locks also cover private keys that have no row yet.
  for r in select key, value, expires_at from public.kv
      where key in (v_private, v_destination) order by key for update loop
    if r.key = v_private then
      v_expiry := r.expires_at;
      v_depth := (r.value ->> 'depth')::integer;
    end if;
  end loop;
  select expires_at into v_lease_until from public.leases
    where key = 'crawl-lease:' || v_id and token::text = p_token for update;
  v_now := pg_catalog.clock_timestamp();
  if not found or least(v_lease_until, v_job_until) <= v_now then return false; end if;

  if v_join then
    if v_target is null or v_until <= v_now or (v_expiry > v_now and v_depth >= 3) then
      raise exception 'invalid crawl join' using errcode = '22023';
    end if;
    v_next := v_next || pg_catalog.jsonb_build_object('joinedTo', v_target -> 'id');
    if v_expiry > v_now then
      v_demand := pg_catalog.jsonb_build_object('depth', v_depth + 1);
      if v_target ->> 'status' in ('ready', 'failed') then
        v_demand := v_demand || pg_catalog.jsonb_build_object('job', v_target);
      end if;
      insert into public.kv as prior(key, value, version, expires_at)
        values (v_destination, v_demand, 1, v_expiry)
        on conflict (key) do update set
          value = excluded.value || pg_catalog.jsonb_build_object('depth',
            greatest(v_depth + 1, case when prior.expires_at > v_now then (prior.value ->> 'depth')::integer else 0 end)),
          version = prior.version + 1, expires_at = greatest(prior.expires_at, excluded.expires_at);
    end if;
  end if;
  update public.kv set value = v_next, version = version + 1, expires_at = v_now + public.store_ttl(p_ttl_seconds)
    where key = v_key;
  if v_expiry > v_now then
    update public.kv set value = value || pg_catalog.jsonb_build_object('job', v_next), version = version + 1
      where key = v_private;
  end if;
  return true;
end;
$$;

-- One read-only statement. The second point lookup runs only on a public miss.
create function public.store_get_private_job(p_id text)
returns jsonb language sql stable strict security invoker set search_path = '' as $$
  select coalesce(
    (select value from public.kv where key = 'crawl-job:' || p_id and expires_at > pg_catalog.statement_timestamp()),
    (select value -> 'job' from public.kv where key = 'crawl-private:' || p_id and expires_at > pg_catalog.statement_timestamp())
  )
$$;

revoke all on function public.store_lock_crawl(text, text), public.store_register_analysis(jsonb, double precision, boolean),
  public.store_finish_crawl(jsonb, text, double precision), public.store_get_private_job(text) from public, anon, authenticated;
grant execute on function public.store_lock_crawl(text, text), public.store_register_analysis(jsonb, double precision, boolean),
  public.store_finish_crawl(jsonb, text, double precision), public.store_get_private_job(text) to service_role;
