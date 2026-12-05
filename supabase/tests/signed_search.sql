-- Run in the SQL editor after 0006. Rolls itself back (the final RAISE), so nothing stays behind.
-- Expected: RESULT anon:denied normal:t:a:true,t:b:false,t:c:false strict:t:a:true loose:t:a:true,t:b:false,t:c:false listed:t:a:true,t:b:false,t:c:false other:denied feedback:1
-- (c comes back in normal because the second round, selfie plus photo a, sits close to it)
do $$
declare got text := ''; part text;
  q extensions.vector := (array[1::real] || array_fill(0::real, array[511]))::extensions.vector;
  as_user text := '{"sub":"00000000-0000-0000-0000-00000000000a","email":"kid@school.ac.th","role":"authenticated"}';
begin
  insert into photos (id, name, thumb_path) values ('t:a','a','a.jpg'), ('t:b','b','b.jpg'), ('t:c','c','c.jpg');
  -- distances from q: a 0.63, b 1.10, c 1.21
  insert into faces (photo_id, embedding512, box, model)
  select id, (array[c, sqrt(1 - c*c)]::real[] || array_fill(0::real, array[510]))::extensions.vector, array[0,0,1,1]::real[], 'arcface-w600k_mbf'
  from (values ('t:a', 0.8), ('t:b', 0.395), ('t:c', 0.27)) v(id, c);

  begin perform find_my_photos_512(q); got := 'anon:allowed ';
  exception when insufficient_privilege then got := 'anon:denied '; end;

  perform set_config('request.jwt.claims', as_user, true);
  foreach part in array array['normal', 'strict', 'loose'] loop
    select got || part || ':' || coalesce(string_agg(photo_id || ':' || sure, ',' order by distance) || ' ' into got
    from find_my_photos_512(q, part);
  end loop;

  insert into search_access (value) values ('@school.ac.th');
  select got || 'listed:' || string_agg(photo_id || ':' || sure, ',' order by distance) || ' ' into got from find_my_photos_512(q);
  perform set_config('request.jwt.claims', replace(as_user, 'school.ac.th', 'gmail.com'), true);
  begin perform find_my_photos_512(q); got := got || 'other:allowed ';
  exception when insufficient_privilege then got := got || 'other:denied '; end;

  perform set_config('request.jwt.claims', as_user, true);
  perform not_me('t:b', 1.10, false);
  perform not_me('t:b', 1.10, false);
  got := got || 'feedback:' || (select count(*) from match_feedback where photo_id = 't:b');
  raise exception 'RESULT %', got;
end $$;
