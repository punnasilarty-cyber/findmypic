-- Admins by email (can be added before they ever sign in), user list for admins,
-- removal requests from anyone, and public site stats. Applied 2026-12-04.

create table public.admins (
  email    text primary key check (email = lower(email) and email like '%@%'),
  added_by text,
  added_at timestamptz not null default now()
);
insert into public.admins (email, added_by)
select lower(u.email), 'migration' from public.staff s join auth.users u on u.id = s.user_id;

-- the email in the token is verified: magic link and Google both prove it
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where email = lower(auth.jwt() ->> 'email'))
$$;

drop table public.staff;

alter table public.admins enable row level security;
create policy admins_read on public.admins for select using (is_staff());
create policy admins_add on public.admins for insert with check (is_staff());
-- nobody removes themselves, so the last admin cannot lock everyone out
create policy admins_remove on public.admins for delete
  using (is_staff() and email <> lower(auth.jwt() ->> 'email'));

create or replace function public.list_users()
returns table (email text, created_at timestamptz, last_sign_in_at timestamptz, is_admin boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'admins only' using errcode = '42501'; end if;
  return query
  select u.email::text, u.created_at, u.last_sign_in_at,
         exists (select 1 from admins a where a.email = lower(u.email))
  from auth.users u order by u.last_sign_in_at desc nulls last;
end $$;
revoke all on function public.list_users() from public, anon;
grant execute on function public.list_users() to authenticated;

create table public.removal_requests (
  id       bigserial primary key,
  photo_id text not null references public.photos on delete cascade,
  reason   text check (char_length(reason) <= 300),
  at       timestamptz not null default now(),
  done     boolean not null default false
);
alter table public.removal_requests enable row level security;
create policy requests_staff on public.removal_requests for all using (is_staff()) with check (is_staff());

-- anyone may ask; one open request per photo keeps a flood bounded by the number of photos
create or replace function public.request_removal(p text, why text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from photos where id = p and not hidden) then return; end if;
  if exists (select 1 from removal_requests where photo_id = p and not done) then return; end if;
  insert into removal_requests (photo_id, reason) values (p, left(why, 300));
end $$;
revoke all on function public.request_removal(text, text) from public;
grant execute on function public.request_removal(text, text) to anon, authenticated;

create or replace function public.site_stats()
returns table (photos bigint, faces bigint, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select (select count(*) from photos where not hidden),
         (select count(*) from faces f join photos p on p.id = f.photo_id where not p.hidden),
         (select max(indexed_at) from photos)
$$;
revoke all on function public.site_stats() from public;
grant execute on function public.site_stats() to anon, authenticated;
