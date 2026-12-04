-- FindMyPic cloud schema (applied to project bukvoafoxemoppmsrekf on 2026-12-04).
-- Staff (admins) sign in and upload; faces are never readable directly by anyone else,
-- only through find_my_photos().

create extension if not exists vector with schema extensions;

create table public.staff (user_id uuid primary key references auth.users on delete cascade);

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where user_id = auth.uid())
$$;

create table public.photos (
  id          text primary key,                -- 'fb:<photo id>' or 'file:<name|size|modified>'
  name        text not null,
  fb_link     text check (fb_link is null or fb_link like 'https://www.facebook.com/%'),
  thumb_path  text not null,                   -- random name in the public bucket 'thumbs'
  hidden      boolean not null default false,  -- hidden photos never come back on sync
  indexed_at  timestamptz not null default now()
);

create table public.faces (
  id        bigserial primary key,
  photo_id  text not null references public.photos on delete cascade,
  embedding extensions.vector(128) not null,
  box       real[],                            -- x, y, w, h as 0..1 of the photo
  model     text not null default 'face-api-1.7.15'
);
create index faces_photo_idx on public.faces (photo_id);

create table public.search_log (
  user_id uuid default auth.uid(),             -- null until student login exists
  at      timestamptz not null default now(),
  hits    int not null                         -- how many, never the face itself
);

alter table public.staff enable row level security;
alter table public.photos enable row level security;
alter table public.faces enable row level security;
alter table public.search_log enable row level security;

create policy staff_read_self on public.staff for select using (user_id = auth.uid() or is_staff());
create policy photos_staff on public.photos for all using (is_staff()) with check (is_staff());
create policy faces_staff on public.faces for all using (is_staff()) with check (is_staff());
create policy log_staff_read on public.search_log for select using (is_staff());

-- Thumbnails: public to read by exact random name (the photos are public on the Page anyway),
-- but nobody can list the bucket, and only staff can write or delete.
insert into storage.buckets (id, name, public) values ('thumbs', 'thumbs', true)
on conflict (id) do nothing;
create policy thumbs_staff_insert on storage.objects for insert with check (bucket_id = 'thumbs' and is_staff());
create policy thumbs_staff_update on storage.objects for update using (bucket_id = 'thumbs' and is_staff());
create policy thumbs_staff_delete on storage.objects for delete using (bucket_id = 'thumbs' and is_staff());

-- Same thresholds as match.js: <= 0.45 sure, <= 0.55 maybe, anchors <= 0.4.
-- Second pass searches with the average of the selfie and its surest matches;
-- only the selfie itself can make a photo "sure".
create or replace function public.find_my_photos(q extensions.vector(128))
returns table (photo_id text, name text, fb_link text, thumb_path text, box real[], distance real, sure boolean)
language plpgsql security definer set search_path = public, extensions as $$
declare
  q2 extensions.vector(128);
  n int;
begin
  -- shortcut: anonymous searches are not rate limited until student login exists
  if auth.uid() is not null and (select count(*) from search_log l
      where l.user_id = auth.uid() and l.at > now() - interval '1 hour') >= 10 then
    raise exception 'too many searches' using errcode = 'P0001';
  end if;

  select avg(a.e) into q2 from (
    select f.embedding e from faces f join photos p on p.id = f.photo_id
    where not p.hidden and f.model = 'face-api-1.7.15' and f.embedding <-> q <= 0.4
    order by f.embedding <-> q limit 10) a;
  if q2 is not null then q2 := avg(v) from unnest(array[q, q2]) v; end if;

  return query
  with scored as (
    select f.photo_id pid, f.box fbox, (f.embedding <-> q)::real d1,
           least(f.embedding <-> q, coalesce(f.embedding <-> q2, 'Infinity'::float8))::real d
    from faces f
    where f.model = 'face-api-1.7.15'
      and (f.embedding <-> q <= 0.55 or (q2 is not null and f.embedding <-> q2 <= 0.55))
  ), best as (
    select distinct on (s.pid) s.pid, s.fbox, s.d, min(s.d1) over (partition by s.pid) d1
    from scored s order by s.pid, s.d
  )
  select p.id, p.name, p.fb_link, p.thumb_path, b.fbox, b.d, b.d1 <= 0.45
  from best b join photos p on p.id = b.pid
  where not p.hidden and b.d <= 0.55
  order by b.d limit 200;

  get diagnostics n = row_count;
  insert into search_log (hits) values (n);
end $$;

revoke all on function public.find_my_photos(extensions.vector) from public;
-- shortcut: anon may search until school Google login exists; then grant to authenticated only
grant execute on function public.find_my_photos(extensions.vector) to anon, authenticated;
