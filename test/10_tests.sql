insert into auth.users values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002'),('00000000-0000-0000-0000-000000000009');
insert into profiles(user_id,login_id,display_name,role) values
 ('00000000-0000-0000-0000-00000000000a','admin','Admin','admin'),
 ('00000000-0000-0000-0000-000000000001','j1','J1','judge'),('00000000-0000-0000-0000-000000000002','j2','J2','judge');
create function public.t_as(u text) returns void language sql as $$ select set_config('app.uid','00000000-0000-0000-0000-00000000000'||u,false) $$;
create function public.t_fail(q text, label text) returns void language plpgsql as
$$ begin begin execute q; exception when others then raise notice 'PASS refused: % -> %', label, sqlerrm; return; end; raise exception 'FAIL allowed: %', label; end $$;
create function public.t_eq(a text,b text,label text) returns void language plpgsql as
$$ begin if a is distinct from b then raise exception 'FAIL %: got % want %',label,a,b; end if; raise notice 'PASS % = %',label,a; end $$;
grant execute on all functions in schema public to authenticated;

select t_as('a');
select admin_import_roster(
 (select jsonb_agg(jsonb_build_object('id',id,'row',split_part(id,'-',1),'num',split_part(id,'-',2)::int,'size','5x15','affiliation',af,'eligible',el,'reason','x','state',case id when 'H-07' then 'Assam' when 'H-08' then 'Assam' when 'H-09' then 'Bihar' else '' end)) from (values
  ('D-01','WT',true),('D-02','WT',true),('D-03','WT',true),('D-04','WT',true),('H-07','VS',true),('H-08','VS',true),('H-09','VS',true),
  ('V-01','TU',true),('V-02','TU',true),('V-03','TU',true),('V-13','GM',true),('F-01','SP',true),('FS-01','FS',false)) t(id,af,el)),
 '[{"stall":"D-01","name":"S1","affiliation":"WT","block":"A"},{"stall":"D-02","name":"S2","affiliation":"WT","block":"A"},
   {"stall":"D-03","name":"S3","affiliation":"WT","block":"B"},{"stall":"H-07","name":"Alpha1","affiliation":"VS","state":"Assam"},
   {"stall":"H-08","name":"Alpha2","affiliation":"VS","state":"Assam"},{"stall":"H-09","name":"Beta","affiliation":"VS","state":"Bihar"},
   {"stall":"V-01","name":"T1","affiliation":"TU"},{"stall":"V-02","name":"T2","affiliation":"TU"},{"stall":"V-03","name":"T3","affiliation":"TU"},
   {"stall":"V-13","name":"HAMKRAI","affiliation":"GM","block":"Manu"},{"stall":"V-13","name":"LASI","affiliation":"GM","block":"Manu"},
   {"stall":"F-01","name":"JABA","affiliation":"SP","block":"J"}]');
select t_fail($$select admin_theme('WT','FS-01','x')$$,'FS stall as theme');
select admin_theme('WT','D-04','test source');
select t_fail($$select admin_theme('GM','D-04','x')$$,'same stall theme for two districts');
select t_fail($$select admin_settings('{"roster_locked":true}')$$,'roster lock with 1 of 8 themes');
select admin_assign((select jsonb_agg(jsonb_build_object('judge','00000000-0000-0000-0000-00000000000'||j,'stall',id,'seq',0)) from stalls, unnest(array['1','2']) j where eligible));

-- helper: every required key gets common total t, presentation all p
create function t_score(sid text, t int, p int, tt jsonb default null, idem uuid default gen_random_uuid()) returns jsonb language sql as $$
 select submit_stall(idem, sid,
  (select jsonb_agg(jsonb_build_object('key',k,'origin','SHG-made','c',
     (select jsonb_agg(v/4 + (g<=v%4)::int order by g) from generate_series(1,4) g))) from required_keys(sid) k, lateral (select coalesce((tt->>(select name from shgs where id::text=k))::int,t) v) q),
  jsonb_build_array(p,p,p,p,p)) $$;
grant execute on function t_score to authenticated;

