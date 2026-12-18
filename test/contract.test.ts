import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { checkStatsResponse, type StatsResponse } from "../src/index.js";
import { StatsResponse as HqStatsResponse } from "./fixtures/hq-stats-contract.js";

// The kit's types and HQ's schema must describe the same thing, in both directions.
type Hq = z.infer<typeof HqStatsResponse>;
const kitToHq = (r: StatsResponse): Hq => r;
const hqToKit = (r: Hq): StatsResponse => r;
void kitToHq;
void hqToKit;

const counts = { sent: 10, delivered: 9, bounced: 1, complained: 0, opened: null, clicked: 3, cameBack: 2, imported: 1, addedCars: 1, unsubscribed: 0 };

/** Every optional field filled in. */
export const FULL: StatsResponse = {
  version: 1,
  from: "2026-12-14",
  to: "2026-12-16",
  days: [
    { date: "2026-12-14", signups: 2, confirmed: 1, checkoutStarted: 1, purchases: 1, revenueCents: 900, visitors: 40, signupsVi: 1, renewals: 0 },
    { date: "2026-12-15", signups: 0, confirmed: 0, checkoutStarted: 0, purchases: 0, revenueCents: 0, visitors: 0 },
  ],
  signupSources: [{ source: "google", medium: "organic", signups: 2 }],
  current: { payingCustomers: 3, activeSubscriptions: 3, mrrCents: 2700, viPlayers: 5, viPlaythroughs: 7 },
  notes: ["Stripe unavailable"],
  campaigns: [
    {
      id: "c1",
      name: "Launch",
      startedAt: "2026-12-01T00:00:00Z",
      lastSentAt: null,
      totals: { ...counts, startedVi: 1 },
      variants: [{ key: "a", label: "Short subject", counts: { ...counts, opened: 4 } }],
    },
  ],
  pages: [{ path: "/", views: 30 }],
  sources: [{ name: "Organic Search", visitors: 25 }],
  finance: {
    currency: "GBP",
    months: [
      { month: "2026-11", revenueMinor: 120000, expensesMinor: 4500 },
      { month: "2026-12", revenueMinor: 0, expensesMinor: 0 },
    ],
  },
};

/** Nothing optional. */
export const MINIMAL: StatsResponse = {
  version: 1,
  from: "2026-12-14",
  to: "2026-12-15",
  days: [{ date: "2026-12-14", signups: 0, confirmed: 0, checkoutStarted: 0, purchases: 0, revenueCents: 0 }],
  signupSources: [],
  current: { payingCustomers: 0, activeSubscriptions: 0, mrrCents: 0 },
};

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/** Ways to break the contract; each must fail both HQ's schema and the kit's check. */
const BREAKS: [string, (r: any) => void][] = [
  ["version 2", (r) => (r.version = 2)],
  ["a negative count", (r) => (r.days[0].signups = -1)],
  ["a fraction", (r) => (r.days[0].revenueCents = 1.5)],
  ["a count as a string", (r) => (r.days[0].visitors = "40")],
  ["a null optional count", (r) => (r.days[0].visitors = null)],
  ["no current", (r) => delete r.current],
  ["no mrrCents", (r) => delete r.current.mrrCents],
  ["a missing medium", (r) => delete r.signupSources[0].medium],
  ["pages not an array", (r) => (r.pages = {})],
  ["a page without views", (r) => delete r.pages[0].views],
  ["a source with a number name", (r) => (r.sources[0].name = 1)],
  ["a note that isn't text", (r) => (r.notes = [1])],
  ["opened as a string", (r) => (r.campaigns[0].totals.opened = "~4")],
  ["a variant without counts", (r) => delete r.campaigns[0].variants[0].counts],
  ["days missing", (r) => delete r.days],
  ["a lower-case currency", (r) => (r.finance.currency = "gbp")],
  ["a month that isn't YYYY-MM", (r) => (r.finance.months[0].month = "2026-13")],
  ["months out of order", (r) => r.finance.months.reverse()],
  ["the same month twice", (r) => (r.finance.months[1].month = "2026-11")],
  ["a fractional amount", (r) => (r.finance.months[0].revenueMinor = 10.5)],
  ["a negative expense", (r) => (r.finance.months[0].expensesMinor = -1)],
  ["finance without months", (r) => delete r.finance.months],
];

describe("contract v1", () => {
  it.each([
    ["with every optional field", FULL],
    ["with none", MINIMAL],
  ])("HQ's schema and the kit's check both accept a response %s", (_, r) => {
    expect(HqStatsResponse.safeParse(clone(r)).success).toBe(true);
    expect(checkStatsResponse(clone(r))).toEqual([]);
  });

  it.each(BREAKS)("both refuse %s", (_, breakIt) => {
    const r = clone(FULL);
    breakIt(r);
    expect(HqStatsResponse.safeParse(r).success).toBe(false);
    expect(checkStatsResponse(r).length).toBeGreaterThan(0);
  });

  it.each([[[]], [null], ["{}"]])("both refuse %j as a whole response", (value) => {
    expect(HqStatsResponse.safeParse(value).success).toBe(false);
    expect(checkStatsResponse(value).length).toBeGreaterThan(0);
  });

  it("both allow keys they don't know", () => {
    const r = { ...clone(MINIMAL), countedSince: "2026-12-17" };
    expect(HqStatsResponse.safeParse(r).success).toBe(true);
    expect(checkStatsResponse(r)).toEqual([]);
  });

  it("names where the problem is", () => {
    const r = clone(FULL) as any;
    r.days[1].purchases = -2;
    expect(checkStatsResponse(r)).toEqual(["$.days[1].purchases: expected a whole number >= 0"]);
  });
});
