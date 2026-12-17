-- @automatedpanda/stats: cookieless visitor, page and source counts. Portable Postgres (Neon,
-- Supabase, plain). Supabase apps ALSO run sql/supabase-lockdown.sql after this, in the same migration.
--
-- Idempotent: every statement is `if not exists` or `create or replace`, so it is safe to run on a
-- database that already has GT Vault's 0056 or Alongpad's 0021 + 0041 (same tables, same function
-- signatures: this replaces their bodies). MCA Vault's and LeadDrawer's older names
-- (daily_visits.hash, visit_counts) are renamed in place first, keeping their totals.
--
--   daily_visits         one row per anonymous visitor per UTC day. visitor_hash is an HMAC of the
--                        IP address and user agent under a salt made from the app's secret and the
--                        day. The salt, IP and user agent are never stored. Pruned after 2 days.
--   daily_visit_counts   visitors per finished day. Numbers only, kept.
--   daily_page_counts    page views per day and path. A path is lower case, no query, no trailing
--                        slash; the check refuses anything else, so a query string can never land.
--   daily_source_counts  visitors per day and GA4 channel; a visitor's first visit of the day decides.
--
--   record_visit(day, hash, path, channel)  counts one visit, in one transaction. path may be null.
--   rollup_daily_visits()                   totals finished days, prunes hashes older than 2 days.
--   visitor_counts(from, to)                visitors per day in [from, to), today included.
--   page_counts(from, to), source_counts(from, to)  totals over [from, to).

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
  day date not null,
  visitor_hash text not null check (visitor_hash ~ '^[0-9a-f]{64}$'),
  primary key (day, visitor_hash)
);

create table if not exists public.daily_visit_counts (
  day date primary key,
  visitors integer not null check (visitors >= 0)
);

create table if not exists public.daily_page_counts (
  day date not null,
  path text not null check (char_length(path) <= 200 and path ~ '^/([a-z0-9_-]+(/[a-z0-9_-]+)*)?$'),
  views integer not null check (views >= 0),
  primary key (day, path)
);

create table if not exists public.daily_source_counts (
  day date not null,
  channel text not null check (channel in (
    'Direct', 'Organic Search', 'Organic Social', 'Email', 'Paid Search', 'Paid Social', 'Referral', 'Unassigned'
  )),
  visitors integer not null check (visitors >= 0),
  primary key (day, channel)
);

-- ---- writing -----------------------------------------------------------------------------
-- Anybody can send a made-up visit, so a day stops taking new visitors at 50,000 (far more than any
-- of these sites sees) rather than filling the database. A visitor already counted that day still
-- adds page views.
create or replace function public.record_visit(p_day date, p_visitor_hash text, p_path text, p_channel text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new bigint := 0;
begin
  if not exists (select 1 from public.daily_visits v where v.day = p_day and v.visitor_hash = p_visitor_hash) then
    if (select count(*) from public.daily_visits v where v.day = p_day) >= 50000 then
      return;
    end if;
    insert into public.daily_visits (day, visitor_hash)
    values (p_day, p_visitor_hash)
    on conflict (day, visitor_hash) do nothing;
    get diagnostics v_new = row_count;
  end if;

  if p_path is not null then
    insert into public.daily_page_counts (day, path, views)
    values (p_day, p_path, 1)
    on conflict (day, path) do update set views = public.daily_page_counts.views + 1;
  end if;

  -- Only the visitor's first visit today says where they came from. The insert above deciding "new"
  -- means two visits at once from one visitor still count the channel once.
  if v_new > 0 then
    insert into public.daily_source_counts (day, channel, visitors)
    values (p_day, p_channel, 1)
    on conflict (day, channel) do update set visitors = public.daily_source_counts.visitors + 1;
  end if;
end;
$$;

-- ---- tidying (the stats feed calls it, so no cron job is needed) -------------------------
create or replace function public.rollup_daily_visits()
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
  insert into public.daily_visit_counts (day, visitors)
  select v.day, count(*)::integer
  from public.daily_visits v
  where v.day < today
  group by v.day
  on conflict (day) do update
    set visitors = greatest(public.daily_visit_counts.visitors, excluded.visitors);
  get diagnostics v_days = row_count;

  -- Every day pruned here was totalled above, in this same transaction.
  delete from public.daily_visits v where v.day < today - 2;
  get diagnostics v_deleted = row_count;

  return query select v_days, v_deleted;
end;
$$;

-- ---- reading -----------------------------------------------------------------------------
create or replace function public.visitor_counts(p_from date, p_to date)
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
    where c.day >= p_from and c.day < p_to
    union all
    select v.day, count(*)::integer
    from public.daily_visits v
    where v.day >= p_from and v.day < p_to
    group by v.day
  ) d
  group by d.day
  order by d.day;
$$;

create or replace function public.page_counts(p_from date, p_to date)
returns table (path text, views integer)
language sql
stable
security definer
set search_path = ''
as $$
  select c.path, sum(c.views)::integer as views
  from public.daily_page_counts c
  where c.day >= p_from and c.day < p_to
  group by c.path
  order by views desc, c.path;
$$;

create or replace function public.source_counts(p_from date, p_to date)
returns table (channel text, visitors integer)
language sql
stable
security definer
set search_path = ''
as $$
  select c.channel, sum(c.visitors)::integer as visitors
  from public.daily_source_counts c
  where c.day >= p_from and c.day < p_to
  group by c.channel
  order by visitors desc, c.channel;
$$;
