-- SARAS Award Desk: schema, access rules and scoring RPCs
create table public.profiles(
  user_id uuid primary key references auth.users(id) on delete cascade,
  login_id text unique not null, display_name text not null,
  role text not null check (role in ('admin','judge')),
  panel text not null default '', active boolean not null default true);

create table public.settings(
  id int primary key default 1 check (id=1),
  event text not null default 'SARAS21-2026',
  roster_version int not null default 1,
  roster_locked boolean not null default false,
  assignments_locked boolean not null default false,
  scoring_open boolean not null default true,
  test_mode boolean not null default true,
  theme_exception text not null default '',
  tulm_extra_approved boolean not null default false,
  calibration jsonb not null default '[]');
insert into public.settings default values;

create table public.stalls(
  id text primary key, row_code text not null, num int not null, size text not null default '',
  affiliation text not null check (affiliation in ('WT','GM','ST','NT','DH','KH','UN','SP','TU','VS','X','VAC','VERIFY','FS')),
  state text not null default '', eligible boolean not null default false, reason text not null default '',
  is_theme boolean not null default false, theme_district text, theme_block text,
  theme_source text, theme_verified_by uuid, theme_verified_at timestamptz);
create unique index one_theme_per_district on public.stalls(theme_district) where is_theme;

create table public.shgs(
  id bigint generated always as identity primary key, name text not null,
  affiliation text not null, block text not null default '', state text not null default '',
  unique (name, affiliation, block, state));
create table public.stall_shgs(
  stall_id text references public.stalls on delete cascade,
  shg_id bigint references public.shgs on delete cascade,
  products text not null default '', primary key (stall_id, shg_id));

create table public.nominations(
  id text primary key, district text not null check (district in ('WT','GM','ST','NT','DH','KH','UN','SP')),
  slot int not null check (slot between 1 and 3),
  product text not null, shg_name text not null default '', block text not null default '',
  stall_id text references public.stalls, unique_text text not null default '',
  official text not null default '', photo_path text, unique (district, slot));

create table public.launches(
  id bigint generated always as identity primary key, district text not null,
  product text not null, launch_date date, evidence text not null default '',
  verified boolean not null default false, verified_by uuid, verified_at timestamptz);
create unique index one_launch_per_product on public.launches(district, lower(btrim(product)));

create table public.assignments(
  judge uuid references public.profiles on delete cascade, stall_id text references public.stalls on delete cascade,
  seq int not null default 0, primary key (judge, stall_id));

create table public.visits(
  id uuid primary key default gen_random_uuid(), judge uuid not null references public.profiles,
  stall_id text not null references public.stalls, idem uuid not null unique,
  p int[], -- five presentation marks
  version int not null default 1, reopened boolean not null default false,
  is_test boolean not null, submitted_at timestamptz not null default now(),
  unique (judge, stall_id));
create table public.common_scores(
  visit_id uuid references public.visits on delete cascade,
  shg_key text not null,  -- shg id, or 'THEME'
  c int[] not null, origin text not null check (origin in ('SHG-made','Resale','Mixed','Pending')),
  origin_reason text not null default '', primary key (visit_id, shg_key));
create table public.product_evals(
  judge uuid not null references public.profiles, nomination_id text not null references public.nominations,
  idem uuid not null unique, m int[] not null, version int not null default 1,
  reopened boolean not null default false, is_test boolean not null,
  submitted_at timestamptz not null default now(), primary key (judge, nomination_id));
create table public.history(
  id bigint generated always as identity primary key, at timestamptz not null default now(),
  judge uuid, target text, version int, reason text, payload jsonb not null);
create table public.skips(
  judge uuid references public.profiles on delete cascade, stall_id text references public.stalls on delete cascade,
  reason text not null, at timestamptz not null default now(), primary key (judge, stall_id));
create table public.tie_decisions(
  category text not null, entry_key text not null, position int not null, reason text not null,
  by_user uuid, at timestamptz not null default now(), primary key (category, entry_key));
create table public.snapshots(
  id bigint generated always as identity primary key, at timestamptz not null default now(),
  by_user uuid, approval_note text not null, data jsonb not null);
