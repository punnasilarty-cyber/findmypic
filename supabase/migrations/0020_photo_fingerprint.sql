-- A picture's fingerprint (library.js), so the same photo from Facebook and from Drive is kept once.
alter table public.photos add column fp text check (fp is null or char_length(fp) <= 80);
