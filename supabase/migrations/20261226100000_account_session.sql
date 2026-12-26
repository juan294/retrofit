-- Issuance must also find legacy grants omitted from the bounded list.
-- Only grant rows carry the index. Wide analysis snapshots never enter it.
create index account_session_owner on public.kv ((value ->> 'accountId'))
  where key like 'account-session:%' or key like 'account-recovery:%';

-- All account writers that can create data take the profile lock before their own locks.
-- A pending profile keeps ordinary sign-in and writes closed until Auth deletion cascades it.
create function public.active_profile(p_account_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.account_profiles where account_id = p_account_id and deleted_at is null for share;
  if not found then
    raise exception 'account is unavailable' using errcode = '23503';
  end if;
end;
$$;

-- An attachment changes the analysis owner once. Subsequent result copies need no
-- account access. For the list, only INSERT can recreate it after a deletion.
create function public.guard_account_analysis()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.key like 'account-analyses:%' then
    perform public.active_profile(pg_catalog.split_part(new.key, ':', 2)::uuid);
  elsif new.value ->> 'accountId' is not null
      and (tg_op = 'INSERT' or new.value ->> 'accountId' is distinct from old.value ->> 'accountId') then
    perform public.active_profile((new.value ->> 'accountId')::uuid);
  end if;
  return new;
end;
$$;

create trigger account_analysis_insert before insert on public.kv for each row
  when (new.key like 'account-analyses:%' or new.key like 'analysis:%')
  execute function public.guard_account_analysis();
create trigger account_analysis_attach before update of value on public.kv for each row
  when (new.key like 'analysis:%')
  execute function public.guard_account_analysis();

-- The application alone creates tokens and sends SHA-256 hashes. The ordinary
-- read, including a daily renewal, takes one round trip. Serialize by account,
-- even when the profile does not exist. Re-read the cookie after waiting.
create function public.account_session(p_action text, p_hash text, p_args jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
  v_prior uuid;
  v_previous text;
  v_key text := 'account-session:' || p_hash;
  v_retry text := 'account-recovery:' || p_hash;
  v_list text;
  v_index jsonb;
  v_ids jsonb;
  v_lock uuid;
  v_profile public.account_profiles;
  v_session public.kv;
  v_now bigint;
  v_result jsonb;
  v_recovery boolean := false;
  v_cancelled boolean := false;
  v_customer text;
begin
  if p_action = 'ready' then return 'true'; end if;
  if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid session hash' using errcode = '22023';
  end if;
  if p_action in ('read', 'end') then
    select value ->> 'accountId' into v_previous from public.kv
      where key in (v_key, v_retry) and expires_at > pg_catalog.clock_timestamp() limit 1;
    if v_previous is null or v_previous !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then return null; end if;
    v_id := v_previous::uuid;
  else
    v_id := (p_args ->> 'accountId')::uuid;
    if v_id is null then raise exception 'account id required' using errcode = '22004'; end if;
  end if;
  if p_action = 'issue' then
    v_prior := (p_args ->> 'replaceAccountId')::uuid;
    v_previous := p_args ->> 'replaceHash';
  end if;
  for v_lock in select distinct id from pg_catalog.unnest(array[v_id, v_prior]) id where id is not null order by id loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('account-session:' || v_lock::text, 0));
  end loop;
  v_list := 'account-sessions:' || v_id;
  if p_action in ('issue', 'delete') then
    select * into v_profile from public.account_profiles where account_id = v_id for update;
  else
    select * into v_profile from public.account_profiles where account_id = v_id;
  end if;

  if p_action = 'issue' then
    v_now := (p_args ->> 'createdAt')::bigint;
    if v_now is null or coalesce(p_args ->> 'email', '') = ''
        or exists (select 1 from public.kv where key = 'account-deleting:' || v_id and expires_at > pg_catalog.clock_timestamp()
          and value -> 'ids' <> '[]'::jsonb) then return '"refused"'; end if;
    if v_profile.account_id is null then
      -- A surviving legacy cookie without its profile is never a new signup.
      select exists (select 1 from public.kv where key like 'account-session:%' and value ->> 'accountId' = v_id::text)
        into v_recovery;
      if v_recovery and (coalesce((p_args ->> 'verifiedAt')::bigint, 0) <= 0
          or exists (select 1 from public.billing_customers where account_id = v_id)) then return '"refused"'; end if;
      begin
        insert into public.account_profiles (account_id, deleted_at)
        values (v_id, case when v_recovery then pg_catalog.clock_timestamp() end);
      exception when foreign_key_violation then
        return '"refused"';
      end;
    elsif v_profile.deleted_at is not null then
      if coalesce((p_args ->> 'verifiedAt')::bigint, 0) < floor(extract(epoch from v_profile.deleted_at) * 1000)
        then return '"refused"'; end if;
      v_recovery := true;
    end if;
    if v_recovery then
      select coalesce(pg_catalog.bool_or((value ->> 'cancelled')::boolean), false) into v_cancelled
        from public.kv where key like 'account-recovery:%' and expires_at > pg_catalog.clock_timestamp() and value ->> 'accountId' = v_id::text;
    else
      perform public.store_set(v_key, pg_catalog.jsonb_build_object('version', 1, 'accountId', v_id,
        'email', p_args ->> 'email', 'createdAt', v_now, 'refreshedAt', v_now), 2592000);
      v_result := '"active"';
    end if;
    if v_prior is not null and v_previous is not null then
      delete from public.kv where key in ('account-session:' || v_previous, 'account-recovery:' || v_previous)
        and value ->> 'accountId' = v_prior::text;
      if found then
        update public.kv set value = pg_catalog.jsonb_build_object('ids', (value -> 'ids') - v_previous, 'version', version + 1),
          version = version + 1 where key = 'account-sessions:' || v_prior;
      end if;
    end if;
  elsif p_action = 'end' then
    delete from public.kv where key in (v_key, v_retry) and value ->> 'accountId' = v_id::text;
    update public.kv set value = pg_catalog.jsonb_build_object('ids', (value -> 'ids') - p_hash, 'version', version + 1),
      version = version + 1 where key = v_list and value -> 'ids' ? p_hash;
    return 'true';
  elsif p_action = 'finish' then
    -- Only after the caller confirmed Auth absence. An absent profile also
    -- covers an already-committed finish whose response was lost.
    if v_profile.account_id is not null or exists (select 1 from public.kv
        where key like 'account-recovery:%' and value ->> 'accountId' = v_id::text and key <> v_retry
          and expires_at > pg_catalog.clock_timestamp()) then return 'false'; end if;
  elsif p_action in ('read', 'delete') then
    select * into v_session from public.kv where key = v_key and expires_at > pg_catalog.clock_timestamp()
      and value ->> 'accountId' = v_id::text and pg_catalog.jsonb_typeof(value -> 'email') = 'string'
      and pg_catalog.jsonb_typeof(value -> 'version') = 'number' and pg_catalog.jsonb_typeof(value -> 'createdAt') = 'number'
      and pg_catalog.jsonb_typeof(value -> 'refreshedAt') = 'number';
    if p_action = 'read' then
      if v_profile.account_id is null or v_profile.deleted_at is not null then
        return (select pg_catalog.jsonb_build_object('accountId', v_id, 'cancelled', value -> 'cancelled')
          from public.kv where key = v_retry and value ->> 'accountId' = v_id::text
          and pg_catalog.jsonb_typeof(value -> 'cancelled') = 'boolean' and expires_at > pg_catalog.clock_timestamp());
      end if;
      if v_session.key is null then return null; end if;
      v_result := pg_catalog.jsonb_build_object('accountId', v_id, 'email', v_session.value ->> 'email');
      v_now := (p_args ->> 'now')::bigint;
      if coalesce((p_args ->> 'renew')::boolean, true) and v_now - (v_session.value ->> 'refreshedAt')::bigint >= 86400000 then
        update public.kv set value = value || pg_catalog.jsonb_build_object(
          'refreshedAt', v_now, 'version', (value ->> 'version')::bigint + 1),
          version = version + 1, expires_at = pg_catalog.clock_timestamp() + interval '30 days'
        where key = v_key and version = v_session.version and expires_at > pg_catalog.clock_timestamp();
        if not found then return null; end if;
      else
        return v_result;
      end if;
    else
      -- The profile lock also orders this check against a first customer binding.
      if v_profile.account_id is null or v_profile.deleted_at is not null or v_session.key is null then return 'false'; end if;
      select stripe_customer_id into v_customer from public.billing_customers where account_id = v_id for update;
      if v_customer is distinct from (p_args ->> 'customerId') then return 'false'; end if;
      perform 1 from public.leases where key = 'billing-checkout:' || v_id and token::text = p_args ->> 'lease'
        and expires_at > pg_catalog.clock_timestamp() for update;
      if not found or v_session.expires_at <= pg_catalog.clock_timestamp() then return 'false'; end if;
      v_cancelled := (p_args ->> 'cancelled')::boolean;
      -- Reuse the existing deletion order and deleted-customer marker. No other
      -- transaction can see the gap before the profile is put back as pending.
      perform public.delete_account_data(v_id);
      insert into public.account_profiles (account_id, created_at, deleted_at)
        values (v_id, v_profile.created_at, pg_catalog.clock_timestamp());
    end if;
  else
    raise exception 'unknown session operation' using errcode = '22023';
  end if;

  if v_result is not null then
    -- Only a successful issue or daily renewal changes the bounded index.
    -- Drop expired entries before eviction and keep creation order on renewal.
    v_index := public.store_get(v_list);
    select coalesce(pg_catalog.jsonb_agg(pg_catalog.split_part(k.key, ':', 2)
        order by (p_action = 'issue' and k.key = v_key), (k.value ->> 'createdAt')::numeric,
          pg_catalog.array_position(array(select pg_catalog.jsonb_array_elements_text(v_index -> 'ids')), pg_catalog.split_part(k.key, ':', 2)), k.key), '[]'::jsonb)
      into v_ids from public.kv k
      where k.key like 'account-session:%' and k.expires_at > pg_catalog.clock_timestamp()
        and k.value ->> 'accountId' = v_id::text and pg_catalog.jsonb_typeof(k.value -> 'email') = 'string'
        and pg_catalog.jsonb_typeof(k.value -> 'version') = 'number' and pg_catalog.jsonb_typeof(k.value -> 'createdAt') = 'number'
        and pg_catalog.jsonb_typeof(k.value -> 'refreshedAt') = 'number';
    while pg_catalog.jsonb_array_length(v_ids) > 10 loop
      delete from public.kv where key = 'account-session:' || (v_ids ->> 0) and value ->> 'accountId' = v_id::text;
      v_ids := v_ids - 0;
    end loop;
    perform public.store_set(v_list, pg_catalog.jsonb_build_object(
      'version', coalesce((v_index ->> 'version')::bigint, 0) + 1, 'ids', v_ids), 2592000);
    if not (v_ids ? p_hash) then return null; end if;
    return v_result;
  end if;

  -- Never rely on the legacy index for revocation. Select session keys first
  -- so unrelated wide analyses need no JSON access.
  delete from public.kv where key in (v_list, 'account-analyses:' || v_id);
  delete from public.kv where (key like 'account-session:%' or key like 'account-recovery:%') and value ->> 'accountId' = v_id::text;
  if p_action = 'finish' then return 'true'; end if;
  insert into public.kv (key, value, version, expires_at)
    values (v_retry, pg_catalog.jsonb_build_object('accountId', v_id, 'cancelled', v_cancelled), 1,
      case when v_recovery then pg_catalog.clock_timestamp() + interval '10 minutes' else v_session.expires_at end);
  return case when v_recovery then '"recovery"'::jsonb else 'true'::jsonb end;
end;
$$;

revoke all on function public.account_session(text, text, jsonb), public.active_profile(uuid), public.guard_account_analysis() from public, anon, authenticated;
grant execute on function public.account_session(text, text, jsonb), public.active_profile(uuid), public.guard_account_analysis() to service_role;

-- Same public writes and results, with one profile check before their other locks.

create or replace function public.save_report(p_account_id uuid, p_host text, p_report jsonb, p_fetched_at timestamptz, p_max integer)
returns table (id uuid, host text, fetched_at timestamptz, created_at timestamptz, score jsonb, outcome text)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_count integer;
begin
  if p_account_id is null or p_host is null or p_report is null or p_fetched_at is null or p_max is null then
    raise exception 'save_report: every argument is required' using errcode = '22004';
  end if;
  perform public.active_profile(p_account_id);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('save_report:' || p_account_id::text, 0));

  return query
    select r.id, r.host, r.fetched_at, r.created_at, r.report -> 'score', 'existing'::text
    from public.saved_reports r
    where r.account_id = p_account_id and r.host = p_host and r.fetched_at = p_fetched_at;
  if found then
    return;
  end if;

  select count(*) into v_count from public.saved_reports r where r.account_id = p_account_id;
  if v_count >= p_max then
    return query select null::uuid, null::text, null::timestamptz, null::timestamptz, null::jsonb, 'full'::text;
    return;
  end if;

  return query
    insert into public.saved_reports as r (account_id, host, report, fetched_at)
    values (p_account_id, p_host, p_report, p_fetched_at)
    returning r.id, r.host, r.fetched_at, r.created_at, r.report -> 'score', 'created'::text;
