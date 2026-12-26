-- Committee decision at the ground, 24 Dec 2026: one stall per block, and the district theme stall for the district award only.
-- District = theme stall. Block = its best scored SHG. Best SHG and Best Stall = among the block stalls only.
-- A stall is complete with the judges who marked it.
do $m$ declare f text; r text[];
  a text[] := array[
  ['coalesce(need.n,0)>0 and coalesce(got.n,0)=need.n complete','coalesce(got.n,0)>0 complete'],
  ['coalesce(need.n,0) expected,','greatest(coalesce(got.n,0),1) expected,'],
  ['left join st on st.affiliation=d.code left join lb','left join st on st.affiliation=d.code and st.is_theme left join lb'],
  ['st.id, avg(ss.score) score, bool_and(st.complete)','st.id, max(ss.score) score, bool_and(st.complete)'],
  ['b.block, avg(bs.score) score,','b.block, max(bs.score) score,'],
  ['''entity'',block,''district'',district,''block'',block,','''entity'',block,''district'',district,''block'',block,
        ''recipient'',(select string_agg(distinct h.name,'' / '') from ss join shgs h on h.id::text=ss.shg_key join st on st.id=ss.stall_id and not st.is_theme where h.affiliation=block.district and h.block=block.block and ss.score=block.score),
        ''stall'',(select string_agg(distinct st.id,'', '') from ss join shgs h on h.id::text=ss.shg_key join st on st.id=ss.stall_id and not st.is_theme where h.affiliation=block.district and h.block=block.block and ss.score=block.score),'],
  ['''pending'',case when complete then 0 else 1 end,''max'',50)) from st)','''pending'',case when complete then 0 else 1 end,''max'',50)) from st where not is_theme and affiliation in (select code from d))'],
  ['''pending'',greatest(0,expected-received)','''pending'',case when received>0 then 0 else 1 end']];
  b text[] := array[
  ['from visits v join common_scores c on c.visit_id=v.id, unnest(c.c)','from visits v join stalls z on z.id=v.stall_id and z.eligible join common_scores c on c.visit_id=v.id, unnest(c.c)'],
  ['from visits v, unnest(v.p)','from visits v join stalls z on z.id=v.stall_id and z.eligible, unnest(v.p)'],
  ['where c.origin<>''SHG-made''','where c.origin<>''SHG-made'' and exists(select 1 from stalls z where z.id=v.stall_id and z.eligible)']];
begin
  f := pg_get_functiondef('public.compute_results()'::regprocedure);
  foreach r slice 1 in array a loop if position(r[1] in f)=0 then raise exception 'not found: %', r[1]; end if; f := replace(f,r[1],r[2]); end loop; execute f;
  f := pg_get_functiondef('public.admin_issues()'::regprocedure);
  foreach r slice 1 in array b loop if position(r[1] in f)=0 then raise exception 'not found: %', r[1]; end if; f := replace(f,r[1],r[2]); end loop; execute f;
end $m$;
