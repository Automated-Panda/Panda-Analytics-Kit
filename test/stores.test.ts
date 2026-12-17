// The SQL and both stores against a real Postgres (PGlite, in memory).
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { postgresStore, supabaseStore, type SupabaseRpcClient, type VisitStore } from "../src/index.js";

const VISITS_SQL = readFileSync(new URL("../sql/visits.sql", import.meta.url), "utf8");
const LOCKDOWN_SQL = readFileSync(new URL("../sql/supabase-lockdown.sql", import.meta.url), "utf8");
/** sql/visits.sql exactly as released in v0.1.0, to test the upgrade from it. */
const V01_SQL = readFileSync(new URL("./fixtures/visits-v0.1.sql", import.meta.url), "utf8");

const h = (n: number) => n.toString(16).padStart(64, "0");
const today = new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

/** A Supabase-shaped client: rpc(fn, args) runs `select * from fn(named args)`. */
function fakeSupabase(db: PGlite): SupabaseRpcClient {
  return {
    async rpc(fn, args = {}) {
      const names = Object.keys(args);
      const call = `select * from public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(", ")})`;
      try {
        const r = await db.query<Record<string, unknown>>(call, Object.values(args));
        // PostgREST sends dates as YYYY-MM-DD text.
        const rows = r.rows.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v instanceof Date ? v.toISOString().slice(0, 10) : v])));
        return { data: rows, error: null };
      } catch (e) {
        return { data: null, error: { message: (e as Error).message } };
      }
    },
  };
}

async function freshDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(VISITS_SQL);
  return db;
}

const stores: [string, (db: PGlite) => VisitStore][] = [
  ["postgresStore", (db) => postgresStore(async (text, params) => (await db.query<Record<string, unknown>>(text, params)).rows)],
  ["supabaseStore", (db) => supabaseStore(fakeSupabase(db))],
];

describe.each(stores)("%s", (_, make) => {
  let db: PGlite;
  let store: VisitStore;
  beforeEach(async () => {
    db = await freshDb();
    store = make(db);
  });

  it("counts a visitor once a day, every page view, and the channel of their first visit", async () => {
    await store.record({ day: today, visitorHash: h(1), path: "/", channel: "Organic Search" });
    await store.record({ day: today, visitorHash: h(1), path: "/pricing", channel: "Direct" });
    await store.record({ day: today, visitorHash: h(2), path: "/", channel: "Direct" });
    await store.record({ day: today, visitorHash: h(3), path: null, channel: "Direct" });

    const t = await store.read({ from: today, to: daysAgo(-1) });
    expect(t.visitorsByDay.get(today)).toBe(3);
    expect(t.pages.sort((a, b) => a.path.localeCompare(b.path))).toEqual([
      { path: "/", views: 2 },
      { path: "/pricing", views: 1 },
    ]);
    expect(t.sources.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { name: "Direct", visitors: 2 },
      { name: "Organic Search", visitors: 1 },
    ]);
  });

  it("totals finished days and prunes their codes after two days, keeping the figure", async () => {
    const old = daysAgo(5);
    await store.record({ day: old, visitorHash: h(1), path: "/", channel: "Direct" });
    await store.record({ day: old, visitorHash: h(2), path: "/", channel: "Direct" });
    const t = await store.read({ from: daysAgo(10), to: daysAgo(-1) });
    expect(t.visitorsByDay.get(old)).toBe(2);
    const left = await db.query<{ n: number }>("select count(*)::int as n from daily_visits");
    expect(left.rows[0]!.n).toBe(0);
    // A second read changes nothing.
    expect((await store.read({ from: daysAgo(10), to: daysAgo(-1) })).visitorsByDay.get(old)).toBe(2);
  });

  it("reads [from, to) only", async () => {
    await store.record({ day: daysAgo(1), visitorHash: h(1), path: "/", channel: "Direct" });
    await store.record({ day: today, visitorHash: h(2), path: "/a", channel: "Direct" });
    const t = await store.read({ from: daysAgo(1), to: today });
    expect([...t.visitorsByDay.keys()]).toEqual([daysAgo(1)]);
    expect(t.pages).toEqual([{ path: "/", views: 1 }]);
  });

  it("refuses a path the kit would never send", async () => {
    await expect(store.record({ day: today, visitorHash: h(1), path: "/A?x=1", channel: "Direct" })).rejects.toThrow();
  });
});

