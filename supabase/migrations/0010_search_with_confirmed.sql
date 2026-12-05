-- "These are me": search again with the faces from photos the person confirmed.
-- With nothing confirmed the search is the same as before.
drop function public.find_my_photos_512(extensions.vector, text);
create function public.find_my_photos_512(q extensions.vector(512), strictness text default 'normal', mine text[] default '{}')
returns table (photo_id text, name text, fb_link text, thumb_path text, box real[], distance real, sure boolean)
language plpgsql security definer set search_path = public, extensions
-- a search just after an import or a quiet spell reads the index from disk
set statement_timeout = '30s' as $$
declare
  q2 extensions.vector(512);
  ours extensions.vector[];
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
  -- take the nearest first, then judge them: filtering inside the index scan made it read on and on
  -- for a face with few close matches, until the search timed out
  select avg(a.e) into q2 from (
    select c.e from (select f.photo_id, f.embedding512 e from faces f
                     where f.embedding512 is not null order by f.embedding512 <-> q limit 40) c
    join photos p on p.id = c.photo_id
    where not p.hidden and c.e <-> q <= 0.95
    order by c.e <-> q limit 10) a;
  if q2 is not null then q2 := l2_normalize(q + q2); end if;

  -- photos the person says they are in: in each, the face nearest the selfie, and only one that is
  -- near enough, so ticking someone else's photo cannot turn the search toward them.
  -- The five least like the selfie add the most.
  select array_agg(x.e) into ours from (
    select c.e from (
      select distinct on (f.photo_id) f.embedding512 e, f.embedding512 <-> q d
      from faces f join photos p on p.id = f.photo_id
      where f.photo_id = any(mine[1:10]) and not p.hidden and f.embedding512 is not null
      order by f.photo_id, f.embedding512 <-> q) c
    where c.d <= anchor
    order by c.d desc limit 5) x;

  return query
  with near as (
    (select f.photo_id pid, f.box fbox, f.embedding512 e from faces f
     where f.embedding512 is not null order by f.embedding512 <-> q limit 400)
    union all
    (select f.photo_id, f.box, f.embedding512 from faces f
     where q2 is not null and f.embedding512 is not null order by f.embedding512 <-> q2 limit 400)
    union all
    (select c.photo_id, c.box, c.embedding512 from unnest(ours) m(v)
     cross join lateral (select f.photo_id, f.box, f.embedding512 from faces f
                         where f.embedding512 is not null order by f.embedding512 <-> m.v limit 150) c)
  ), scored as (
    select s.pid, s.fbox, (s.e <-> q)::real d1, k.dm,
           least(s.e <-> q, coalesce(s.e <-> q2, 'Infinity'::float8), case when k.dm <= 1.0 then k.dm end)::real d
    from near s
    cross join lateral (select coalesce(min(s.e <-> m.v), 'Infinity'::float8) dm from unnest(ours) m(v)) k
  ), best as (
    select distinct on (s.pid) s.pid, s.fbox, s.d, min(s.d1) over (partition by s.pid) d1,
           min(s.dm) over (partition by s.pid) dm
    from scored s order by s.pid, s.d
  )
  -- "sure" comes from the selfie itself, or from a confirmed photo that is very close
  select p.id, p.name, p.fb_link, p.thumb_path, b.fbox, b.d, b.d1 <= 1.05 or (b.dm <= 0.95 and b.d1 <= 1.17)
  from best b join photos p on p.id = b.pid
  -- the second round may widen the net, but never to faces far from the selfie itself
  -- a face very close to a confirmed one may be a little further from the selfie
  where not p.hidden and b.d <= far and (b.d1 <= anchor or (b.dm <= 1.0 and b.d1 <= anchor + 0.05))
  order by b.d limit 200;

  get diagnostics n = row_count;
  insert into search_log (hits) values (n);
end $$;
revoke all on function public.find_my_photos_512(extensions.vector, text, text[]) from public, anon;
grant execute on function public.find_my_photos_512(extensions.vector, text, text[]) to authenticated;