create table public.audit(
  id bigint generated always as identity primary key, at timestamptz not null default now(),
  actor uuid, action text not null, detail jsonb not null default '{}');

---------------------------------------------------------------- helpers
create function public.is_admin() returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from profiles where user_id=auth.uid() and role='admin' and active) $$;
create function public.is_member() returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from profiles where user_id=auth.uid() and active) $$;
create function public._admin() returns void language plpgsql security definer set search_path=public as
$$ begin if not is_admin() then raise exception 'Admin only' using errcode='42501'; end if; end $$;
create function public._log(a text, d jsonb) returns void language sql security definer set search_path=public as
$$ insert into audit(actor,action,detail) values (auth.uid(),a,d) $$;
create function public._marks(j jsonb, n int) returns int[] language plpgsql immutable as
$$ declare r int[]:='{}'; e jsonb; begin
  if j is null or jsonb_typeof(j)<>'array' or jsonb_array_length(j)<>n then raise exception 'All % marks are required', n; end if;
  for e in select * from jsonb_array_elements(j) loop
    if jsonb_typeof(e)<>'number' or (e#>>'{}') !~ '^(10|[0-9])$' then raise exception 'Each mark must be a whole number from 0 to 10'; end if;
    r := r || (e#>>'{}')::int;
  end loop; return r; end $$;
-- the entries a judge must score at a stall
create function public.required_keys(sid text) returns setof text language sql stable security definer set search_path=public as
$$ select 'THEME' from stalls where id=sid and is_theme
   union all select ss.shg_id::text from stall_shgs ss join stalls s on s.id=ss.stall_id where ss.stall_id=sid and not s.is_theme $$;

---------------------------------------------------------------- row level security (no direct writes at all)
do $$ declare t text; begin
  foreach t in array array['profiles','settings','stalls','shgs','stall_shgs','nominations','launches','assignments','visits','common_scores','product_evals','history','skips','tie_decisions','snapshots','audit'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy admin_read on public.%I for select to authenticated using (public.is_admin())', t);
  end loop;
  foreach t in array array['settings','stalls','shgs','stall_shgs','nominations','launches'] loop
    execute format('create policy member_read on public.%I for select to authenticated using (public.is_member())', t);
  end loop;
end $$;
create policy own on public.profiles for select to authenticated using (user_id=auth.uid());
create policy own on public.assignments for select to authenticated using (judge=auth.uid() and public.is_member());
create policy own on public.visits for select to authenticated using (judge=auth.uid() and public.is_member());
create policy own on public.common_scores for select to authenticated using
  (public.is_member() and exists(select 1 from public.visits v where v.id=visit_id and v.judge=auth.uid()));
create policy own on public.product_evals for select to authenticated using (judge=auth.uid() and public.is_member());
create policy own on public.skips for select to authenticated using (judge=auth.uid() and public.is_member());

---------------------------------------------------------------- judge actions
create function public.submit_stall(p_idem uuid, p_stall text, p_common jsonb, p_pres jsonb, p_base_version int default 0)
returns jsonb language plpgsql security definer set search_path=public as
$$ declare s stalls; st settings; v visits; e jsonb; keys text[]; got text[]; pres int[]; ver int; vid uuid; begin
  if not is_member() then raise exception 'Not signed in' using errcode='42501'; end if;
  select * into v from visits where idem=p_idem and judge=auth.uid();
  if found then return jsonb_build_object('status','already','version',v.version); end if;
  select * into st from settings;
  if not st.scoring_open then raise exception 'Scoring is closed'; end if;
  if not exists(select 1 from assignments where judge=auth.uid() and stall_id=p_stall) then
    raise exception 'This stall is not assigned to you' using errcode='42501'; end if;
  select * into s from stalls where id=p_stall;
  if not s.eligible then raise exception 'Stall is excluded: %', s.reason using errcode='42501'; end if;
  select coalesce(array_agg(k order by k),'{}') into keys from required_keys(p_stall) k;
  if cardinality(keys)=0 then raise exception 'No SHG is mapped to this stall. Ask admin.'; end if;
  select coalesce(array_agg(x->>'key' order by x->>'key'),'{}') into got from jsonb_array_elements(p_common) x;
  if got is distinct from keys then raise exception 'The SHG list for this stall changed or is incomplete. Reopen the stall.'; end if;
  pres := _marks(p_pres,5);
  select * into v from visits where judge=auth.uid() and stall_id=p_stall for update;
  if found then
    if not v.reopened then raise exception 'Already submitted. Ask admin to reopen.' using errcode='23505'; end if;
    if p_base_version<>v.version then raise exception 'Version conflict: reload this stall'; end if;
    insert into history(judge,target,version,reason,payload) values (v.judge,v.stall_id,v.version,'resubmitted',
      jsonb_build_object('presentation',v.p,'common',(select jsonb_agg(to_jsonb(c)) from common_scores c where c.visit_id=v.id),'submitted_at',v.submitted_at));
    ver := v.version+1; vid := v.id;
    update visits set p=pres, version=ver, reopened=false, idem=p_idem, is_test=st.test_mode, submitted_at=now() where id=vid;
    delete from common_scores where visit_id=vid;
  else
    insert into visits(judge,stall_id,idem,p,is_test) values (auth.uid(),p_stall,p_idem,pres,st.test_mode) returning id into vid; ver:=1;
  end if;
  for e in select * from jsonb_array_elements(p_common) loop
    if coalesce(e->>'origin','') <> 'SHG-made' and btrim(coalesce(e->>'reason',''))='' then
      raise exception 'Give a reason for the product origin choice'; end if;
    insert into common_scores values (vid, e->>'key', _marks(e->'c',4), e->>'origin', coalesce(e->>'reason',''));
  end loop;
  delete from skips where judge=auth.uid() and stall_id=p_stall;
  perform _log('submit_stall', jsonb_build_object('stall',p_stall,'version',ver));
  return jsonb_build_object('status','saved','version',ver);
end $$;

create function public.submit_product(p_idem uuid, p_nom text, p_marks jsonb, p_base_version int default 0)
returns jsonb language plpgsql security definer set search_path=public as
$$ declare st settings; r product_evals; m int[]; ver int:=1; begin
  if not exists(select 1 from profiles where user_id=auth.uid() and active and role='judge') then raise exception 'Judges only' using errcode='42501'; end if;
  select * into r from product_evals where idem=p_idem and judge=auth.uid();
  if found then return jsonb_build_object('status','already','version',r.version); end if;
  select * into st from settings;
  if not st.scoring_open then raise exception 'Scoring is closed'; end if;
  if not exists(select 1 from nominations where id=p_nom and photo_path is not null) then raise exception 'Nomination unknown or photo missing'; end if;
  m := _marks(p_marks,5);
  select * into r from product_evals where judge=auth.uid() and nomination_id=p_nom for update;
  if found then
    if not r.reopened then raise exception 'Already submitted. Ask admin to reopen.' using errcode='23505'; end if;
    if p_base_version<>r.version then raise exception 'Version conflict: reload this product'; end if;
    insert into history(judge,target,version,reason,payload) values (r.judge,r.nomination_id,r.version,'resubmitted',to_jsonb(r));
    ver := r.version+1;
    update product_evals set m=submit_product.m, version=ver, reopened=false, idem=p_idem, is_test=st.test_mode, submitted_at=now()
      where judge=r.judge and nomination_id=p_nom;
  else
    insert into product_evals(judge,nomination_id,idem,m,is_test) values (auth.uid(),p_nom,p_idem,m,st.test_mode);
  end if;
  perform _log('submit_product', jsonb_build_object('nomination',p_nom,'version',ver));
  return jsonb_build_object('status','saved','version',ver);
end $$;

create function public.skip_stall(p_stall text, p_reason text) returns void language plpgsql security definer set search_path=public as
$$ begin
  if not is_member() or not exists(select 1 from assignments where judge=auth.uid() and stall_id=p_stall) then raise exception 'Not assigned' using errcode='42501'; end if;
  if btrim(p_reason)='' then delete from skips where judge=auth.uid() and stall_id=p_stall; return; end if;
  insert into skips(judge,stall_id,reason) values (auth.uid(),p_stall,p_reason)
  on conflict (judge,stall_id) do update set reason=excluded.reason, at=now();
end $$;