describe("sql/visits.sql", () => {
  it("can be run twice", async () => {
    const db = await freshDb();
    await expect(db.exec(VISITS_SQL)).resolves.toBeDefined();
  });

  it("stops taking new visitors at 50,000 a day, but still counts their page views", async () => {
    const db = await freshDb();
    await db.exec(`insert into daily_visits (day, visitor_hash) select '${today}', lpad(to_hex(g), 64, '0') from generate_series(1, 50000) g`);
    const store = postgresStore(async (t, p) => (await db.query<Record<string, unknown>>(t, p)).rows);
    await store.record({ day: today, visitorHash: h(999_999), path: "/", channel: "Direct" });
    await store.record({ day: today, visitorHash: h(1), path: "/x", channel: "Direct" });
    const t = await store.read({ from: today, to: daysAgo(-1) });
    expect(t.visitorsByDay.get(today)).toBe(50_000);
    expect(t.pages).toEqual([{ path: "/x", views: 1 }]);
  });

  it("renames MCA Vault's and LeadDrawer's tables in place, keeping their totals", async () => {
    const db = new PGlite();
    await db.exec(`
      create table daily_visits (day date not null, hash text not null, primary key (day, hash));
      create table visit_counts (day date primary key, visitors integer not null check (visitors >= 0));
      insert into visit_counts values ('2026-12-10', 12);
      insert into daily_visits values ('${today}', '${h(7)}');
    `);
    await db.exec(VISITS_SQL);
    const store = postgresStore(async (t, p) => (await db.query<Record<string, unknown>>(t, p)).rows);
    await store.record({ day: today, visitorHash: h(7), path: "/", channel: "Direct" });
    const t = await store.read({ from: "2026-12-01", to: daysAgo(-1) });
    expect(t.visitorsByDay.get("2026-12-10")).toBe(12);
    expect(t.visitorsByDay.get(today)).toBe(1);
    // h(7) was already counted today by the old code, so no channel for it.
    expect(t.sources).toEqual([]);
  });

  it("runs over GT Vault's and Alongpad's existing tables and functions", async () => {
    const db = new PGlite();
    // The shape of GT Vault 0056 / Alongpad 0021: same names, same signatures.
    await db.exec(`
      create table public.daily_visits (day date not null, visitor_hash text not null check (char_length(visitor_hash) = 64), primary key (day, visitor_hash));
      create table public.daily_visit_counts (day date primary key, visitors integer not null check (visitors >= 0));
      insert into public.daily_visit_counts values ('2026-11-20', 40);
      create function public.visitor_counts(p_from date, p_to date) returns table (day date, visitors integer)
        language sql stable as $$ select day, visitors from public.daily_visit_counts where day >= p_from and day < p_to $$;
      create function public.rollup_daily_visits() returns table (days_rolled_up bigint, hashes_deleted bigint)
        language sql as $$ select 0::bigint, 0::bigint $$;
    `);
    await db.exec(VISITS_SQL);
    const t = await postgresStore(async (q, p) => (await db.query<Record<string, unknown>>(q, p)).rows).read({ from: "2026-11-01", to: "2026-12-01" });
    expect(t.visitorsByDay.get("2026-11-20")).toBe(40);
  });
});

