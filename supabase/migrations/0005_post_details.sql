-- Which Page post a photo came from, what the post said, and when. Additive only.

alter table public.photos add column post_link text
  check (post_link is null or post_link like 'https://www.facebook.com/%');
alter table public.photos add column post_text text check (char_length(post_text) <= 2000);
alter table public.photos add column taken_at timestamptz;

-- the return type grows, so the function is replaced, not altered
drop function public.photo_sources(text[]);
create function public.photo_sources(ids text[])
returns table (photo_id text, album text, album_link text, post_link text, post_text text, taken_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.album, p.album_link, p.post_link, p.post_text, p.taken_at
  from public.photos p
  where p.id = any (ids[1:200]) and not p.hidden
$$;
revoke all on function public.photo_sources(text[]) from public;
grant execute on function public.photo_sources(text[]) to anon, authenticated;
