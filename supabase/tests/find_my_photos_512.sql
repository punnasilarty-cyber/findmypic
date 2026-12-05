-- Run in the SQL editor. Rolls itself back (the final RAISE), so nothing stays behind.
-- Expected: RESULT t:a:0.320:true t:b:0.813:false   (c is a stranger, h is hidden)
do $$
declare r record; got text := '';
begin
  insert into photos (id, name, thumb_path) values ('t:a','a','a.jpg'), ('t:b','b','b.jpg'), ('t:c','c','c.jpg'), ('t:h','h','h.jpg');
  update photos set hidden = true where id = 't:h';
  insert into faces (photo_id, embedding512, box, model)
  select id, (array[c, sqrt(1 - c*c)]::real[] || array_fill(0::real, array[510]))::extensions.vector, array[0,0,1,1]::real[], 'arcface-w600k_mbf'
  from (values ('t:a', 0.8), ('t:b', 0.4), ('t:c', 0.1), ('t:h', 0.9)) v(id, c);
  for r in select * from find_my_photos_512((array[1::real] || array_fill(0::real, array[511]))::extensions.vector) loop
    got := got || r.photo_id || ':' || round(r.distance::numeric, 3) || ':' || r.sure || ' ';
  end loop;
  raise exception 'RESULT %', got;
end $$;
