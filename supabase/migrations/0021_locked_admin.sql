-- A locked admin cannot be removed or changed, by another admin or by mistake.
-- Which row is locked is set once in the SQL editor, never in this file (the repository is public):
--   update public.admins set locked = true where email = '<owner email>';
alter table public.admins add column locked boolean not null default false;

create or replace function public.keep_locked_admin() returns trigger
language plpgsql set search_path = public as $$
begin
  -- through the website nobody can lock a row, or an admin could make another one permanent
  if tg_op = 'INSERT' then
    if new.locked and current_user in ('anon', 'authenticated') then
      raise exception 'cannot lock an admin from the site' using errcode = '42501';
    end if;
    return new;
  end if;
  if old.locked and (tg_op = 'DELETE' or new.email <> old.email or current_user in ('anon', 'authenticated')) then
    raise exception 'this admin is locked' using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create trigger admins_locked before insert or update or delete on public.admins
  for each row execute function public.keep_locked_admin();
