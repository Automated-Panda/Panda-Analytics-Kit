-- @automatedpanda/stats v0.2: cookieless visitor, page and source counts. Portable Postgres (Neon,
-- Supabase, plain). Supabase apps ALSO run sql/supabase-lockdown.sql after this, in the same migration.
--
-- Idempotent: safe to run again, and safe over
--   - a fresh database;
--   - a v0.1 database: every table gains `site`, every existing row gets site '', and the v0.1
--     functions are dropped and replaced by the v0.2 ones;
--   - GT Vault's 0056 / Alongpad's 0021 + 0041 (the v0.1 shape), and MCA Vault's and LeadDrawer's
--     older names (daily_visits.hash, visit_counts), which are renamed in place first, keeping totals.
--
-- site: which site a row belongs to, so several sites can share one database and one set of tables.
-- '' is the default and means "the only site here": an app that never names a site behaves exactly
-- as v0.1 did. It is called `site`, not `source`, because "source" already means a traffic source
-- here (daily_source_counts). Lower case letters, digits, - and _, at most 40 characters.
--
--   daily_visits         one row per anonymous visitor per site per UTC day. visitor_hash is an HMAC of
--                        the IP address and user agent under a salt made from the app's secret and the
--                        day. The salt, IP and user agent are never stored. Pruned after 2 days.
--   daily_visit_counts   visitors per site per finished day. Numbers only, kept.
--   daily_page_counts    page views per site, day and path. A path is lower case, no query, no trailing
--                        slash; the check refuses anything else, so a query string can never land.
--   daily_source_counts  visitors per site, day and GA4 channel; a visitor's first visit of the day decides.
--
--   record_visit(day, hash, path, channel, site = '')  counts one visit, in one transaction. path may be null.
--   rollup_daily_visits(site = null)   totals finished days, prunes hashes older than 2 days. No
--                                      argument (or null) does every site; a site does only that one.
--   visitor_counts(from, to, site = '')                visitors per day in [from, to), today included.
--   page_counts(from, to, site = ''), source_counts(from, to, site = '')  totals over [from, to).

-- ---- older names (MCA Vault, LeadDrawer) -------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'daily_visits' and column_name = 'hash') then
    alter table public.daily_visits rename column hash to visitor_hash;
  end if;
  if to_regclass('public.visit_counts') is not null and to_regclass('public.daily_visit_counts') is null then
    alter table public.visit_counts rename to daily_visit_counts;
  end if;
end;
$$;

-- ---- tables ------------------------------------------------------------------------------
create table if not exists public.daily_visits (
  site text not null default '' check (site ~ '^[a-z0-9_-]{0,40}$'),
  day date not null,
  visitor_hash text not null check (visitor_hash ~ '^[0-9a-f]{64}$'),
  primary key (site, day, visitor_hash)
);

create table if not exists public.daily_visit_counts (
  site text not null default '' check (site ~ '^[a-z0-9_-]{0,40}$'),
  day date not null,
  visitors integer not null check (visitors >= 0),
  primary key (site, day)
);

create table if not exists public.daily_page_counts (
  site text not null default '' check (site ~ '^[a-z0-9_-]{0,40}$'),
  day date not null,
  path text not null check (char_length(path) <= 200 and path ~ '^/([a-z0-9_-]+(/[a-z0-9_-]+)*)?$'),
  views integer not null check (views >= 0),
  primary key (site, day, path)
);

create table if not exists public.daily_source_counts (
  site text not null default '' check (site ~ '^[a-z0-9_-]{0,40}$'),
  day date not null,
  channel text not null check (channel in (
    'Direct', 'Organic Search', 'Organic Social', 'Email', 'Paid Search', 'Paid Social', 'Referral', 'Unassigned'
  )),
  visitors integer not null check (visitors >= 0),
  primary key (site, day, channel)
);

-- ---- v0.1 -> v0.2: add `site` to tables made before it existed ---------------------------
-- Existing rows get site ''. The primary key is rebuilt with site in it; the old key is stricter,
-- so no existing row can clash. Tables that already have site (fresh, or a second run) are untouched.
do $$
declare
  t record;
  v_pkey text;
begin
  for t in
    select * from (values
      ('daily_visits', 'site, day, visitor_hash'),
      ('daily_visit_counts', 'site, day'),
      ('daily_page_counts', 'site, day, path'),
      ('daily_source_counts', 'site, day, channel')
    ) as x(name, key_columns)
  loop
    if not exists (select 1 from information_schema.columns
                   where table_schema = 'public' and table_name = t.name and column_name = 'site') then
      execute format('alter table public.%I add column site text not null default %L', t.name, '');
      execute format('alter table public.%I add constraint %I check (site ~ %L)',
                     t.name, t.name || '_site_check', '^[a-z0-9_-]{0,40}$');
    end if;

    if not exists (
      select 1
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
      where c.conrelid = format('public.%I', t.name)::regclass and c.contype = 'p' and a.attname = 'site'
    ) then
      v_pkey := null;
      select c.conname into v_pkey
      from pg_constraint c
      where c.conrelid = format('public.%I', t.name)::regclass and c.contype = 'p';
      if v_pkey is not null then
        execute format('alter table public.%I drop constraint %I', t.name, v_pkey);
      end if;
      execute format('alter table public.%I add primary key (%s)', t.name, t.key_columns);
    end if;
  end loop;
