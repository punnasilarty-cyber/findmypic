-- Searching a photo that was not from the Page ran past the 8 s timeout. Same arguments, same results.
create or replace function public.find_my_photos_512(q extensions.vector(512), strictness text default 'normal')
returns table (photo_id text, name text, fb_link text, thumb_path text, box real[], distance real, sure boolean)
language plpgsql security definer set search_path = public, extensions
-- a search just after an import or a quiet spell reads the index from disk
set statement_timeout = '30s' as $$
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
  -- take the nearest first, then judge them: filtering inside the index scan made it read on and on
  -- for a face with few close matches, until the search timed out
  select avg(a.e) into q2 from (
    select c.e from (select f.photo_id, f.embedding512 e from faces f
                     where f.embedding512 is not null order by f.embedding512 <-> q limit 40) c
    join photos p on p.id = c.photo_id
    where not p.hidden and c.e <-> q <= 0.95
    order by c.e <-> q limit 10) a;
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
