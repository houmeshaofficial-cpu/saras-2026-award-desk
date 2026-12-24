-- Two physical stalls that are one theme exhibit are scored once, on the main stall.
alter table public.stalls add column if not exists unit_of text references public.stalls;
alter table public.stalls add constraint unit_partner_not_scored check (unit_of is null or (not eligible and not is_theme and unit_of<>id));
create or replace function public.admin_pair(p_main text, p_partner text, p_reason text) returns void language plpgsql security definer set search_path=public as
$$ declare m stalls; s stalls; begin
  perform _admin(); perform _unlocked();
  select * into s from stalls where id=p_partner;
  if not found then raise exception 'Unknown stall %', p_partner; end if;
  if exists(select 1 from visits where stall_id=p_partner) then raise exception 'Stall % already has marks', p_partner; end if;
  if coalesce(p_main,'')='' then
    update stalls set unit_of=null, eligible=exists(select 1 from stall_shgs where stall_id=p_partner), reason='' where id=p_partner and unit_of is not null;
  else
    select * into m from stalls where id=p_main;
    if m.id is null or not m.is_theme then raise exception 'The main stall must be a theme stall'; end if;
    if s.is_theme or s.affiliation<>m.affiliation then raise exception 'Stall % cannot be joined to %', p_partner, p_main; end if;
    update stalls set unit_of=p_main, eligible=false, reason='Theme stall, scored together with '||p_main where id=p_partner;
    delete from assignments where stall_id=p_partner;
    delete from skips where stall_id=p_partner;
  end if;
  perform _log('theme_pair', jsonb_build_object('main',p_main,'partner',p_partner,'why',p_reason));
end $$;
revoke execute on function public.admin_pair(text,text,text) from public, anon;
grant execute on function public.admin_pair(text,text,text) to authenticated;

create or replace function public.compute_results() returns jsonb language plpgsql stable security definer set search_path=public as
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
   'stall', _rank('stall',(select jsonb_agg(jsonb_build_object('key',id,'entity',id||coalesce((select ' + '||string_agg(u.id,' + ' order by u.id) from stalls u where u.unit_of=st.id),''),'stall',id,
        'recipient',case when is_theme then 'District theme exhibit' else shg_names end,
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

