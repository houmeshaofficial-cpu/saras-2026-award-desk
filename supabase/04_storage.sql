-- Private photo bucket: signed-in members read, admin writes.
insert into storage.buckets(id,name,public,file_size_limit) values ('photos','photos',false,10485760) on conflict (id) do nothing;
create policy photos_read on storage.objects for select to authenticated using (bucket_id='photos' and public.is_member());
create policy photos_add on storage.objects for insert to authenticated with check (bucket_id='photos' and public.is_admin());
create policy photos_upd on storage.objects for update to authenticated using (bucket_id='photos' and public.is_admin());