end;
$$;

-- ---- functions: drop the v0.1 signatures, so no call can be ambiguous --------------------
drop function if exists public.record_visit(date, text, text, text);
drop function if exists public.rollup_daily_visits();
drop function if exists public.visitor_counts(date, date);
drop function if exists public.page_counts(date, date);
drop function if exists public.source_counts(date, date);

-- ---- writing -----------------------------------------------------------------------------
-- Anybody can send a made-up visit, so a site's day stops taking new visitors at 50,000 (far more
-- than any of these sites sees) rather than filling the database. A visitor already counted that
-- day still adds page views.
create or replace function public.record_visit(
  p_day date, p_visitor_hash text, p_path text, p_channel text, p_site text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new bigint := 0;
begin
  if not exists (select 1 from public.daily_visits v
                 where v.site = p_site and v.day = p_day and v.visitor_hash = p_visitor_hash) then
    if (select count(*) from public.daily_visits v where v.site = p_site and v.day = p_day) >= 50000 then
      return;
    end if;
    insert into public.daily_visits (site, day, visitor_hash)
    values (p_site, p_day, p_visitor_hash)
    on conflict (site, day, visitor_hash) do nothing;
    get diagnostics v_new = row_count;
  end if;

  if p_path is not null then
    insert into public.daily_page_counts (site, day, path, views)
    values (p_site, p_day, p_path, 1)
    on conflict (site, day, path) do update set views = public.daily_page_counts.views + 1;
  end if;

  -- Only the visitor's first visit today says where they came from. The insert above deciding "new"
  -- means two visits at once from one visitor still count the channel once.
  if v_new > 0 then
    insert into public.daily_source_counts (site, day, channel, visitors)
    values (p_site, p_day, p_channel, 1)
    on conflict (site, day, channel) do update set visitors = public.daily_source_counts.visitors + 1;
  end if;
end;
$$;

-- ---- tidying (the stats feed calls it, so no cron job is needed) -------------------------
-- No argument, or null: every site. A site: that site only.
create or replace function public.rollup_daily_visits(p_site text default null)
returns table (days_rolled_up bigint, hashes_deleted bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'utc')::date;
  v_days bigint;
  v_deleted bigint;
begin
  -- greatest(): a second run, or a day whose hashes are partly pruned, never lowers a stored total.
  insert into public.daily_visit_counts (site, day, visitors)
  select v.site, v.day, count(*)::integer
  from public.daily_visits v
  where v.day < today and (p_site is null or v.site = p_site)
  group by v.site, v.day
  on conflict (site, day) do update
    set visitors = greatest(public.daily_visit_counts.visitors, excluded.visitors);
  get diagnostics v_days = row_count;

  -- Every day pruned here was totalled above, in this same transaction.
  delete from public.daily_visits v
  where v.day < today - 2 and (p_site is null or v.site = p_site);
  get diagnostics v_deleted = row_count;

  return query select v_days, v_deleted;
end;
$$;

-- ---- reading -----------------------------------------------------------------------------
create or replace function public.visitor_counts(p_from date, p_to date, p_site text default '')
returns table (day date, visitors integer)
language sql
stable
security definer
set search_path = ''
as $$
  select d.day, max(d.visitors)::integer as visitors
  from (
    select c.day, c.visitors
    from public.daily_visit_counts c
    where c.site = p_site and c.day >= p_from and c.day < p_to
    union all
    select v.day, count(*)::integer
    from public.daily_visits v
    where v.site = p_site and v.day >= p_from and v.day < p_to
    group by v.day
  ) d
  group by d.day
  order by d.day;
$$;

create or replace function public.page_counts(p_from date, p_to date, p_site text default '')
returns table (path text, views integer)
language sql
stable
security definer
set search_path = ''
as $$
  select c.path, sum(c.views)::integer as views
  from public.daily_page_counts c
  where c.site = p_site and c.day >= p_from and c.day < p_to
  group by c.path
  order by views desc, c.path;
$$;

create or replace function public.source_counts(p_from date, p_to date, p_site text default '')
returns table (channel text, visitors integer)
language sql
stable
security definer
set search_path = ''
as $$
  select c.channel, sum(c.visitors)::integer as visitors
  from public.daily_source_counts c
  where c.site = p_site and c.day >= p_from and c.day < p_to
  group by c.channel
  order by visitors desc, c.channel;
$$;
