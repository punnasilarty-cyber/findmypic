-- The admin's account list also says who the person is, which number they are (the same order as
-- user_stats) and how much they have searched. Admins only, as before.
drop function public.list_users();
create function public.list_users()
returns table (email text, created_at timestamptz, last_sign_in_at timestamptz, is_admin boolean,
               name text, number bigint, searches bigint, recent bigint, last_search timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'admins only' using errcode = '42501'; end if;
  return query
  select u.email::text, u.created_at, u.last_sign_in_at,
         exists (select 1 from admins a where a.email = lower(u.email)),
         u.raw_user_meta_data ->> 'full_name',
         row_number() over (order by u.created_at, u.id),
         coalesce(s.total, 0), coalesce(s.lately, 0), s.latest
  from auth.users u
  left join (select l.user_id, count(*) as total,
                    count(*) filter (where l.at > now() - interval '30 minutes') as lately,
                    max(l.at) as latest
             from search_log l group by l.user_id) s on s.user_id = u.id
  order by u.last_sign_in_at desc nulls last;
end $$;
revoke all on function public.list_users() from public, anon;
grant execute on function public.list_users() to authenticated;
