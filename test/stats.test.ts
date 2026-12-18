import { describe, expect, it, vi } from "vitest";
import { buildStats, checkBearer, statsHandler, type StatsHandlerOptions, type VisitStore, type VisitTotals } from "../src/index.js";
import { StatsResponse as HqStatsResponse } from "./fixtures/hq-stats-contract.js";

const TOKEN = "tok_123";

function storeWith(t: Partial<VisitTotals> = {}): VisitStore & { read: ReturnType<typeof vi.fn> } {
  return {
    record: vi.fn(),
    read: vi.fn(async () => ({ visitorsByDay: new Map(), pages: [], sources: [], ...t })),
  };
}

const get = (query: string, auth: string | null = `Bearer ${TOKEN}`) =>
  new Request(`https://x.test/api/stats${query}`, { headers: auth ? { authorization: auth } : {} });

const handler = (over: Partial<StatsHandlerOptions> = {}) =>
  statsHandler({ token: TOKEN, store: storeWith(), countedSince: "2026-12-01", onError: () => {}, ...over });

describe("statsHandler: the gate", () => {
  it("is 500 without a token configured", async () => {
    expect((await handler({ token: " " })(get("?from=2026-12-01&to=2026-12-02"))).status).toBe(500);
  });
  it.each([null, "Bearer wrong", "Basic tok_123", `Bearer ${TOKEN}x`, "Bearer "])("is 401 for %s", async (auth) => {
    const res = await handler()(get("?from=2026-12-01&to=2026-12-02", auth));
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
  it("takes any case of the scheme and a token with a stray newline", async () => {
    expect(await checkBearer(`bearer ${TOKEN}`, `${TOKEN}\n`)).toBe(true);
  });
  it.each([
    ["", "from and to must be YYYY-MM-DD"],
    ["?from=2026-12-01", "from and to must be YYYY-MM-DD"],
    ["?from=2026-02-30&to=2026-03-02", "from and to must be YYYY-MM-DD"],
    ["?from=2026-12-02&to=2026-12-02", "to must be after from"],
    ["?from=2026-01-01&to=2026-12-01", "range is at most 120 days"],
  ])("is 400 for %s", async (query, error) => {
    const res = await handler()(get(query));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
  });
});

describe("statsHandler: the feed", () => {
  it("fills every day, zero-fills, sorts, keeps 50 pages, and fits HQ's contract", async () => {
    const pages = Array.from({ length: 60 }, (_, i) => ({ path: `/p${i}`, views: i }));
    const store = storeWith({
      visitorsByDay: new Map([["2026-12-03", 7]]),
      pages,
      sources: [
        { name: "Referral", visitors: 1 },
        { name: "Direct", visitors: 5 },
      ],
    });
    const extra = vi.fn(async () => ({
      days: { "2026-12-02": { signups: 2, revenueCents: 500, renewals: 1 }, "2027-01-01": { signups: 99 } },
      signupSources: [
        { source: "x", medium: null, signups: 1 },
        { source: "google", medium: "organic", signups: 3 },
      ],
      current: { payingCustomers: 4, mrrCents: 3600 },
    }));
    const res = await handler({ store, extra })(get("?from=2026-12-01&to=2026-12-04"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, max-age=300");
    const body = await res.json();
    expect(HqStatsResponse.parse(body)).toBeTruthy();

    expect(extra).toHaveBeenCalledWith({
      from: "2026-12-01",
      to: "2026-12-04",
      fromIso: "2026-12-01T00:00:00.000Z",
      toIso: "2026-12-04T00:00:00.000Z",
      days: ["2026-12-01", "2026-12-02", "2026-12-03"],
    });
    expect(store.read).toHaveBeenCalledWith({ from: "2026-12-01", to: "2026-12-04" });
    expect(body.days).toEqual([
      { date: "2026-12-01", signups: 0, confirmed: 0, checkoutStarted: 0, purchases: 0, revenueCents: 0, visitors: 0 },
      { date: "2026-12-02", signups: 2, confirmed: 0, checkoutStarted: 0, purchases: 0, revenueCents: 500, visitors: 0, renewals: 1 },
      { date: "2026-12-03", signups: 0, confirmed: 0, checkoutStarted: 0, purchases: 0, revenueCents: 0, visitors: 7 },
    ]);
    expect(body.pages).toHaveLength(50);
    expect(body.pages[0]).toEqual({ path: "/p59", views: 59 });
    expect(body.pages.some((p: { views: number }) => p.views === 0)).toBe(false);
    expect(body.sources).toEqual([
      { name: "Direct", visitors: 5 },
      { name: "Referral", visitors: 1 },
    ]);
    expect(body.signupSources[0].source).toBe("google");
    expect(body.current).toEqual({ payingCustomers: 4, activeSubscriptions: 0, mrrCents: 3600 });
    expect(body.notes).toBeUndefined();
  });

  it("gives days before countedSince no visitors figure, reads only from it, and says so", async () => {
    const store = storeWith({ visitorsByDay: new Map([["2026-12-17", 3]]) });
    const res = await handler({ store, countedSince: "2026-12-17" })(get("?from=2026-12-15&to=2026-12-18"));
    const body = await res.json();
    expect(HqStatsResponse.safeParse(body).success).toBe(true);
    expect(store.read).toHaveBeenCalledWith({ from: "2026-12-17", to: "2026-12-18" });
    expect(body.days.map((d: { visitors?: number }) => d.visitors)).toEqual([undefined, undefined, 3]);
    expect(body.notes).toEqual(["Visitors, pages and sources are people who used the page, counted from 17 Dec 2026"]);
  });

  it("reads nothing and leaves pages out for a range entirely before countedSince", async () => {
    const store = storeWith();
    const body = await (await handler({ store, countedSince: "2026-12-17" })(get("?from=2026-12-01&to=2026-12-08"))).json();
    expect(store.read).not.toHaveBeenCalled();
    expect(body.pages).toBeUndefined();
    expect(body.sources).toBeUndefined();
    expect(body.days.every((d: object) => !("visitors" in d))).toBe(true);
    expect(HqStatsResponse.safeParse(body).success).toBe(true);
  });

  it("still answers when the store can't be read, without visitors and with a note", async () => {
    const store: VisitStore = { record: vi.fn(), read: () => Promise.reject(new Error("down")) };
    const onError = vi.fn();
    const res = await handler({ store, onError, extra: () => ({ notes: ["Waitlist only"] }) })(get("?from=2026-12-01&to=2026-12-03"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.days.every((d: object) => !("visitors" in d))).toBe(true);
    expect(body.pages).toBeUndefined();
    expect(body.notes).toEqual(["Waitlist only", "Visitor counts unavailable for this range"]);
    expect(onError).toHaveBeenCalledOnce();
    expect(HqStatsResponse.safeParse(body).success).toBe(true);
  });

  it("is a 500 when the app's own figures fail", async () => {
    const res = await handler({ extra: () => Promise.reject(new Error("db")) })(get("?from=2026-12-01&to=2026-12-03"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "stats unavailable" });
  });

  it("refuses to send a response that doesn't fit the contract, in development", async () => {
    const bad = handler({ validate: true, extra: () => ({ days: { "2026-12-01": { signups: -1 } } }) });
    const res = await bad(get("?from=2026-12-01&to=2026-12-02"));
    expect(res.status).toBe(500);
    expect((await res.json()).problems).toEqual(["$.days[0].signups: expected a whole number >= 0"]);
  });

  it("carries campaigns and the optional current figures through", async () => {
    const counts = { sent: 1, delivered: 1, bounced: 0, complained: 0, opened: 1, clicked: 0, cameBack: 0, imported: 0, addedCars: 0, unsubscribed: 0 };
    const body = await (
      await handler({
        extra: () => ({
          current: { payingCustomers: 1, activeSubscriptions: 1, mrrCents: 900, viPlayers: 2, viPlaythroughs: 3 },
          campaigns: [{ id: "c", name: "C", startedAt: null, lastSentAt: null, totals: counts, variants: [] }],
          days: new Map([["2026-12-01", { signupsVi: 1 }]]),
        }),
      })(get("?from=2026-12-01&to=2026-12-02"))
    ).json();
    expect(HqStatsResponse.parse(body).campaigns).toHaveLength(1);
    expect(body.current.viPlayers).toBe(2);
    expect(body.days[0].signupsVi).toBe(1);
  });

  it("refuses a countedSince that isn't a date", () => {
    expect(() => handler({ countedSince: "17 Dec" })).toThrow(/countedSince/);
  });
});

describe("buildStats", () => {
  it("drops pages and sources when nothing in the range was counted", () => {
    const r = buildStats({ from: "2026-12-01", to: "2026-12-02", countedSince: "2026-12-05", visits: { visitorsByDay: new Map(), pages: [], sources: [] }, extra: {} });
    expect(r.pages).toBeUndefined();
    expect(r.days[0]).not.toHaveProperty("visitors");
  });
});
