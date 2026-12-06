-- Run in the SQL editor after 0018. Rolls itself back (the final RAISE), so nothing stays behind.
-- Expected: RESULT yes:1 changed:no:1 limit:blocked
do $$
declare got text := '';
  as_user text := '{"sub":"00000000-0000-0000-0000-00000000000a","email":"kid@school.ac.th","role":"authenticated"}';
begin
  insert into photos (id, name, thumb_path) select 't:' || g, 'n' || g, g || '.jpg' from generate_series(1, 102) g;
  insert into search_access (value) values ('@school.ac.th');
  perform set_config('request.jwt.claims', as_user, true);
  perform answer_match('t:1', 0.9, true, 'normal', 'yes');
  got := 'yes:' || (select count(*) from match_feedback where photo_id = 't:1' and answer = 'yes');
  perform answer_match('t:1', 0.9, true, 'normal', 'no');
  got := got || ' changed:no:' || (select count(*) from match_feedback where photo_id = 't:1' and answer = 'no');
  for i in 2..100 loop perform answer_match('t:' || i, 1.0, false, 'normal', 'no'); end loop;
  begin perform answer_match('t:101', 1.0, false, 'normal', 'no'); got := got || ' limit:allowed';
  exception when others then got := got || ' limit:blocked'; end;
  raise exception 'RESULT %', got;
end $$;
