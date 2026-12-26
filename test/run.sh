set -e
B=/usr/lib/postgresql/16/bin; D=/tmp/pgsaras
if [ ! -d $D ]; then mkdir -p $D; chown postgres $D; su postgres -c "$B/initdb -D $D/data >/dev/null"; su postgres -c "$B/pg_ctl -D $D/data -o '-k $D -c listen_addresses=' -l $D/log start >/dev/null"; fi
P="psql -q -v ON_ERROR_STOP=1 -h $D -U postgres"
$P -c 'drop database if exists s' -c 'drop role if exists anon' -c 'drop role if exists authenticated' >/dev/null; $P -c 'create database s'
for f in test/00_stub.sql supabase/01_schema.sql supabase/02_admin.sql supabase/03_results.sql supabase/07_nomination_form.sql supabase/08_theme_pair.sql supabase/09_remarks.sql supabase/10_safe_update.sql supabase/11_final_list_rules.sql supabase/12_district_rule.sql; do $P -d s -f $f >/dev/null; done
echo schema ok
[ -n "$NOTEST" ] || $P -d s -f test/10_tests.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* //; s/^NOTICE:  //'