end;
$$;

create or replace function public.create_claim(p_account_id uuid, p_host text, p_method text, p_token_hash text, p_max_pending integer)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_claim public.site_claims;
  v_pending integer;
begin
  if p_account_id is null or p_host is null or p_method is null or p_token_hash is null or p_max_pending is null then
    raise exception 'create_claim: every argument is required' using errcode = '22004';
  end if;
  perform public.active_profile(p_account_id);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('site_claims_account:' || p_account_id::text, 0));

  select * into v_claim from public.site_claims c where c.account_id = p_account_id and c.host = p_host;
  if found then
    return pg_catalog.jsonb_build_object('outcome', 'exists', 'claim', public.claim_json(v_claim));
  end if;
  select count(*) into v_pending from public.site_claims c where c.account_id = p_account_id and c.status = 'pending';
  if v_pending >= p_max_pending then
    return pg_catalog.jsonb_build_object('outcome', 'full');
  end if;
  insert into public.site_claims (account_id, host, method, token_hash)
  values (p_account_id, p_host, p_method, p_token_hash)
  returning * into v_claim;
  return pg_catalog.jsonb_build_object('outcome', 'created', 'claim', public.claim_json(v_claim));
end;
$$;

create or replace function public.create_api_key(p_account_id uuid, p_key_hash text, p_hint text, p_max integer)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_row public.api_keys;
begin
  if p_account_id is null or p_key_hash is null or p_hint is null or p_max is null then
    raise exception 'create_api_key: every argument is required' using errcode = '22004';
  end if;
  perform public.active_profile(p_account_id);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('create_api_key:' || p_account_id::text, 0));
  if (select count(*) from public.api_keys k where k.account_id = p_account_id and k.revoked_at is null) >= p_max then
    return pg_catalog.jsonb_build_object('outcome', 'full');
  end if;
  insert into public.api_keys (account_id, key_hash, hint) values (p_account_id, p_key_hash, p_hint) returning * into v_row;
  return pg_catalog.jsonb_build_object('outcome', 'created', 'id', v_row.id, 'hint', v_row.hint, 'created_at', v_row.created_at);
