-- Where a photo came from: the Page album (or one typed at upload). Additive only.

alter table public.photos add column album text;
alter table public.photos add column album_link text;

-- Search results ask for this by id. Hidden photos give nothing back.
create or replace function public.photo_sources(ids text[])
returns table (photo_id text, album text, album_link text)
language sql stable security definer set search_path = public as $$
  select p.id, p.album, p.album_link
  from public.photos p
  where p.id = any (ids[1:200]) and not p.hidden
$$;
revoke all on function public.photo_sources(text[]) from public;
grant execute on function public.photo_sources(text[]) to anon, authenticated;
