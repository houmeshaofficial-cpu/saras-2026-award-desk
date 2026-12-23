-- Admin actions. Every one checks the caller and writes to the audit log. None can edit marks.
create function public._unlocked() returns void language plpgsql security definer set search_path=public as
$$ begin if (select roster_locked from settings) then raise exception 'Roster is locked. Unlock it first (audited).'; end if; end $$;

create function public.admin_settings(p jsonb, p_reason text default '') returns void language plpgsql security definer set search_path=public as
$$ declare st settings; n int; begin
  perform _admin(); select * into st from settings;
  if (p->>'roster_locked')::boolean and not st.roster_locked then
    select count(*) into n from stalls where is_theme;
    if n<>8 and btrim(coalesce(p->>'theme_exception',st.theme_exception))='' then
      raise exception 'Only % of 8 theme stalls are verified. Verify them or record an authorised exception.', n; end if;
  end if;
  if ((p->>'roster_locked')::boolean is false and st.roster_locked or (p->>'assignments_locked')::boolean is false and st.assignments_locked)
     and btrim(p_reason)='' then raise exception 'A reason is required to unlock'; end if;
  update settings set
    roster_version = roster_version + case when st.roster_locked and (p->>'roster_locked')::boolean is false then 1 else 0 end,
    roster_locked = coalesce((p->>'roster_locked')::boolean, roster_locked),
    assignments_locked = coalesce((p->>'assignments_locked')::boolean, assignments_locked),
    scoring_open = coalesce((p->>'scoring_open')::boolean, scoring_open),
    test_mode = coalesce((p->>'test_mode')::boolean, test_mode),
    theme_exception = coalesce(p->>'theme_exception', theme_exception),
    tulm_extra_approved = coalesce((p->>'tulm_extra_approved')::boolean, tulm_extra_approved),
    calibration = coalesce(p->'calibration', calibration);
  perform _log('settings', p || jsonb_build_object('why',p_reason));
end $$;

-- p_stalls: [{id,row,num,size,affiliation,eligible,reason}]  p_shgs: [{stall,name,affiliation,block,state,products}]
create function public.admin_import_roster(p_stalls jsonb, p_shgs jsonb) returns jsonb language plpgsql security definer set search_path=public as
$$ declare e jsonb; sid bigint; begin
  perform _admin(); perform _unlocked();
  for e in select * from jsonb_array_elements(p_stalls) loop
    insert into stalls(id,row_code,num,size,affiliation,eligible,reason,state) values
      (e->>'id', e->>'row', (e->>'num')::int, e->>'size', e->>'affiliation', (e->>'eligible')::boolean, coalesce(e->>'reason',''), coalesce(e->>'state',''))
    on conflict (id) do nothing;  -- never overwrite admin corrections
  end loop;
  for e in select * from jsonb_array_elements(p_shgs) loop
    continue when not exists(select 1 from stalls where id=e->>'stall');
    insert into shgs(name,affiliation,block,state) values (btrim(e->>'name'), e->>'affiliation', coalesce(e->>'block',''), coalesce(e->>'state',''))
      on conflict (name,affiliation,block,state) do update set name=excluded.name returning id into sid;
    insert into stall_shgs values (e->>'stall', sid, coalesce(e->>'products','')) on conflict do nothing;
  end loop;
  perform _log('import_roster', jsonb_build_object('stalls',jsonb_array_length(p_stalls),'shgs',jsonb_array_length(p_shgs)));
  return jsonb_build_object('stalls',(select count(*) from stalls),'shgs',(select count(*) from shgs));
end $$;

create function public.admin_stall(p_id text, p jsonb, p_reason text) returns void language plpgsql security definer set search_path=public as
$$ declare old stalls; begin
  perform _admin(); perform _unlocked(); select * into old from stalls where id=p_id;
  if not found then raise exception 'Unknown stall'; end if;
  update stalls set affiliation=coalesce(p->>'affiliation',affiliation), state=coalesce(p->>'state',state),
    eligible=coalesce((p->>'eligible')::boolean,eligible), reason=coalesce(p->>'reason',reason) where id=p_id;
  perform _log('stall_edit', jsonb_build_object('stall',p_id,'before',to_jsonb(old),'change',p,'why',p_reason));
end $$;

-- replace the SHG list of one stall
create function public.admin_stall_shgs(p_id text, p jsonb, p_reason text) returns void language plpgsql security definer set search_path=public as
$$ declare e jsonb; sid bigint; s stalls; begin
  perform _admin(); perform _unlocked(); select * into s from stalls where id=p_id;
  if not found then raise exception 'Unknown stall'; end if;
  perform _log('stall_shgs', jsonb_build_object('stall',p_id,'before',(select jsonb_agg(shg_id) from stall_shgs where stall_id=p_id),'after',p,'why',p_reason));
  delete from stall_shgs where stall_id=p_id;
  for e in select * from jsonb_array_elements(p) loop
    insert into shgs(name,affiliation,block,state) values (btrim(e->>'name'), s.affiliation, btrim(coalesce(e->>'block','')), s.state)
      on conflict (name,affiliation,block,state) do update set name=excluded.name returning id into sid;
    insert into stall_shgs values (p_id, sid, '') on conflict do nothing;
  end loop;
end $$;

