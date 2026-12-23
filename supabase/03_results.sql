-- Calculation engine. Unrounded numeric arithmetic; only the screen rounds to 2 decimals.
create function public._sum(a int[]) returns int language sql immutable as $$ select sum(x)::int from unnest(a) x $$;

create function public._rank(cat text, rows jsonb) returns jsonb language sql stable security definer set search_path=public as
$$ with r as (
     select x, round((x->>'score')::numeric,9) s, t.position tp
     from jsonb_array_elements(coalesce(rows,'[]')) x
     left join tie_decisions t on t.category=cat and t.entry_key=x->>'key'),
   k as (select x, s, tp,
     case when s is null then null else rank() over (order by s desc nulls last, coalesce(tp,9999)) end rnk,
     count(*) over (partition by s, coalesce(tp,9999)) same from r)
   select coalesce(jsonb_agg(x || jsonb_build_object('rank',rnk,'tie', s is not null and same>1, 'tieDecided', tp is not null)
          order by rnk nulls last, x->>'key'),'[]') from k $$;

create function public.compute_results() returns jsonb language plpgsql stable security definer set search_path=public as
$$ declare out jsonb; begin
  perform _admin();
  with
  cs as ( -- every counted common mark: assigned, active judge, not reopened
    select v.stall_id, c.shg_key, v.judge, _sum(c.c) total
    from visits v join common_scores c on c.visit_id=v.id
    join assignments a on a.judge=v.judge and a.stall_id=v.stall_id
    join profiles p on p.user_id=v.judge and p.active
    where not v.reopened and c.shg_key in (select required_keys(v.stall_id))),
  ss as (select stall_id, shg_key, avg(total) score from cs group by 1,2),
  need as (select a.stall_id, count(*) n from assignments a join profiles p on p.user_id=a.judge and p.active join stalls s on s.id=a.stall_id and s.eligible group by 1),
  got as (select v.stall_id, count(*) n from visits v join assignments a on a.judge=v.judge and a.stall_id=v.stall_id
          join profiles p on p.user_id=v.judge and p.active
          where not v.reopened and not exists(select required_keys(v.stall_id) except select shg_key from common_scores where visit_id=v.id)
          group by 1),
  st as (
    select s.*, coalesce(need.n,0) expected, coalesce(got.n,0) received,
      coalesce(need.n,0)>0 and coalesce(got.n,0)=need.n complete,
      (select avg(score) from ss where ss.stall_id=s.id) common,
      (select avg(_sum(v.p)) from visits v join assignments a on a.judge=v.judge and a.stall_id=v.stall_id
         join profiles p on p.user_id=v.judge and p.active where v.stall_id=s.id and not v.reopened) pres,
      (select string_agg(h.name,', ' order by h.name) from stall_shgs x join shgs h on h.id=x.shg_id where x.stall_id=s.id) shg_names
    from stalls s left join need on need.stall_id=s.id left join got on got.stall_id=s.id
    where s.eligible),
  d(code) as (values ('WT'),('GM'),('ST'),('NT'),('DH'),('KH'),('UN'),('SP')),
  lb as (select district, least(5,count(distinct lower(btrim(product)))) bonus from launches where verified group by 1),
  district as (
    select d.code, avg(st.common) base, coalesce(max(lb.bonus),0) bonus,
      count(st.id) n, count(st.common) scored, count(st.id) filter (where not st.complete) pending
    from d left join st on st.affiliation=d.code left join lb on lb.district=d.code group by d.code),
  blocks as (
    select distinct affiliation district, block from shgs where affiliation in (select code from d) and block<>''),
  bs as ( -- one value per block per physical stall
    select h.affiliation district, h.block, st.id, avg(ss.score) score, bool_and(st.complete) complete
    from st join stall_shgs x on x.stall_id=st.id join shgs h on h.id=x.shg_id
    left join ss on ss.stall_id=st.id and ss.shg_key=x.shg_id::text
    where not st.is_theme and h.affiliation=st.affiliation group by 1,2,3
    union all
    select affiliation, theme_block, id, common, complete from st where is_theme and theme_block is not null),
  block as (
    select b.district, b.block, avg(bs.score) score, count(bs.id) n, count(bs.id) filter (where not bs.complete) pending
    from blocks b left join bs on bs.district=b.district and bs.block=b.block group by 1,2),
  shg as (
    select h.id, h.name, h.affiliation, h.block, h.state, avg(ss.score) score,
      string_agg(st.id,', ' order by st.id) stalls, count(*) filter (where not st.complete) pending,
      (array_agg(st.id order by ss.score desc nulls last, st.id))[1] best_stall
    from shgs h join stall_shgs x on x.shg_id=h.id join st on st.id=x.stall_id and not st.is_theme
    left join ss on ss.stall_id=st.id and ss.shg_key=h.id::text group by h.id),
  states as (
    select state, avg(common) score, count(*) n, count(*) filter (where not complete) pending
    from st where affiliation='VS' and state<>'' group by state),
  states2 as (
    select s.*, t.name shg, t.best_stall, t.score shg_score, t.ties
    from states s left join lateral (
      select name, best_stall, score, count(*) over (partition by score) ties from shg where shg.affiliation='VS' and shg.state=s.state
      order by score desc nulls last, name limit 1) t on true),
  prod as (
    select n.id, n.product, n.shg_name, n.district, n.block, n.stall_id,
      avg(_sum(e.m)) score, count(e.judge) received,
      (select count(*) from profiles where role='judge' and active) expected
    from nominations n left join product_evals e on e.nomination_id=n.id and not e.reopened
      and e.judge in (select user_id from profiles where role='judge' and active)
    group by n.id)
  select jsonb_build_object(
   'district', _rank('district',(select jsonb_agg(jsonb_build_object('key',code,'entity',code,'district',code,
        'score', base+bonus,'base',base,'bonus',bonus,'n',n,'scored',scored,'pending',pending,'max',45)) from district)),
   'block', _rank('block',(select jsonb_agg(jsonb_build_object('key',district||'/'||block,'entity',block,'district',district,'block',block,
        'score',score,'n',n,'pending',pending,'max',40)) from block)),
   'shg', _rank('shg',(select jsonb_agg(jsonb_build_object('key',id::text,'entity',name,'district',affiliation,'block',block,'stall',stalls,
        'score',score,'pending',pending,'max',40)) from shg where affiliation in (select code from d))),
   'state', _rank('state',(select jsonb_agg(jsonb_build_object('key',state,'entity',state,'recipient',shg,'stall',best_stall,
        'score',score,'n',n,'pending',pending,'recipientTie',coalesce(ties,0)>1,'max',40)) from states2)),
   'stall', _rank('stall',(select jsonb_agg(jsonb_build_object('key',id,'entity',id,'stall',id,'recipient',coalesce(shg_names, 'District theme exhibit'),
        'district',affiliation,'score',pres,'pending',case when complete then 0 else 1 end,'max',50)) from st)),
   'product', _rank('product',(select jsonb_agg(jsonb_build_object('key',id,'entity',product,'recipient',shg_name,'district',district,'block',block,
        'stall',stall_id,'score',score,'pending',greatest(0,expected-received),'max',50)) from prod)),
   'tulm', _rank('tulm',(select jsonb_agg(jsonb_build_object('key',id::text,'entity',name,'district','TU','stall',stalls,
        'score',score,'pending',pending,'max',40)) from shg where affiliation='TU')),
   'stalls', (select coalesce(jsonb_agg(jsonb_build_object('id',id,'affiliation',affiliation,'theme',is_theme,'shgs',shg_names,
        'common',common,'presentation',pres,'expected',expected,'received',received,'complete',complete) order by id),'[]') from st),
   'shgStall', (select coalesce(jsonb_agg(jsonb_build_object('stall',ss.stall_id,'shg',coalesce(h.name,'District theme exhibit'),'score',ss.score) order by ss.stall_id),'[]')
        from ss left join shgs h on h.id::text=ss.shg_key)
  ) into out;
  return out;
