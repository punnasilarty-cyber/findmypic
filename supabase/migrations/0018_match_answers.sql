-- "Yes, this is me" next to "not me": both go in match_feedback, so the admin can see how often each
-- distance band is right. Nothing here changes what anyone else sees; it only feeds the admin statistics.
--  * one answer per account and photo, and it can be changed (the latest answer replaces the old one)
--  * at most 100 answers per account per day, and 20,000 in total, so spam cannot swamp the numbers or fill the database
-- No face and no selfie is kept, as before. Run after 0017.
alter table public.match_feedback add column answer text not null default 'no' check (answer in ('yes', 'no'));

create function public.answer_match(p text, d real, s boolean, strictness text, a text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_search() then raise exception 'sign in first' using errcode = '42501'; end if;
  if a not in ('yes', 'no') then raise exception 'bad answer' using errcode = '22023'; end if;
  if not exists (select 1 from photos where id = p and not hidden) then return; end if;
  -- a changed answer is not a new row, so only brand new answers count against the limit
  if not exists (select 1 from match_feedback f where f.user_id = auth.uid() and f.photo_id = p)
     and (select count(*) from match_feedback f where f.user_id = auth.uid() and f.at > now() - interval '1 day') >= 100
  then raise exception 'too many answers' using errcode = 'P0001'; end if;
  -- a flood of fake accounts cannot fill the database: past 20,000 answers new ones are refused until an admin clears old rows
  if (select count(*) from match_feedback) >= 20000 and not exists (select 1 from match_feedback f where f.user_id = auth.uid() and f.photo_id = p)
  then raise exception 'too many answers' using errcode = 'P0001'; end if;
  insert into match_feedback (photo_id, distance, sure, strictness, answer)
  values (p, least(greatest(d, 0), 2), s, case when strictness in ('strict', 'loose') then strictness else 'normal' end, a)
  on conflict (user_id, photo_id) do update set answer = excluded.answer, distance = excluded.distance, sure = excluded.sure, strictness = excluded.strictness, at = now();
end $$;
revoke all on function public.answer_match(text, real, boolean, text, text) from public, anon;
grant execute on function public.answer_match(text, real, boolean, text, text) to authenticated;

-- the old function keeps working for pages that were already open, and now also lets a person change their mind
create or replace function public.not_me(p text, d real, s boolean, strictness text default 'normal') returns void
language sql security definer set search_path = public as $$
  select public.answer_match(p, d, s, strictness, 'no');
$$;
