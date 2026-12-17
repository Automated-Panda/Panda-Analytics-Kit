// The SQL and both stores against a real Postgres (PGlite, in memory).
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { postgresStore, supabaseStore, type SupabaseRpcClient, type VisitStore } from "../src/index.js";

const VISITS_SQL = readFileSync(new URL("../sql/visits.sql", import.meta.url), "utf8");
const LOCKDOWN_SQL = readFileSync(new URL("../sql/supabase-lockdown.sql", import.meta.url), "utf8");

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
    const r = await db.query<{ ok: boolean }>("select has_function_privilege('anon', 'public.record_visit(date, text, text, text)', 'execute') as ok");
    expect(r.rows[0]!.ok).toBe(false);
    const s = await db.query<{ ok: boolean }>("select has_function_privilege('service_role', 'public.visitor_counts(date, date)', 'execute') as ok");
    expect(s.rows[0]!.ok).toBe(true);
    const t = await db.query<{ ok: boolean }>("select has_table_privilege('authenticated', 'public.daily_visits', 'select') as ok");
    expect(t.rows[0]!.ok).toBe(false);
  });
});
