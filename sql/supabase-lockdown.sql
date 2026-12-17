-- @automatedpanda/stats v0.2, Supabase only: run after sql/visits.sql, in the same migration.
-- Service role only: RLS on with no policies, table privileges revoked from the client roles, and
-- the functions executable by service_role alone (the same pattern as GT Vault's 0056 and
-- Alongpad's 0021/0041). The anon key can neither read nor write a count.
-- The signatures are v0.2's (each function takes a site); visits.sql drops the v0.1 ones.

alter table public.daily_visits enable row level security;
alter table public.daily_visit_counts enable row level security;
alter table public.daily_page_counts enable row level security;
alter table public.daily_source_counts enable row level security;

revoke all on public.daily_visits, public.daily_visit_counts, public.daily_page_counts, public.daily_source_counts
  from anon, authenticated;
grant select, insert, update, delete
  on public.daily_visits, public.daily_visit_counts, public.daily_page_counts, public.daily_source_counts
  to service_role;

revoke all on function
  public.record_visit(date, text, text, text, text),
  public.rollup_daily_visits(text),
  public.visitor_counts(date, date, text),
  public.page_counts(date, date, text),
  public.source_counts(date, date, text)
  from public, anon, authenticated;
grant execute on function
  public.record_visit(date, text, text, text, text),
  public.rollup_daily_visits(text),
  public.visitor_counts(date, date, text),
  public.page_counts(date, date, text),
  public.source_counts(date, date, text)
  to service_role;
