-- ArcFace (face.js): 512 numbers of length 1 per face, next to the old 128-number face-api rows.
-- A search only ever compares rows of its own model; mixing the two finds nothing.
alter table public.faces alter column embedding drop not null;
alter table public.faces add column embedding512 extensions.vector(512);
alter table public.faces add constraint faces_one_embedding check ((embedding is null) <> (embedding512 is null));
-- nearest-neighbour index, so a search stays fast with tens of thousands of faces
create index faces_arcface_hnsw on public.faces using hnsw (embedding512 extensions.vector_l2_ops);

-- Distances between unit vectors: d = sqrt(2 - 2 cos). sure <= 1.05 (cos >= 0.45),
-- maybe <= 1.17 (cos >= 0.32) and never past 1.25 from the selfie (cos >= 0.22), anchors for the second round <= 0.95 (cos >= 0.55).
-- shortcut: thresholds are from published ArcFace behaviour, not yet from this school's photos; tune after a real batch.
create or replace function public.find_my_photos_512(q extensions.vector(512))
returns table (photo_id text, name text, fb_link text, thumb_path text, box real[], distance real, sure boolean)
language plpgsql security definer set search_path = public, extensions as $$
declare
  q2 extensions.vector(512);
  n int;
begin
  if auth.uid() is not null and (select count(*) from search_log l
      where l.user_id = auth.uid() and l.at > now() - interval '1 hour') >= 10 then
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
  where not p.hidden and b.d <= 1.17 and b.d1 <= 1.25
  order by b.d limit 200;

  get diagnostics n = row_count;
  insert into search_log (hits) values (n);
end $$;

revoke all on function public.find_my_photos_512(extensions.vector) from public;
-- shortcut: anon may search until school Google login exists; then grant to authenticated only
grant execute on function public.find_my_photos_512(extensions.vector) to anon, authenticated;
