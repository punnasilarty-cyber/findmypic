-- What each admin did, written by the database itself so no page or admin can skip, edit or erase it.
create table public.admin_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  who text not null,
  action text not null,
  detail text,
  n integer not null default 1
);
alter table public.admin_log enable row level security;
revoke all on public.admin_log from anon, authenticated;
grant select on public.admin_log to authenticated;
create policy admin_log_staff on public.admin_log for select to authenticated using ((select public.is_staff()));

create function public.write_admin_log() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  me text := auth.jwt() ->> 'email';
  r jsonb;
  act text := tg_argv[0];
  what text;
  last bigint;
begin
  -- the SQL console has no signed-in person; an admin removing themselves is no longer staff, so admins always counts
  if me is null or (tg_table_name <> 'admins' and not public.is_staff()) then return null; end if;
  if tg_op = 'DELETE' then r := to_jsonb(old); else r := to_jsonb(new); end if;
  what := left(case tg_table_name
    when 'photos' then coalesce(nullif(r ->> 'album', ''), nullif(r ->> 'post_text', ''), case when tg_op <> 'INSERT' then r ->> 'name' end)
    when 'admins' then r ->> 'email'
    when 'search_access' then r ->> 'value'
    when 'feedback' then r ->> 'message'
    when 'removal_requests' then (select name from public.photos where id = r ->> 'photo_id')
  end, 120);
  -- one line for a batch: the same person doing the same thing again within ten minutes only counts up
  select id into last from public.admin_log order by id desc limit 1;
  update public.admin_log set n = n + 1, at = now()
    where id = last and who = me and action = act and detail is not distinct from what and at > now() - interval '10 minutes';
  if not found then
    insert into public.admin_log (who, action, detail) values (me, act, what);
  end if;
  return null;
end $$;
revoke all on function public.write_admin_log() from public, anon, authenticated;

create trigger log_add after insert on public.photos for each row execute function public.write_admin_log('photo_add');
create trigger log_delete after delete on public.photos for each row execute function public.write_admin_log('photo_delete');
create trigger log_hide after update of hidden on public.photos for each row
  when (new.hidden and not old.hidden) execute function public.write_admin_log('photo_hide');
create trigger log_show after update of hidden on public.photos for each row
  when (old.hidden and not new.hidden) execute function public.write_admin_log('photo_show');
create trigger log_add after insert on public.admins for each row execute function public.write_admin_log('admin_add');
create trigger log_delete after delete on public.admins for each row execute function public.write_admin_log('admin_delete');
create trigger log_add after insert on public.search_access for each row execute function public.write_admin_log('access_add');
create trigger log_delete after delete on public.search_access for each row execute function public.write_admin_log('access_delete');
create trigger log_done after update of done on public.removal_requests for each row
  when (new.done and not old.done) execute function public.write_admin_log('request_done');
create trigger log_done after update of done on public.feedback for each row
  when (new.done and not old.done) execute function public.write_admin_log('note_done');
