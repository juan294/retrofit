-- A sign-in changes ownership once. Send only the expected identity and version.
-- The active-profile trigger guards the new owner. Never extend the physical row.
create function public.store_attach_analysis(p_id text, p_owner_hash text, p_version numeric, p_account uuid, p_kept_until timestamptz)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if p_id is null or p_account is null or p_kept_until is null then return false; end if;
  update public.kv
  set value = value || pg_catalog.jsonb_build_object('accountId', p_account, 'version', p_version + 1),
      version = version + 1, expires_at = least(expires_at, p_kept_until)
  where key = 'analysis:' || p_id
    and least(expires_at, p_kept_until) > pg_catalog.clock_timestamp()
    and value ->> 'id' = p_id and value ->> 'ownerHash' = p_owner_hash
    and value -> 'version' = pg_catalog.to_jsonb(p_version) and not (value ? 'accountId');
  return found;
end;
$$;

revoke all on function public.store_attach_analysis(text, text, numeric, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.store_attach_analysis(text, text, numeric, uuid, timestamptz) to service_role;