set role authenticated;
select t_as('1');
select t_score('D-01',34,7,null,'11111111-1111-1111-1111-111111111111');
select t_eq(t_score('D-01',34,7,null,'11111111-1111-1111-1111-111111111111')->>'status','already','retry with same ID not doubled');
select t_fail($$select t_score('D-01',30,7)$$,'second submission of same stall');
select t_fail($$select t_score('FS-01',30,7)$$,'excluded FS stall');
select t_fail($$select submit_stall(gen_random_uuid(),'D-02','[]','[1,1,1,1,1]')$$,'blank common section');
select t_fail($$select submit_stall(gen_random_uuid(),'D-02',(select jsonb_agg(jsonb_build_object('key',k,'origin','SHG-made','c','[1,1,1,11]'::jsonb)) from required_keys('D-02') k),'[1,1,1,1,1]')$$,'mark 11');
select t_fail($$select submit_stall(gen_random_uuid(),'D-02',(select jsonb_agg(jsonb_build_object('key',k,'origin','SHG-made','c','[1,1,1,1.5]'::jsonb)) from required_keys('D-02') k),'[1,1,1,1,1]')$$,'non-integer mark');
select t_fail($$select submit_stall(gen_random_uuid(),'D-02',(select jsonb_agg(jsonb_build_object('key',k,'origin','SHG-made','c','[1,1,1,null]'::jsonb)) from required_keys('D-02') k),'[1,1,1,1,1]')$$,'null mark');
select t_fail($$select submit_stall(gen_random_uuid(),'D-02',(select jsonb_agg(jsonb_build_object('key',k,'origin','Resale','c','[1,1,1,1]'::jsonb)) from required_keys('D-02') k),'[1,1,1,1,1]')$$,'resale without reason');
select t_fail($$select compute_results()$$,'judge reading results');
select t_fail($$select admin_backup()$$,'judge taking backup');
select t_fail($$insert into visits(judge,stall_id,idem,is_test) values (auth.uid(),'D-02',gen_random_uuid(),false)$$,'direct table insert');
select t_fail($$update common_scores set c='{10,10,10,10}'$$,'direct mark edit');
select t_score('D-02',32,7); select t_score('D-03',36,7); select t_score('D-04',38,7);
select t_score('H-07',39,9); select t_score('H-08',36,8); select t_score('H-09',37,6);
select t_score('V-01',40,10); select t_score('V-02',30,5); select t_score('V-03',20,4);
select t_score('V-13',0,3,'{"HAMKRAI":30,"LASI":20}'); select t_score('F-01',20,2);
select t_as('2');
select t_eq((select count(*)::text from visits),'0','judge 2 cannot see judge 1 submissions');
select t_eq((select count(*)::text from profiles),'1','judge sees only own profile');
select t_score('D-01',34,9); select t_score('D-02',32,7); select t_score('D-03',36,7); select t_score('D-04',38,7);
select t_score('H-07',39,9); select t_score('H-08',36,8); select t_score('H-09',37,6);
select t_score('V-01',40,10); select t_score('V-02',30,5); select t_score('V-03',20,4);
select t_score('V-13',0,3,'{"HAMKRAI":30,"LASI":20}'); select t_score('F-01',20,2);
select t_as('9'); select t_eq((select count(*)::text from stalls),'0','account with no profile sees nothing');
reset role;
select t_as('a');
select admin_launch(jsonb_build_object('district','WT','product',p,'launch_date','2026-12-20','evidence','e')) from unnest(array['a','b','c']) p;
select t_fail($$select admin_launch('{"district":"WT","product":" A "}')$$,'duplicate launch');
select admin_launch(jsonb_build_object('id',id,'verified',true)) from launches;
create temp table r as select compute_results() j;
create temp view x as select c.key cat, e from r, jsonb_each(r.j) c, jsonb_array_elements(c.value) e;
select t_eq(count(*)::text,'2','two visiting States ranked') from x where cat='state';
select t_eq(round((e->>'score')::numeric,2)::text,'41.00','district WT = theme stall 38 + 3 launches') from x where cat='district' and e->>'key'='WT';
select t_eq(round((e->>'score')::numeric,2)::text,'34.00','block A = its best scored SHG') from x where cat='block' and e->>'key'='WT/A';
select t_eq(round((e->>'score')::numeric,2)::text,'36.00','block B') from x where cat='block' and e->>'key'='WT/B';
select t_eq(round((e->>'score')::numeric,2)::text,'37.50','State Assam') from x where cat='state' and e->>'key'='Assam';
select t_eq(e->>'recipient' || ' rank ' || (e->>'rank'),'Alpha1 rank 1','State recipient') from x where cat='state' and e->>'key'='Assam';
select t_eq(string_agg(e->>'entity',',' order by (e->>'rank')::int),'T1,T2,T3','TULM ranking') from x where cat='tulm';
select t_eq(count(*)::text,'0','no TU in rural SHG list') from x where cat='shg' and e->>'district'='TU';
select t_eq(round((e->>'score')::numeric,2)::text,'30.00','shared stall V-13: block takes the best SHG (30,20)') from x where cat='block' and e->>'key'='GM/Manu';
select t_eq(round((e->>'score')::numeric,2)::text,'40.00','presentation is separate from common (two judges 7 and 9)') from x where cat='stall' and e->>'key'='D-01';
select t_eq(e->>'recipient'||' '||(e->>'stall'),'HAMKRAI V-13','block winner SHG') from x where cat='block' and e->>'key'='GM/Manu';
select t_eq(string_agg(e->>'key',',' order by e->>'key'),'D-01,D-02,D-03,F-01,V-13','Best Stall: block stalls only, no theme, State or TULM') from x where cat='stall';
select t_eq(coalesce(e->>'score','N/A'),'N/A','district with no stalls is N/A') from x where cat='district' and e->>'key'='KH';
select t_eq(jsonb_array_length(admin_issues()->'discrepancy')::text,'0','no discrepancy below 3 marks');
select admin_launch(jsonb_build_object('district','WT','product',p,'launch_date','2026-12-20','evidence','e')) from unnest(array['d','e','f','g']) p;
select admin_launch(jsonb_build_object('id',id,'verified',true)) from launches;
select t_eq(x->>'bonus','5','launch bonus capped at 5') from jsonb_array_elements(compute_results()->'district') x where x->>'key'='WT';
select t_fail($$select admin_freeze('order 1')$$,'freeze while unlocked');
select t_fail($$select admin_reopen('00000000-0000-0000-0000-000000000001','D-01','')$$,'reopen without reason');
select admin_reopen('00000000-0000-0000-0000-000000000001','D-01','judge entry error');
select t_eq(x->>'received','1','reopened mark excluded until resubmitted') from jsonb_array_elements(compute_results()->'stalls') x where x->>'id'='D-01';
set role authenticated; select t_as('1');
select t_eq(t_score_r->>'version','2','resubmission is version 2') from (select submit_stall(gen_random_uuid(),'D-01',(select jsonb_agg(jsonb_build_object('key',k,'origin','SHG-made','c','[5,5,5,5]'::jsonb)) from required_keys('D-01') k),'[7,7,7,7,7]',1) t_score_r) q;
reset role; select t_as('a');
select t_eq((select count(*)::text from history where target='D-01'),'2','original preserved in history');
select t_eq((jsonb_array_length(admin_issues()->'discrepancy')>0)::text,'true','difference of 3 or more is flagged');
-- backup and restore
create temp table bk as select admin_backup() j;
delete from visits;
select t_eq((admin_restore((select j from bk))->>'visits'),'24','restore from backup');
select t_eq((admin_purge_test()->>'visits'),'24','test-mode rows can be purged');
-- product nomination scoring, reopen and tie decision
select t_as('a');
select admin_nomination('{"district":"WT","slot":1,"product":"P1","photo_path":"x.jpg","stall_id":"D-01"}');
select admin_nomination('{"district":"WT","slot":2,"product":"P2","photo_path":"y.jpg"}');
set role authenticated; select t_as('1');
select t_eq(submit_product(gen_random_uuid(),'WT-1','[8,8,8,8,8]')->>'status','saved','product score saved');
select t_eq(submit_product(gen_random_uuid(),'WT-2','[8,8,8,8,8]')->>'status','saved','second product saved');
select t_fail($$select submit_product(gen_random_uuid(),'WT-1','[1,1,1,1,1]')$$,'second score for same product');
reset role; select t_as('a'); select admin_reopen('00000000-0000-0000-0000-000000000001','WT-1','correction');
set role authenticated; select t_as('1');
select t_eq(submit_product(gen_random_uuid(),'WT-1','[8,8,8,8,8]',1)->>'version','2','reopened product resubmitted');
reset role; select t_as('a');
select t_eq(count(*)::text,'2','equal products show as a tie') from jsonb_array_elements(compute_results()->'product') e where (e->>'tie')::boolean;
select admin_tie('product','["WT-2","WT-1"]','committee note');
select t_eq(e->>'key','WT-2','tie decision orders the winner') from jsonb_array_elements(compute_results()->'product') e where e->>'rank'='1';
-- two stalls joined as one theme unit (D-04 is the WT theme stall)
select t_as('a');
insert into stalls(id,row_code,num,size,affiliation,eligible,reason) values ('D-09','D',9,'5x15','WT',true,'');
select t_fail($$select admin_pair('D-01','D-09','x')$$,'pairing with a stall that is not a theme stall');
select admin_pair('D-04','D-09','test');

select t_eq((select count(*)::text from jsonb_array_elements(compute_results()->'stall') e where e->>'key'='D-09'),'0','partner stall not ranked separately');
select t_fail($$select admin_stall('D-09','{"eligible":true}','x')$$,'partner stall made eligible on its own');
select admin_pair('','D-09','test');
select t_eq((select (unit_of is null)::text from stalls where id='D-09'),'true','pair can be separated');

-- remarks
select admin_assign('[{"judge":"00000000-0000-0000-0000-000000000001","stall":"D-04","seq":0}]');
set role authenticated; select t_as('1');
select t_eq(submit_stall(gen_random_uuid(),'D-04','[{"key":"THEME","c":[5,5,5,5],"origin":"SHG-made"}]','[5,5,5,5,5]',0,'  Good display ')->>'status','saved','stall with remarks');
select t_eq((select remarks from visits where stall_id='D-04' and judge=auth.uid()),'Good display','remarks stored');
reset role;
