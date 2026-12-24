-- Supabase refuses an UPDATE without a WHERE clause from the web app.
do $m$ declare f text := pg_get_functiondef('public.admin_settings(jsonb,text)'::regprocedure); o text := 'calibration = coalesce(p->''calibration'', calibration);';
begin if position(o in f)=0 then raise exception 'text not found'; end if;
  execute replace(f,o,'calibration = coalesce(p->''calibration'', calibration) where id=1;'); end $m$;
