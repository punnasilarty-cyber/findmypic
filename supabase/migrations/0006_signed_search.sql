-- Searching needs a signed-in account; the search can be strict, normal or loose;
-- "not me" answers are kept to tune the thresholds; the home page tells the newest post date.

-- Who may search: an admin, an email listed here, or any address at a listed domain ('@school.ac.th').
-- While the list is empty every signed-in account may search, so the site works before it is set up.
create table public.search_access (
  value    text primary key check (value ~ '^(@[a-z0-9-]+(\.[a-z0-9-]+)+|[^@\s]+@[a-z0-9-]+(\.[a-z0-9-]+)+)$'),
  added_by text default lower(auth.jwt() ->> 'email'),
  added_at timestamptz not null default now()
);
alter table public.search_access enable row level security;
create policy search_access_staff on public.search_access for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

create function public.can_search() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    public.is_staff()
    or not exists (select 1 from search_access)
    or exists (select 1 from search_access a
               where a.value in (lower(auth.jwt() ->> 'email'), '@' || split_part(lower(auth.jwt() ->> 'email'), '@', 2))))
$$;
revoke all on function public.can_search() from public;
grant execute on function public.can_search() to anon, authenticated;

-- strictness: 'strict' shows only sure photos, 'loose' reaches a little further than 'normal'
drop function public.find_my_photos_512(extensions.vector);
create function public.find_my_photos_512(q extensions.vector(512), strictness text default 'normal')
returns table (photo_id text, name text, fb_link text, thumb_path text, box real[], distance real, sure boolean)
language plpgsql security definer set search_path = public, extensions as $$
declare
  q2 extensions.vector(512);
  n int;
  far real := case strictness when 'strict' then 1.05 when 'loose' then 1.25 else 1.17 end;
  anchor real := case strictness when 'strict' then 1.05 when 'loose' then 1.32 else 1.25 end;
begin
  if not public.can_search() then
    raise exception 'sign in to search' using errcode = '42501';
  end if;
  if (select count(*) from search_log l
      where l.user_id = auth.uid() and l.at > now() - interval '1 hour') >= 30 then
    raise exception 'too many searches' using errcode = 'P0001';
  end if;
  -- the index hands back at most ef_search rows; keep scanning past hidden photos
  perform set_config('hnsw.ef_search', '400', true);
  perform set_config('hnsw.iterative_scan', 'relaxed_order', true);

  -- second round: the selfie plus its surest matches, which covers other angles and lighting
  select avg(a.e) into q2 from (
    select f.embedding512 e from faces f join photos p on p.id = f.photo_id
    where not p.hidden and f.embedding512 <-> q <= 0.95
    order by f.embedding512 <-> q limit 10) a;
  if q2 is not null then q2 := l2_normalize(q + q2); end if;

  return query
  with near as (
    (select f.photo_id pid, f.box fbox, f.embedding512 e from faces f
     where f.embedding512 is not null order by f.embedding512 <-> q limit 400)
    union all
    (select f.photo_id, f.box, f.embedding512 from faces f
     where q2 is not null and f.embedding512 is not null order by f.embedding512 <-> q2 limit 400)
  ), scored as (
    select s.pid, s.fbox, (s.e <-> q)::real d1, least(s.e <-> q, coalesce(s.e <-> q2, 'Infinity'::float8))::real d
    from near s
  ), best as (
    select distinct on (s.pid) s.pid, s.fbox, s.d, min(s.d1) over (partition by s.pid) d1
    from scored s order by s.pid, s.d
  )
  -- only the selfie itself can make a photo "sure"
  select p.id, p.name, p.fb_link, p.thumb_path, b.fbox, b.d, b.d1 <= 1.05
  from best b join photos p on p.id = b.pid
  -- the second round may widen the net, but never to faces far from the selfie itself
  where not p.hidden and b.d <= far and b.d1 <= anchor
  order by b.d limit 200;

  get diagnostics n = row_count;
  insert into search_log (hits) values (n);
end $$;
revoke all on function public.find_my_photos_512(extensions.vector, text) from public;
grant execute on function public.find_my_photos_512(extensions.vector, text) to authenticated;

-- "this is not me": which photo, how close the system thought it was, and at which strictness.
-- No face and no selfie is kept. One answer per account and photo.
create table public.match_feedback (
  id         bigserial primary key,
  photo_id   text not null references public.photos on delete cascade,
  distance   real not null check (distance between 0 and 2),
  sure       boolean not null,
  strictness text not null default 'normal' check (strictness in ('strict', 'normal', 'loose')),
  user_id    uuid not null default auth.uid(),
  at         timestamptz not null default now(),
  unique (user_id, photo_id)
);
alter table public.match_feedback enable row level security;
create policy match_feedback_staff_read on public.match_feedback for select to authenticated using (public.is_staff());
create policy match_feedback_staff_delete on public.match_feedback for delete to authenticated using (public.is_staff());

create function public.not_me(p text, d real, s boolean, strictness text default 'normal') returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_search() then raise exception 'sign in first' using errcode = '42501'; end if;
  if not exists (select 1 from photos where id = p and not hidden) then return; end if;
  insert into match_feedback (photo_id, distance, sure, strictness)
  values (p, least(greatest(d, 0), 2), s, case when strictness in ('strict', 'loose') then strictness else 'normal' end)
  on conflict (user_id, photo_id) do nothing;
end $$;
revoke all on function public.not_me(text, real, boolean, text) from public;
grant execute on function public.not_me(text, real, boolean, text) to authenticated;

-- the home page also says up to which post the archive reaches
drop function public.site_stats();
create function public.site_stats()
returns table (photos bigint, faces bigint, updated_at timestamptz, latest_post timestamptz)
language sql stable security definer set search_path = public as $$
  select (select count(*) from photos where not hidden),
         (select count(*) from faces f join photos p on p.id = f.photo_id where not p.hidden),
         (select max(indexed_at) from photos),
         (select max(taken_at) from photos where not hidden)
$$;
revoke all on function public.site_stats() from public;
grant execute on function public.site_stats() to anon, authenticated;
