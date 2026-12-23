-- One-time setup code (stored hashed). No client role can read or write this table.
create table public.app_setup(code_hash text primary key);
alter table public.app_setup enable row level security;
revoke all on public.app_setup from anon, authenticated;
alter table public.app_setup add column judges jsonb not null default '[]';
