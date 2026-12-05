-- Run in the SQL editor after 0016. Rolls itself back (the final RAISE), so nothing stays behind.
-- Expected: RESULT 15th:allowed 16th:refused
do $$
declare got text := '';
  q extensions.vector := (array[1::real] || array_fill(0::real, array[511]))::extensions.vector;
begin
  delete from search_access;
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","email":"kid@school.ac.th","role":"authenticated"}', true);
  insert into search_log (hits) select 0 from generate_series(1, 14);
  -- older than the window, so it must not count
  insert into search_log (hits, at) select 0, now() - interval '31 minutes' from generate_series(1, 20);
  perform find_my_photos_512(q);
  got := '15th:allowed ';
  begin perform find_my_photos_512(q); got := got || '16th:allowed';
  exception when raise_exception then got := got || '16th:refused'; end;
  raise exception 'RESULT %', got;
end $$;