create function public.admin_theme(p_district text, p_stall text, p_source text, p_block text default null) returns void language plpgsql security definer set search_path=public as
$$ declare s stalls; begin
  perform _admin(); perform _unlocked();
  update stalls set is_theme=false, theme_district=null, theme_block=null, theme_source=null, theme_verified_by=null, theme_verified_at=null,
    eligible = exists(select 1 from stall_shgs x where x.stall_id=stalls.id), reason = case when exists(select 1 from stall_shgs x where x.stall_id=stalls.id) then '' else 'Former theme stall: review eligibility' end where theme_district=p_district and id is distinct from p_stall;
  if coalesce(p_stall,'')<>'' then
    select * into s from stalls where id=p_stall;
    if not found then raise exception 'Unknown stall %', p_stall; end if;
    if s.is_theme and s.theme_district<>p_district then raise exception '% is already the % theme stall', p_stall, s.theme_district; end if;
    if s.affiliation in ('FS','X','TU','VS') or (s.affiliation in ('WT','GM','ST','NT','DH','KH','UN','SP') and s.affiliation<>p_district) then
      raise exception 'Stall % belongs to %, which conflicts with %', p_stall, s.affiliation, p_district; end if;
    if btrim(coalesce(p_source,''))='' then raise exception 'Record who confirmed this mapping'; end if;
    update stalls set is_theme=true, theme_district=p_district, theme_block=nullif(p_block,''), theme_source=p_source,
      theme_verified_by=auth.uid(), theme_verified_at=now(), affiliation=p_district, eligible=true, reason='' where id=p_stall;
  end if;
  perform _log('theme', jsonb_build_object('district',p_district,'stall',p_stall,'source',p_source));
end $$;

create function public.admin_nomination(p jsonb) returns void language plpgsql security definer set search_path=public as
$$ begin
  perform _admin();
  if exists(select 1 from product_evals where nomination_id=(p->>'district')||'-'||(p->>'slot') and not is_test)
    then raise exception 'This nomination already has live marks and cannot be changed'; end if;
  insert into nominations(id,district,slot,product,shg_name,block,stall_id,unique_text,official,photo_path) values
    ((p->>'district')||'-'||(p->>'slot'), p->>'district', (p->>'slot')::int, btrim(p->>'product'), coalesce(p->>'shg_name',''),
     coalesce(p->>'block',''), nullif(p->>'stall_id',''), coalesce(p->>'unique_text',''), coalesce(p->>'official',''), nullif(p->>'photo_path',''))
  on conflict (id) do update set product=excluded.product, shg_name=excluded.shg_name, block=excluded.block, stall_id=excluded.stall_id,
    unique_text=excluded.unique_text, official=excluded.official, photo_path=coalesce(excluded.photo_path,nominations.photo_path);
  perform _log('nomination', p);
end $$;

create function public.admin_launch(p jsonb) returns void language plpgsql security definer set search_path=public as
$$ begin
  perform _admin();
  if p ? 'delete' then delete from launches where id=(p->>'delete')::bigint;
  elsif p ? 'id' then
    if (p->>'verified')::boolean and exists(select 1 from launches where id=(p->>'id')::bigint and (launch_date is null or btrim(evidence)=''))
      then raise exception 'Launch date and evidence are needed before verifying'; end if;
    update launches set verified=(p->>'verified')::boolean, verified_by=auth.uid(), verified_at=now() where id=(p->>'id')::bigint;
  else insert into launches(district,product,launch_date,evidence) values (p->>'district', btrim(p->>'product'), nullif(p->>'launch_date','')::date, coalesce(p->>'evidence',''));
  end if;
  perform _log('launch', p);
end $$;

-- p: [{judge,stall,seq}] replaces all assignments
create function public.admin_assign(p jsonb) returns int language plpgsql security definer set search_path=public as
$$ declare n int; begin
  perform _admin();
  if (select assignments_locked from settings) then raise exception 'Assignments are locked'; end if;
  delete from assignments where true;
  insert into assignments select (x->>'judge')::uuid, x->>'stall', (x->>'seq')::int from jsonb_array_elements(p) x;
  get diagnostics n = row_count;
  perform _log('assign', jsonb_build_object('rows',n)); return n;
end $$;

create function public.admin_reopen(p_judge uuid, p_target text, p_reason text) returns void language plpgsql security definer set search_path=public as
$$ begin
  perform _admin();
  if btrim(p_reason)='' then raise exception 'A reason is required'; end if;
  update visits set reopened=true where judge=p_judge and stall_id=p_target;
  if not found then
    update product_evals set reopened=true where judge=p_judge and nomination_id=p_target;
    if not found then raise exception 'No submission found'; end if;
  end if;
  insert into history(judge,target,version,reason,payload) values (p_judge,p_target,0,p_reason,jsonb_build_object('reopened_by',auth.uid()));
  perform _log('reopen', jsonb_build_object('judge',p_judge,'target',p_target,'why',p_reason));
end $$;

create function public.admin_tie(p_category text, p_order jsonb, p_reason text) returns void language plpgsql security definer set search_path=public as
$$ begin
  perform _admin();
  if btrim(p_reason)='' then raise exception 'Record the committee decision'; end if;
  insert into tie_decisions(category,entry_key,position,reason,by_user)
    select p_category, value, ordinality, p_reason, auth.uid() from jsonb_array_elements_text(p_order) with ordinality
  on conflict (category,entry_key) do update set position=excluded.position, reason=excluded.reason, at=now(), by_user=excluded.by_user;
  perform _log('tie', jsonb_build_object('category',p_category,'order',p_order,'why',p_reason));
end $$;

-- removes only rows entered while test mode was on
create function public.admin_purge_test() returns jsonb language plpgsql security definer set search_path=public as
$$ declare a int; b int; begin
  perform _admin();
  delete from visits where is_test; get diagnostics a = row_count;
  delete from product_evals where is_test; get diagnostics b = row_count;
  delete from skips where true;
  perform _log('purge_test', jsonb_build_object('visits',a,'products',b));
  return jsonb_build_object('visits',a,'products',b);
end $$;
