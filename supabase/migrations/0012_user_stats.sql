-- How many accounts have signed in, and which one the caller is (in sign-up order; null when signed
-- out). Only these two numbers leave auth.users.
create function public.user_stats() returns table (users bigint, mine bigint)
language sql stable security definer set search_path = '' as $$
  select count(*),
         nullif(count(*) filter (where (u.created_at, u.id) <= (me.created_at, me.id)), 0)
  from auth.users u
  left join auth.users me on me.id = auth.uid()
$$;
revoke all on function public.user_stats() from public;
grant execute on function public.user_stats() to anon, authenticated;