end $$;

create function public.admin_issues() returns jsonb language plpgsql stable security definer set search_path=public as
$$ declare out jsonb; begin
  perform _admin();
  with m as (
    select v.stall_id target, c.shg_key, i.n, i.val, v.judge from visits v join common_scores c on c.visit_id=v.id, unnest(c.c) with ordinality i(val,n)
    union all select v.stall_id, 'presentation', i.n, i.val, v.judge from visits v, unnest(v.p) with ordinality i(val,n)
    union all select e.nomination_id, 'product', i.n, i.val, e.judge from product_evals e, unnest(e.m) with ordinality i(val,n))
  select jsonb_build_object(
    'discrepancy', (select coalesce(jsonb_agg(jsonb_build_object('target',target,'part',shg_key,'criterion',n,'min',lo,'max',hi)),'[]')
        from (select target,shg_key,n,min(val) lo,max(val) hi from m group by 1,2,3 having max(val)-min(val)>=3) q),
    'origin', (select coalesce(jsonb_agg(jsonb_build_object('stall',v.stall_id,'shg',coalesce(h.name,c.shg_key),'origin',c.origin,'reason',c.origin_reason,'judge',p.display_name)),'[]')
        from common_scores c join visits v on v.id=c.visit_id join profiles p on p.user_id=v.judge left join shgs h on h.id::text=c.shg_key where c.origin<>'SHG-made'),
    'blocked', (select coalesce(jsonb_agg(jsonb_build_object('stall',s.id,'problem',
          case when s.affiliation='VERIFY' then 'Affiliation not verified'
               when s.affiliation='VS' and s.state='' then 'Visiting State name missing'
               when s.eligible and not exists(select required_keys(s.id)) then 'No SHG mapped'
               when s.eligible and not exists(select 1 from assignments where stall_id=s.id) then 'No judge assigned'
               else 'Block missing' end) order by s.id),'[]') from stalls s
        where s.affiliation='VERIFY' or (s.eligible and (not exists(select required_keys(s.id)) or (s.affiliation='VS' and s.state='')
          or not exists(select 1 from assignments where stall_id=s.id)
          or exists(select 1 from stall_shgs x join shgs h on h.id=x.shg_id where x.stall_id=s.id and h.block='' and h.affiliation not in ('TU','VS'))))),
    'reopened', (select count(*) from visits where reopened)+(select count(*) from product_evals where reopened),
    'testRows', (select count(*) from visits where is_test)+(select count(*) from product_evals where is_test)
  ) into out;
  return out;
