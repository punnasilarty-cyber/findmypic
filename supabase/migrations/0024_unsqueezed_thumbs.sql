-- Thumbnails never re-saved since they were added, so the squeeze button can skip the done ones
-- without downloading them. Staff only. One array, not rows: no 1000-row paging.
create function public.unsqueezed_thumbs() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(p.thumb_path order by p.id), '{}')
  from public.photos p
  join storage.objects o on o.bucket_id = 'thumbs' and o.name = p.thumb_path
  where public.is_staff() and o.updated_at <= o.created_at + interval '1 minute'
$$;
revoke all on function public.unsqueezed_thumbs() from public, anon;
grant execute on function public.unsqueezed_thumbs() to authenticated;
