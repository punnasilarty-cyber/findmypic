-- How much of the project's space is used, so the admin page can warn and stop imports.
-- Staff only. The limits of the plan live in library.js.
create function public.space_used()
returns table (db_bytes bigint, file_bytes bigint, files bigint, photos bigint)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then
    raise exception 'staff only' using errcode = '42501';
  end if;
  return query
  select pg_database_size(current_database()),
         (select coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint from storage.objects o),
         (select count(*) from storage.objects),
         (select count(*) from public.photos p);
end $$;
revoke all on function public.space_used() from public, anon;
grant execute on function public.space_used() to authenticated;