describe("sql/supabase-lockdown.sql", () => {
  it("runs after visits.sql where Supabase's roles exist, and keeps the client roles out", async () => {
    const db = await freshDb();
    await db.exec("create role anon; create role authenticated; create role service_role;");
    await db.exec(LOCKDOWN_SQL);
    const r = await db.query<{ ok: boolean }>("select has_function_privilege('anon', 'public.record_visit(date, text, text, text, text)', 'execute') as ok");
    expect(r.rows[0]!.ok).toBe(false);
    const s = await db.query<{ ok: boolean }>("select has_function_privilege('service_role', 'public.visitor_counts(date, date, text)', 'execute') as ok");
    expect(s.rows[0]!.ok).toBe(true);
    const t = await db.query<{ ok: boolean }>("select has_table_privilege('authenticated', 'public.daily_visits', 'select') as ok");
    expect(t.rows[0]!.ok).toBe(false);
  });

  it("can be run twice, and also runs over a v0.1 database being upgraded", async () => {
    const db = new PGlite();
    await db.exec("create role anon; create role authenticated; create role service_role;");
    await db.exec(V01_SQL);
    await db.exec(VISITS_SQL);
    await db.exec(LOCKDOWN_SQL);
    await db.exec(VISITS_SQL);
    await db.exec(LOCKDOWN_SQL);
    const r = await db.query<{ ok: boolean }>("select has_function_privilege('anon', 'public.rollup_daily_visits(text)', 'execute') as ok");
    expect(r.rows[0]!.ok).toBe(false);
    const s = await db.query<{ ok: boolean }>("select has_function_privilege('service_role', 'public.source_counts(date, date, text)', 'execute') as ok");
    expect(s.rows[0]!.ok).toBe(true);
  });
});

// ---- v0.2: one set of tables shared by several sites ----------------------------------------

const pgQuery = (db: PGlite) => async (text: string, params: unknown[]) => (await db.query<Record<string, unknown>>(text, params)).rows;

const siteStores: [string, (db: PGlite, site?: string) => VisitStore][] = [
  ["postgresStore", (db, site) => postgresStore(pgQuery(db), site === undefined ? undefined : { site })],
  ["supabaseStore", (db, site) => supabaseStore(fakeSupabase(db), site === undefined ? undefined : { site })],
];

describe.each(siteStores)("%s with a site", (_, make) => {
  it("keeps each site's visitors, pages and sources apart", async () => {
    const db = await freshDb();
    const a = make(db, "automatedpanda");
    const b = make(db, "sites-by-panda");
    const none = make(db);
    await a.record({ day: today, visitorHash: h(1), path: "/", channel: "Organic Search" });
    await a.record({ day: today, visitorHash: h(2), path: "/work", channel: "Direct" });
    // The same visitor code on another site is another visitor there.
    await b.record({ day: today, visitorHash: h(1), path: "/", channel: "Referral" });
    await none.record({ day: today, visitorHash: h(9), path: "/other", channel: "Email" });

    const range = { from: today, to: daysAgo(-1) };
    const ta = await a.read(range);
    expect(ta.visitorsByDay.get(today)).toBe(2);
    expect(ta.pages.sort((x, y) => x.path.localeCompare(y.path))).toEqual([
      { path: "/", views: 1 },
      { path: "/work", views: 1 },
    ]);
    expect(ta.sources.sort((x, y) => x.name.localeCompare(y.name))).toEqual([
      { name: "Direct", visitors: 1 },
      { name: "Organic Search", visitors: 1 },
    ]);
    const tb = await b.read(range);
    expect(tb.visitorsByDay.get(today)).toBe(1);
    expect(tb.pages).toEqual([{ path: "/", views: 1 }]);
    expect(tb.sources).toEqual([{ name: "Referral", visitors: 1 }]);
    const tn = await none.read(range);
    expect(tn.visitorsByDay.get(today)).toBe(1);
    expect(tn.pages).toEqual([{ path: "/other", views: 1 }]);
  });

  it("rolls up and prunes only its own site on read", async () => {
    const db = await freshDb();
    const a = make(db, "automatedpanda");
    const b = make(db, "sites-by-panda");
    const old = daysAgo(5);
    await a.record({ day: old, visitorHash: h(1), path: "/", channel: "Direct" });
    await b.record({ day: old, visitorHash: h(2), path: "/", channel: "Direct" });
    expect((await a.read({ from: daysAgo(10), to: daysAgo(-1) })).visitorsByDay.get(old)).toBe(1);
    const left = await db.query<{ site: string }>("select site from daily_visits order by site");
    expect(left.rows.map((r) => r.site)).toEqual(["sites-by-panda"]);
    expect((await b.read({ from: daysAgo(10), to: daysAgo(-1) })).visitorsByDay.get(old)).toBe(1);
  });

  it("refuses a site name the SQL would refuse, before touching the database", () => {
    const db = new PGlite();
    expect(() => make(db, "Sites By Panda")).toThrow(/site must be/);
    expect(() => make(db, "x".repeat(41))).toThrow(/site must be/);
  });
});