end $$;

-- immutable final snapshot
create function public.admin_freeze(p_note text) returns bigint language plpgsql security definer set search_path=public as
$$ declare r jsonb; i jsonb; st settings; cat text; bad int; nid bigint; begin
  perform _admin(); select * into st from settings;
  if not (st.roster_locked and st.assignments_locked) then raise exception 'Lock the roster and assignments first'; end if;
  if st.test_mode then raise exception 'Switch off test mode first'; end if;
  if btrim(p_note)='' then raise exception 'Record the committee approval reference'; end if;
  r := compute_results(); i := admin_issues();
  if jsonb_array_length(i->'blocked')>0 then raise exception '% roster records still need attention', jsonb_array_length(i->'blocked'); end if;
  if (i->>'reopened')::int>0 or (i->>'testRows')::int>0 then raise exception 'Reopened or test submissions remain'; end if;
  select count(*) into bad from jsonb_array_elements(r->'stalls') x where not (x->>'complete')::boolean;
  if bad>0 then raise exception '% stalls have missing reviews', bad; end if;
  select count(*) into bad from jsonb_array_elements(r->'product') x where (x->>'pending')::int>0;
  if bad>0 or jsonb_array_length(r->'product')<>24 then raise exception 'Product assessment is incomplete (24 nominations, all judges)'; end if;
  foreach cat in array array['district','block','shg','state','stall','product','tulm'] loop
    select count(*) into bad from jsonb_array_elements(r->cat) x
      where (x->>'rank')::int<=3 and ((x->>'tie')::boolean or coalesce((x->>'recipientTie')::boolean,false));
    if bad>0 then raise exception 'Unresolved tie in %', cat; end if;
  end loop;
  insert into snapshots(by_user,approval_note,data) values (auth.uid(),p_note,
     jsonb_build_object('event',st.event,'rosterVersion',st.roster_version,'results',r,'tulmExtraApproved',st.tulm_extra_approved)) returning id into nid;
  perform _log('freeze', jsonb_build_object('snapshot',nid,'note',p_note));
  return nid;
end $$;

create function public.admin_backup() returns jsonb language plpgsql stable security definer set search_path=public as
$$ declare out jsonb:='{}'; t text; j jsonb; begin
  perform _admin();
  foreach t in array array['profiles','settings','stalls','shgs','stall_shgs','nominations','launches','assignments','visits','common_scores','product_evals','history','skips','tie_decisions','snapshots','audit'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)),''[]'') from %I x', t) into j; out := out || jsonb_build_object(t,j);
  end loop;
  return out || jsonb_build_object('takenAt',now());
end $$;

-- disaster recovery: puts back marks from a backup. Only adds missing rows, never overwrites. Judges are matched by login ID.
create function public.admin_restore(b jsonb) returns jsonb language plpgsql security definer set search_path=public as
$$ declare a int; c int; d int; begin
  perform _admin();
  create temp table jm on commit drop as
    select (o->>'user_id')::uuid old_id, p.user_id new_id from jsonb_array_elements(b->'profiles') o join profiles p on p.login_id=o->>'login_id';
  insert into visits
    select (jsonb_populate_record(null::visits, x || jsonb_build_object('judge',jm.new_id))).*
    from jsonb_array_elements(b->'visits') x join jm on jm.old_id=(x->>'judge')::uuid on conflict do nothing;
  get diagnostics a = row_count;
  insert into common_scores
    select (jsonb_populate_record(null::common_scores, x)).* from jsonb_array_elements(b->'common_scores') x
    where exists(select 1 from visits v where v.id=(x->>'visit_id')::uuid) on conflict do nothing;
  get diagnostics c = row_count;
  insert into product_evals
    select (jsonb_populate_record(null::product_evals, x || jsonb_build_object('judge',jm.new_id))).*
    from jsonb_array_elements(b->'product_evals') x join jm on jm.old_id=(x->>'judge')::uuid on conflict do nothing;
  get diagnostics d = row_count;
  perform _log('restore', jsonb_build_object('visits',a,'common',c,'products',d));
  return jsonb_build_object('visits',a,'common',c,'products',d);
end $$;

---------------------------------------------------------------- function permissions
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function public._log(text,jsonb) from authenticated;
revoke execute on function public._rank(text,jsonb) from authenticated;
