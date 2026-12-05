-- Notes from users to the admins. Signed-in people only, 5 a day each.
create table public.feedback (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users on delete set null,
  message text not null check (length(message) between 1 and 500),
  at timestamptz not null default now(),
  done boolean not null default false
);
alter table public.feedback enable row level security;
create policy feedback_staff on public.feedback for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));

-- false = today's limit is used up
create function public.send_feedback(message text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if (select count(*) from feedback f where f.user_id = auth.uid() and f.at > now() - interval '1 day') >= 5 then
    return false;
  end if;
  insert into feedback (user_id, message) values (auth.uid(), left(btrim(send_feedback.message), 500));
  return true;
end $$;
revoke execute on function public.send_feedback(text) from public, anon;
grant execute on function public.send_feedback(text) to authenticated;
