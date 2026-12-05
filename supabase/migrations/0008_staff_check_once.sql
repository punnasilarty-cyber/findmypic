-- is_staff() ran once per row, so listing the library passed the 8 s statement timeout once it grew.
-- Inside a sub-select it runs once per request. Who may read or change rows is unchanged.
alter policy photos_staff on public.photos using ((select public.is_staff()));
alter policy faces_staff on public.faces using ((select public.is_staff()));