describe("v0.2 sql: sites", () => {
  it("rollup_daily_visits() with no argument rolls up every site", async () => {
    const db = await freshDb();
    const old = daysAgo(5);
    await db.exec(`
      select public.record_visit('${old}', '${h(1)}', '/', 'Direct', 'automatedpanda');
      select public.record_visit('${old}', '${h(2)}', '/', 'Direct', 'sites-by-panda');
      select public.record_visit('${old}', '${h(3)}', '/', 'Direct');
    `);
    await db.query("select * from public.rollup_daily_visits()");
    const counts = await db.query<{ site: string; visitors: number }>(`select site, visitors from daily_visit_counts where day = '${old}' order by site`);
    expect(counts.rows).toEqual([
      { site: "", visitors: 1 },
      { site: "automatedpanda", visitors: 1 },
      { site: "sites-by-panda", visitors: 1 },
    ]);
    expect((await db.query<{ n: number }>("select count(*)::int as n from daily_visits")).rows[0]!.n).toBe(0);
  });

  it("caps 50,000 new visitors a day per site, not across sites", async () => {
    const db = await freshDb();
    await db.exec(`insert into daily_visits (site, day, visitor_hash) select 'automatedpanda', '${today}', lpad(to_hex(g), 64, '0') from generate_series(1, 50000) g`);
    const a = postgresStore(pgQuery(db), { site: "automatedpanda" });
    const b = postgresStore(pgQuery(db), { site: "sites-by-panda" });
    await a.record({ day: today, visitorHash: h(999_999), path: "/", channel: "Direct" });
    await b.record({ day: today, visitorHash: h(999_999), path: "/", channel: "Direct" });
    expect((await a.read({ from: today, to: daysAgo(-1) })).visitorsByDay.get(today)).toBe(50_000);
    expect((await b.read({ from: today, to: daysAgo(-1) })).visitorsByDay.get(today)).toBe(1);
  });

  it("refuses a site with capitals or spaces in the table itself", async () => {
    const db = await freshDb();
    await expect(db.exec(`insert into daily_visit_counts (site, day, visitors) values ('Sites By Panda', '${today}', 1)`)).rejects.toThrow();
  });

  it("leaves exactly one of each function, so no call is ambiguous", async () => {
    const db = new PGlite();
    await db.exec(V01_SQL);
    await db.exec(VISITS_SQL);
    await db.exec(VISITS_SQL);
    const r = await db.query<{ proname: string; n: number }>(`
      select proname, count(*)::int as n from pg_proc
      where pronamespace = 'public'::regnamespace
        and proname in ('record_visit', 'rollup_daily_visits', 'visitor_counts', 'page_counts', 'source_counts')
      group by proname order by proname`);
    expect(r.rows).toEqual([
      { proname: "page_counts", n: 1 },
      { proname: "record_visit", n: 1 },
      { proname: "rollup_daily_visits", n: 1 },
      { proname: "source_counts", n: 1 },
      { proname: "visitor_counts", n: 1 },
    ]);
  });
});

