-- Only the server may compare its own account's bounded list. Do not send
-- page content or a visitor identifier to the ranking step.
create function public.store_analysis_candidates(p_account uuid, p_ids text[])
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id', a.id, 'version', a.version, 'expiresAt', a."expiresAt",
    'host', a.snapshot -> 'host', 'fetchedAt', a.snapshot -> 'fetchedAt',
    'complete', coalesce(a."jobFailure" is null and pg_catalog.jsonb_typeof(a."readyAt") = 'number'
      and pg_catalog.jsonb_typeof(a.score) = 'object'
      and pg_catalog.jsonb_typeof(home.status) = 'number' and home.status < '300'::jsonb, false)
  ) order by wanted.pos), '[]'::jsonb)
  from pg_catalog.unnest(p_ids) with ordinality as wanted(id, pos)
  join public.kv k on k.key = 'analysis:' || wanted.id and k.expires_at > pg_catalog.now()
  cross join lateral pg_catalog.jsonb_to_record(k.value) as a(
    id text, "accountId" text, version jsonb, "expiresAt" jsonb,
    "readyAt" jsonb, snapshot jsonb, score jsonb, "jobFailure" jsonb)
  left join lateral (
    select page -> 'status' as status
    from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(a.snapshot -> 'pages') = 'array'
      then a.snapshot -> 'pages' else '[]'::jsonb end) page
    where page ->> 'url' = a.snapshot ->> 'finalUrl'
    limit 1
  ) home on true
  where pg_catalog.cardinality(p_ids) <= 50 and a."accountId" = p_account::text and a.id = wanted.id;
$$;

revoke all on function public.store_analysis_candidates(uuid, text[]) from public, anon, authenticated;
grant execute on function public.store_analysis_candidates(uuid, text[]) to service_role;
