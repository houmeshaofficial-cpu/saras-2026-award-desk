-- Keeps the photo link given in the district nomination form.
alter table public.nominations add column if not exists photo_link text not null default '';
create or replace function public.admin_nomination(p jsonb) returns void language plpgsql security definer set search_path=public as
$$ begin
  perform _admin();
  if exists(select 1 from product_evals where nomination_id=(p->>'district')||'-'||(p->>'slot') and not is_test)
    then raise exception 'This nomination already has live marks and cannot be changed'; end if;
  insert into nominations(id,district,slot,product,shg_name,block,stall_id,unique_text,official,photo_path,photo_link) values
    ((p->>'district')||'-'||(p->>'slot'), p->>'district', (p->>'slot')::int, btrim(p->>'product'), coalesce(p->>'shg_name',''),
     coalesce(p->>'block',''), nullif(p->>'stall_id',''), coalesce(p->>'unique_text',''), coalesce(p->>'official',''), nullif(p->>'photo_path',''), coalesce(p->>'photo_link',''))
  on conflict (id) do update set product=excluded.product, shg_name=excluded.shg_name, block=excluded.block, stall_id=excluded.stall_id,
    unique_text=excluded.unique_text, official=excluded.official, photo_path=coalesce(excluded.photo_path,nominations.photo_path),
    photo_link=coalesce(nullif(excluded.photo_link,''),nominations.photo_link);
  perform _log('nomination', p);
end $$;
