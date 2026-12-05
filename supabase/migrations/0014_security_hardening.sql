-- Security pass, 2026-12-05. Nothing the site does changes; what strangers can reach shrinks.

-- the 128-number search from before ArcFace: no rows use it, and it skipped the sign-in rule
drop function if exists public.find_my_photos(extensions.vector);

-- removal requests come from signed-in people only, so a script cannot flood the staff queue
create or replace function public.request_removal(p text, why text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if not exists (select 1 from photos where id = p and not hidden) then return; end if;
  if exists (select 1 from removal_requests where photo_id = p and not done) then return; end if;
  insert into removal_requests (photo_id, reason) values (p, left(why, 300));
end $$;

-- only the home-page counters (site_stats, user_stats, site_visit) and is_staff (used by RLS) stay open to anon
revoke execute on function public.request_removal(text, text) from anon;
revoke execute on function public.photo_sources(text[]) from anon;
revoke execute on function public.not_me(text, real, boolean, text) from anon;
revoke execute on function public.can_search() from anon;

alter function public.face_count(public.photos) set search_path = '';

-- RLS already hides every row; this also takes away the table rights themselves
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;

-- thumbnails are small JPEGs (largest today 226,644 B)
update storage.buckets set allowed_mime_types = '{image/jpeg}', file_size_limit = 1048576 where id = 'thumbs';
