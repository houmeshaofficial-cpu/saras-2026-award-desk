-- Optional written remarks from each judge, for every stall and every product.
alter table public.visits add column if not exists remarks text default '';
alter table public.product_evals add column if not exists remarks text default '';
do $m$ declare f text; r text[]; fix text[] := array[
  ['p_base_version integer DEFAULT 0)','p_base_version integer DEFAULT 0, p_remarks text DEFAULT ''''::text)'],
  ['update visits set p=pres,','update visits set p=pres, remarks=left(btrim(coalesce(p_remarks,'''')),1000),'],
  ['insert into visits(judge,stall_id,idem,p,is_test) values (auth.uid(),p_stall,p_idem,pres,st.test_mode)','insert into visits(judge,stall_id,idem,p,is_test,remarks) values (auth.uid(),p_stall,p_idem,pres,st.test_mode,left(btrim(coalesce(p_remarks,'''')),1000))'],
  ['jsonb_build_object(''presentation'',v.p,','jsonb_build_object(''remarks'',v.remarks,''presentation'',v.p,']];
  fix2 text[] := array[
  ['p_base_version integer DEFAULT 0)','p_base_version integer DEFAULT 0, p_remarks text DEFAULT ''''::text)'],
  ['update product_evals set m=nm,','update product_evals set m=nm, remarks=left(btrim(coalesce(p_remarks,'''')),1000),'],
  ['insert into product_evals(judge,nomination_id,idem,m,is_test) values (auth.uid(),p_nom,p_idem,nm,st.test_mode)','insert into product_evals(judge,nomination_id,idem,m,is_test,remarks) values (auth.uid(),p_nom,p_idem,nm,st.test_mode,left(btrim(coalesce(p_remarks,'''')),1000))']];
begin
  f := pg_get_functiondef('public.submit_stall(uuid,text,jsonb,jsonb,integer)'::regprocedure);
  foreach r slice 1 in array fix loop if position(r[1] in f)=0 then raise exception 'not found: %', r[1]; end if; f := replace(f,r[1],r[2]); end loop;
  drop function public.submit_stall(uuid,text,jsonb,jsonb,integer); execute f;
  f := pg_get_functiondef('public.submit_product(uuid,text,jsonb,integer)'::regprocedure);
  foreach r slice 1 in array fix2 loop if position(r[1] in f)=0 then raise exception 'not found: %', r[1]; end if; f := replace(f,r[1],r[2]); end loop;
  drop function public.submit_product(uuid,text,jsonb,integer); execute f;
end $m$;
revoke execute on function public.submit_stall(uuid,text,jsonb,jsonb,integer,text), public.submit_product(uuid,text,jsonb,integer,text) from public, anon;
grant execute on function public.submit_stall(uuid,text,jsonb,jsonb,integer,text), public.submit_product(uuid,text,jsonb,integer,text) to authenticated;
