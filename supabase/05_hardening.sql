alter function public._marks(jsonb,int) set search_path=public;
alter function public._sum(int[]) set search_path=public;
revoke execute on function public._admin() from authenticated;
revoke execute on function public._unlocked() from authenticated;
revoke execute on function public.required_keys(text) from authenticated;
