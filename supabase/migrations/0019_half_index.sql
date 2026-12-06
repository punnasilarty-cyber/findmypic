-- Faster search after a quiet spell. On the free plan (224 MB shared buffers) the 128 MB full-precision index and
-- the 2 KB vectors (stored out of line) did not stay in memory, so a search read them from disk: 3.5-4.3 s cold,
-- 0.05 s warm. Now each face also keeps a half-precision copy in its own row (1 KB, inline), with its own index
-- (64 MB): candidates are found and scored from it without touching the out-of-line vectors.
-- Checked before switching: top 200 by half and by full precision shared 194-200 faces, and a face's matches
-- under 1.17 came out the same (276 of 276 against an exact scan). Half precision moves a distance by about 0.001.
-- The column and index were built by hand first (they take minutes): this file keeps the record.

alter table public.faces add column if not exists e16 halfvec(512) generated always as (embedding512::halfvec(512)) stored;
create index if not exists faces_e16_hnsw on public.faces using hnsw (e16 halfvec_l2_ops);

create or replace function public.find_my_photos_512(q vector, strictness text default 'normal'::text, mine text[] default '{}'::text[])
 returns table(photo_id text, name text, fb_link text, thumb_path text, box real[], distance real, sure boolean)
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
 set statement_timeout to '30s'
as $function$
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
  -- one search at a time per person, or requests sent together would all pass the count
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  if (select count(*) from search_log l
      where l.user_id = auth.uid() and l.at > clock_timestamp() - interval '30 minutes') >= 15 then
    raise exception 'too many searches' using errcode = 'P0001';
  end if;
  -- the index hands back at most ef_search rows; keep scanning past hidden photos
  perform set_config('hnsw.ef_search', '400', true);
  perform set_config('hnsw.iterative_scan', 'relaxed_order', true);

  -- second round: the selfie plus its surest matches, which covers other angles and lighting
  -- take the nearest first, then judge them: filtering inside the index scan made it read on and on
  -- for a face with few close matches, until the search timed out
  select avg(a.e) into q2 from (
    select c.e from (select f.photo_id, f.e16::vector(512) e from faces f
                     where f.e16 is not null
                     order by f.e16 <-> q::halfvec(512) limit 40) c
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
    (select f.photo_id pid, f.box fbox, f.e16::vector(512) e from faces f
     where f.e16 is not null order by f.e16 <-> q::halfvec(512) limit 400)
    union all
    (select f.photo_id, f.box, f.e16::vector(512) from faces f
     where q2 is not null and f.e16 is not null order by f.e16 <-> q2::halfvec(512) limit 400)
    union all
    (select c.photo_id, c.box, c.e from unnest(ours) m(v)
     cross join lateral (select f.photo_id, f.box, f.e16::vector(512) e from faces f
                         where f.e16 is not null
                         order by f.e16 <-> m.v::halfvec(512) limit 150) c)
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
end $function$;

-- no query orders by the full-precision vectors any more
drop index if exists public.faces_arcface_hnsw;
drop index if exists public.faces_arcface_half;
