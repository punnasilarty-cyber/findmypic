-- How many times the site was opened: one total per day and nothing about who. The page asks to be
-- counted once a day per browser.
-- shortcut: anyone can call this and inflate the number; rate-limit here if that ever happens.
create table public.visits (day date primary key, n bigint not null default 0);
alter table public.visits enable row level security;
revoke all on public.visits from anon, authenticated;
create function public.site_visit(counting boolean default false) returns bigint
language plpgsql security definer set search_path = '' as $$
begin
  if counting then
    insert into public.visits as v (day, n) values ((now() at time zone 'Asia/Bangkok')::date, 1)
    on conflict (day) do update set n = v.n + 1;
  end if;
  return (select coalesce(sum(n), 0)::bigint from public.visits);
end $$;
revoke all on function public.site_visit(boolean) from public;
grant execute on function public.site_visit(boolean) to anon, authenticated;
