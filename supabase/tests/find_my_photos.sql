-- Run in the SQL editor; rolls back. Expect a, b sure (0.19); side maybe (0.41, found only by the
-- second pass); stranger and hid absent; anon sees 0 rows in every table.
begin;
create temp table v(k text, e extensions.vector(128)) on commit drop;
insert into v select k, ('[' || x || ',0' || repeat(',0', 126) || ']')::extensions.vector
  from (values ('a',0.38),('b',0.38),('side',0.6),('stranger',3.0),('hid',0.1)) t(k,x);
insert into photos(id,name,thumb_path,hidden) select 'test:'||k, k, 'x.jpg', k='hid' from v;
insert into faces(photo_id,embedding,box) select 'test:'||k, e, '{0,0,0.1,0.1}' from v;
set local role anon;
select (select count(*) from photos) anon_photos, (select count(*) from faces) anon_faces;
select photo_id, round(distance::numeric,3) d, sure from find_my_photos(('[0' || repeat(',0',127) || ']')::extensions.vector);
rollback;
