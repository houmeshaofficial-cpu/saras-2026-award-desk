-- District total (80) = average of its blocks' scores (40) + district theme stall score (40). Blocks with no marks are left out of the average.
do $m$ declare f text := pg_get_functiondef('public.compute_results()'::regprocedure); r text[];
  a text[] := array[
  ['''score'', base+bonus,''base'',base,''bonus'',bonus,','''score'', base+(select avg(b.score) from block b where b.district=district.code),''base'',base,
        ''blockAvg'',(select avg(b.score) from block b where b.district=district.code),''blocks'',(select count(*) from block b where b.district=district.code),
        ''blocksScored'',(select count(b.score) from block b where b.district=district.code),'],
  ['''pending'',pending,''max'',45)','''pending'',pending+(select count(*) from block b where b.district=district.code and b.score is null),''max'',80)']];
begin
  foreach r slice 1 in array a loop if position(r[1] in f)=0 then raise exception 'not found: %', r[1]; end if; f := replace(f,r[1],r[2]); end loop; execute f;
end $m$;
