-- The library list timed out: asking PostgREST for faces(count) counts whole face rows, which reads
-- every stored face. A count of its own uses the index only, and the list's order gets an index too.
create function public.face_count(public.photos) returns bigint language sql stable as
  'select count(*) from public.faces f where f.photo_id = $1.id';
revoke all on function public.face_count(public.photos) from public, anon;
grant execute on function public.face_count(public.photos) to authenticated;
create index photos_newest on public.photos (indexed_at desc, id);