end;
$$;

create or replace function public.link_billing_customer(p_account_id uuid, p_customer_id text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_row public.billing_customers;
begin
  if p_account_id is null or p_customer_id is null then
    raise exception 'link_billing_customer: every argument is required' using errcode = '22004';
  end if;
  perform 1 from public.account_profiles p where p.account_id = p_account_id and p.deleted_at is null for share;
  if not found then
    return pg_catalog.jsonb_build_object('outcome', 'no_account');
  end if;
  begin
    insert into public.billing_customers (account_id, stripe_customer_id) values (p_account_id, p_customer_id)
    on conflict do nothing
    returning * into v_row;
  exception
    -- The auth user was deleted meanwhile: no row is created for it.
    when foreign_key_violation then
      return pg_catalog.jsonb_build_object('outcome', 'no_account');
  end;
  if v_row.account_id is not null then
    delete from public.deleted_customers d where d.customer_hash = public.customer_hash(p_customer_id);
    return pg_catalog.jsonb_build_object('outcome', 'linked', 'billing', public.billing_json(v_row));
  end if;
  select * into v_row from public.billing_customers b where b.account_id = p_account_id;
  if found then
    return pg_catalog.jsonb_build_object('outcome', 'existing', 'billing', public.billing_json(v_row));
  end if;
  return pg_catalog.jsonb_build_object('outcome', 'taken');
end;
$$;

-- Retain all dependent-data and Auth activity guards. A pending deletion
-- becomes eligible only after the same period of inactivity.
create or replace function public.purge_users_without_account(p_before timestamptz, p_limit integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  if p_before is null or p_limit is null then
    raise exception 'purge_users_without_account: every argument is required' using errcode = '22004';
  end if;
  if p_before > pg_catalog.now() - interval '2 hours' then
    raise exception 'purge_users_without_account: p_before must be at least 2 hours ago (a link works for one hour)' using errcode = '22023';
  end if;
  delete from auth.users u
  where u.id in (
    select c.id
    from auth.users c
    where greatest(c.created_at, c.confirmation_sent_at, c.recovery_sent_at, c.email_confirmed_at, c.last_sign_in_at) < p_before
      and not exists (select 1 from public.account_profiles p where p.account_id = c.id and (p.deleted_at is null or p.deleted_at >= p_before))
      and not exists (select 1 from public.billing_customers b where b.account_id = c.id)
      and not exists (select 1 from public.site_claims s where s.account_id = c.id)
      and not exists (select 1 from public.saved_reports r where r.account_id = c.id)
      and not exists (select 1 from public.api_keys k where k.account_id = c.id)
    order by c.created_at
    limit greatest(p_limit, 0)
    for update skip locked
  );
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;
