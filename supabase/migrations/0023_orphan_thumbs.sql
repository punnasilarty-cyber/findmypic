-- Thumbnail files no photo points at (hidden photos still count as pointing). Staff only, for the admin's
-- cleanup button. Files younger than an hour are left alone: an import uploads the file before it adds the row.
-- Reading only: the page deletes through the Storage API, which removes the real file too.
create function public.orphan_thumbs() returns table (name text, bytes bigint)
language sql stable security definer set search_path = '' as $$
  select o.name, coalesce((o.metadata ->> 'size')::bigint, 0)
  from storage.objects o
  where public.is_staff()
    and o.bucket_id = 'thumbs'
    and o.created_at < now() - interval '1 hour'
    and not exists (select 1 from public.photos p where p.thumb_path = o.name)
  order by o.created_at
  limit 1000
$$;
revoke all on function public.orphan_thumbs() from public, anon;
grant execute on function public.orphan_thumbs() to authenticated;
