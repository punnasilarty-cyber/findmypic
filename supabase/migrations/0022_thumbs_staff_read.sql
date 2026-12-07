-- Storage overwrites and deletes only touch rows the caller can read. Without this the squeeze button is refused,
-- and removing a photo leaves its file behind. Staff only; visitors keep using the public file links.
create policy thumbs_staff_select on storage.objects for select to authenticated
  using (bucket_id = 'thumbs' and (select public.is_staff()));