describe("v0.1 -> v0.2 upgrade", () => {
  async function v01WithData(): Promise<PGlite> {
    const db = new PGlite();
    await db.exec(V01_SQL);
    const v01 = pgQuery(db);
    // v0.1's own statements, as a v0.1 app sends them.
    await v01("select public.record_visit($1::date, $2::text, $3::text, $4::text)", [daysAgo(1), h(1), "/", "Organic Search"]);
    await v01("select public.record_visit($1::date, $2::text, $3::text, $4::text)", [today, h(2), "/pricing", "Direct"]);
    await db.exec(`insert into daily_visit_counts (day, visitors) values ('2026-12-10', 12)`);
    return db;
  }

  it("keeps every v0.1 row as site '', readable by a store with no site", async () => {
    const db = await v01WithData();
    await db.exec(VISITS_SQL);
    await db.exec(VISITS_SQL);
    const sites = await db.query<{ n: number }>(`
      select (select count(*) from daily_visits where site <> '')
           + (select count(*) from daily_visit_counts where site <> '')
           + (select count(*) from daily_page_counts where site <> '')
           + (select count(*) from daily_source_counts where site <> '')::int as n`);
    expect(Number(sites.rows[0]!.n)).toBe(0);

    const t = await postgresStore(pgQuery(db)).read({ from: "2026-12-01", to: daysAgo(-1) });
    expect(t.visitorsByDay.get("2026-12-10")).toBe(12);
    expect(t.visitorsByDay.get(daysAgo(1))).toBe(1);
    expect(t.visitorsByDay.get(today)).toBe(1);
    expect(t.pages.sort((a, b) => a.path.localeCompare(b.path))).toEqual([
      { path: "/", views: 1 },
      { path: "/pricing", views: 1 },
    ]);
    expect(t.sources.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { name: "Direct", visitors: 1 },
      { name: "Organic Search", visitors: 1 },
    ]);
  });

  it("rebuilds each primary key with site in it", async () => {
    const db = await v01WithData();
    await db.exec(VISITS_SQL);
    const keys = await db.query<{ t: string; cols: string }>(`
      select c.conrelid::regclass::text as t, string_agg(a.attname, ',' order by k.ord) as cols
      from pg_constraint c
      cross join lateral unnest(c.conkey) with ordinality as k(attnum, ord)
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
      where c.contype = 'p' and c.conrelid::regclass::text in ('daily_visits', 'daily_visit_counts', 'daily_page_counts', 'daily_source_counts')
      group by c.conrelid order by 1`);
    expect(keys.rows).toEqual([
      { t: "daily_page_counts", cols: "site,day,path" },
      { t: "daily_source_counts", cols: "site,day,channel" },
      { t: "daily_visit_counts", cols: "site,day" },
      { t: "daily_visits", cols: "site,day,visitor_hash" },
    ]);
    // A site can then count the same visitor and day the v0.1 rows already hold.
    await postgresStore(pgQuery(db), { site: "automatedpanda" }).record({ day: today, visitorHash: h(2), path: "/pricing", channel: "Direct" });
    expect((await db.query<{ n: number }>(`select count(*)::int as n from daily_visits where day = '${today}'`)).rows[0]!.n).toBe(2);
  });

  it("a store with no site still works against v0.1 SQL (the app upgrades the package first)", async () => {
    const db = await v01WithData();
    for (const store of [postgresStore(pgQuery(db)), supabaseStore(fakeSupabase(db))]) {
      await store.record({ day: today, visitorHash: h(3), path: "/", channel: "Direct" });
      const t = await store.read({ from: daysAgo(2), to: daysAgo(-1) });
      expect(t.visitorsByDay.get(today)).toBe(2);
    }
  });

  it("upgrades MCA Vault's and LeadDrawer's pre-v0.1 names straight to v0.2", async () => {
    const db = new PGlite();
    await db.exec(`
      create table daily_visits (day date not null, hash text not null, primary key (day, hash));
      create table visit_counts (day date primary key, visitors integer not null check (visitors >= 0));
      insert into visit_counts values ('2026-12-10', 12);
    `);
    await db.exec(VISITS_SQL);
    await db.exec(VISITS_SQL);
    const t = await postgresStore(pgQuery(db), { site: "" }).read({ from: "2026-12-01", to: "2026-12-11" });
    expect(t.visitorsByDay.get("2026-12-10")).toBe(12);
  });
});
