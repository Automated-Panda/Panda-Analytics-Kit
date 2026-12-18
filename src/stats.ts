import {
  checkStatsResponse,
  type Campaign,
  type Current,
  type Finance,
  type FinanceMonth,
  type SignupSource,
  type StatsDay,
  type StatsResponse,
} from "./contract.js";
import { safeEqual } from "./hash.js";
import type { VisitStore, VisitTotals } from "./store.js";

const DAY_MS = 86_400_000;
const TOP_PAGES = 50;

/** A strict YYYY-MM-DD as its UTC midnight in ms, or null. */
export function parseDay(v: string | null | undefined): number | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const t = Date.parse(`${v}T00:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== v) return null;
  return t;
}

/** Every day in [from, to). */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const end = parseDay(to)!;
  for (let t = parseDay(from)!; t < end; t += DAY_MS) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/** Constant-time check of `Authorization: Bearer <token>`. The token is trimmed; the scheme matches in any case. */
export async function checkBearer(header: string | null, token: string | undefined): Promise<boolean> {
  const want = token?.trim();
  if (!want || !header) return false;
  const given = /^bearer\s+(.+)$/i.exec(header)?.[1]?.trim();
  if (!given) return false;
  return safeEqual(given, want);
}

/** The range the app's `extra` callback is asked for. `to` is exclusive. */
export type StatsRange = {
  from: string;
  to: string;
  /** `${from}T00:00:00.000Z`, for timestamptz comparisons. */
  fromIso: string;
  toIso: string;
  /** Every day in [from, to). */
  days: string[];
};

/** A day's figures from the app. Anything left out is 0 (or absent, for the optional ones). */
export type ExtraDay = Partial<Omit<StatsDay, "date" | "visitors">>;

/** What the app adds to the feed: everything except visitors, pages and sources. */
export type StatsExtra = {
  /** By date. Dates outside the range are ignored; days with nothing are zero-filled. */
  days?: Record<string, ExtraDay> | Map<string, ExtraDay>;
  signupSources?: SignupSource[];
  current?: Partial<Current>;
  notes?: string[];
  campaigns?: Campaign[];
};

/**
 * The months the app's `finance` callback is asked for: every calendar month that overlaps the
 * request's [from, to). `from` is the first of the first month and `to` the first of the month after
 * the last (exclusive, like the feed's own `to`), so a whole month is always asked for whole.
 */
export type FinanceRange = {
  from: string;
  to: string;
  /** `${from}T00:00:00.000Z`, for timestamptz comparisons. */
  fromIso: string;
  toIso: string;
  /** Every month in [from, to), YYYY-MM, ascending. */
  months: string[];
};

/** What the app's `finance` callback returns: amounts in minor units, any months in any order. */
export type FinanceInput = { currency: string; months: FinanceMonth[] };

/** The whole calendar months that overlap the days [from, to). Both are YYYY-MM-DD, `to` after `from`. */
export function financeRange(from: string, to: string): FinanceRange {
  const lastDay = new Date(parseDay(to)! - DAY_MS).toISOString();
  const first = from.slice(0, 7);
  const last = lastDay.slice(0, 7);
  const months: string[] = [];
  let [y, m] = first.split("-").map(Number) as [number, number];
  for (let cur = first; cur <= last; ) {
    months.push(cur);
    m += 1;
    if (m > 12) (m = 1), (y += 1);
    cur = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
  }
  const after = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-01`;
  return { from: `${first}-01`, to: after, fromIso: `${first}-01T00:00:00.000Z`, toIso: `${after}T00:00:00.000Z`, months };
}

const CURRENCY = /^[A-Z]{3}$/;
const isMinor = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

/**
 * The app's finance, checked and tidied for the feed.
 *
 * - A month that isn't an object, whose `month` isn't a real YYYY-MM, or that falls outside the
 *   months asked for is **dropped** (and listed in `dropped`); the rest still go.
 * - An amount that isn't a whole number >= 0, a currency that isn't three letters, `months` that
 *   isn't an array, or the same month twice **refuses the whole block** (`error`): a wrong figure is
 *   money, and HQ splits it between partners, so nothing is sent rather than something wrong.
 * - The currency is upper-cased ("gbp" becomes "GBP"); months come out ascending. Months the app
 *   left out stay out: never a false 0.
 */
export function cleanFinance(value: unknown, months: string[]): { finance: Finance | null; dropped: string[]; error?: string } {
  const dropped: string[] = [];
  const refuse = (error: string) => ({ finance: null, dropped, error });
  if (value === null || value === undefined) return { finance: null, dropped };
  if (typeof value !== "object" || Array.isArray(value)) return refuse("finance: expected an object");
  const v = value as Record<string, unknown>;
  const currency = typeof v.currency === "string" ? v.currency.trim().toUpperCase() : "";
  if (!CURRENCY.test(currency)) return refuse(`finance.currency: expected an ISO 4217 code such as GBP (got ${JSON.stringify(v.currency)})`);
  if (!Array.isArray(v.months)) return refuse("finance.months: expected an array");

  const wanted = new Set(months);
  const byMonth = new Map<string, FinanceMonth>();
  for (const [i, m] of v.months.entries()) {
    if (typeof m !== "object" || m === null || Array.isArray(m)) {
      dropped.push(`months[${i}]: not an object`);
      continue;
    }
    const o = m as Record<string, unknown>;
    if (typeof o.month !== "string" || !wanted.has(o.month)) {
      dropped.push(`months[${i}]: ${JSON.stringify(o.month)} is not a YYYY-MM month in the range asked for`);
      continue;
    }
    for (const k of ["revenueMinor", "expensesMinor"] as const) {
      if (!isMinor(o[k])) return refuse(`finance.months[${i}].${k} (${o.month}): expected a whole number of minor units >= 0 (got ${JSON.stringify(o[k])})`);
    }
    if (byMonth.has(o.month)) return refuse(`finance.months: ${o.month} appears more than once`);
    byMonth.set(o.month, { month: o.month, revenueMinor: o.revenueMinor as number, expensesMinor: o.expensesMinor as number });
  }
  return { finance: { currency, months: [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month)) }, dropped };
}

export type StatsHandlerOptions = {
  /** STATS_API_TOKEN. Missing or empty: every request gets a 500 "stats not configured". */
  token: string | undefined;
  store: VisitStore;
  /**
   * First UTC day (YYYY-MM-DD) counted by this kit's rules. Days before it carry no `visitors`
   * figure (absent, never a false 0), pages and sources only add up from it, and the feed says so in
   * a note. Set it to the day the app switched to the kit: a changed method restarts the clean count.
   */
  countedSince: string;
  /** Signups, purchases, revenue, current, campaigns... Thrown errors become a 500. */
  extra?: (range: StatsRange) => StatsExtra | Promise<StatsExtra>;
  /**
   * The app's own monthly revenue and expenses (v0.3), for Panda HQ's Partnerships. Called with the
   * whole calendar months overlapping the request (see `FinanceRange`); return amounts in minor
   * units, or null for "nothing to report". Without this option the feed is exactly v0.2's. If it
   * throws or returns a malformed block, the block is left out with a note and an `onError` log;
   * the rest of the feed is still served.
   */
  finance?: (range: FinanceRange) => Promise<FinanceInput | null> | FinanceInput | null;
  /** Longest range asked for, in days. Default 120. */
  maxDays?: number;
  /**
   * Check the response against contract v1 before sending, answering 500 with the problems if it
   * doesn't fit. Default: on unless NODE_ENV is "production".
   */
  validate?: boolean;
  /** A failure worth logging. Default: console.error with the error's message only. */
  onError?: (what: string, err: unknown) => void;
};

const NO_STORE = { "Cache-Control": "no-store" };
const OK_HEADERS = { "Cache-Control": "private, max-age=300" };
const fail = (status: number, error: string, extra: Record<string, unknown> = {}) =>
  Response.json({ error, ...extra }, { status, headers: NO_STORE });

const sortDesc = <T>(items: T[], n: (t: T) => number, key: (t: T) => string) =>
  [...items].sort((a, b) => n(b) - n(a) || key(a).localeCompare(key(b)));

function prettyDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** Builds the response from the parts. Pure, so tests can call it without a request. */
export function buildStats(input: {
  from: string;
  to: string;
  countedSince: string;
  /** null when the store couldn't be read: visitors, pages and sources are then left out, with a note. */
  visits: VisitTotals | null;
  extra: StatsExtra;
  /** Already checked (see `cleanFinance`). Absent or null: no `finance` key at all. */
  finance?: Finance | null;
}): StatsResponse {
  const { from, to, countedSince, visits, extra } = input;
  const extraDays = extra.days instanceof Map ? extra.days : new Map(Object.entries(extra.days ?? {}));
  const counted = visits !== null && to > countedSince;

  const days = daysBetween(from, to).map((date): StatsDay => {
    const e = extraDays.get(date) ?? {};
    const day: StatsDay = {
      date,
      signups: e.signups ?? 0,
      confirmed: e.confirmed ?? 0,
      checkoutStarted: e.checkoutStarted ?? 0,
      purchases: e.purchases ?? 0,
      revenueCents: e.revenueCents ?? 0,
    };
    if (visits && date >= countedSince) day.visitors = visits.visitorsByDay.get(date) ?? 0;
    if (e.signupsVi !== undefined) day.signupsVi = e.signupsVi;
    if (e.renewals !== undefined) day.renewals = e.renewals;
    return day;
  });

  const notes = [...(extra.notes ?? [])];
  if (!visits) notes.push("Visitor counts unavailable for this range");
  else if (from < countedSince) notes.push(`Visitors, pages and sources are people who used the page, counted from ${prettyDay(countedSince)}`);

  const response: StatsResponse = {
    version: 1,
    from,
    to,
    days,
    signupSources: sortDesc(extra.signupSources ?? [], (s) => s.signups, (s) => s.source),
    current: { payingCustomers: 0, activeSubscriptions: 0, mrrCents: 0, ...extra.current },
  };
  if (notes.length) response.notes = notes;
  if (extra.campaigns) response.campaigns = extra.campaigns;
  if (counted) {
    response.pages = sortDesc(visits.pages.filter((p) => p.views > 0), (p) => p.views, (p) => p.path).slice(0, TOP_PAGES);
    response.sources = sortDesc(visits.sources.filter((s) => s.visitors > 0), (s) => s.visitors, (s) => s.name);
  }
  if (input.finance) response.finance = input.finance;
  return response;
}

function isProduction(): boolean {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  return env?.NODE_ENV === "production";
}

/**
 * GET /api/stats?from=YYYY-MM-DD&to=YYYY-MM-DD (to exclusive) for Panda HQ, in contract v1. Counts
 * only, never a name or an email. A store that can't be read leaves visitors out with a note rather
 * than failing the feed; an `extra` that throws is a 500.
 */
export function statsHandler(options: StatsHandlerOptions): (req: Request) => Promise<Response> {
  const maxDays = options.maxDays ?? 120;
  const validate = options.validate ?? !isProduction();
  const onError =
    options.onError ?? ((what: string, err: unknown) => console.error(`[stats] ${what}:`, err instanceof Error ? err.message : "error"));
  if (parseDay(options.countedSince) === null) throw new Error("statsHandler: countedSince must be YYYY-MM-DD");

  return async (req: Request) => {
    const token = options.token?.trim();
    if (!token) return fail(500, "stats not configured");
    if (!(await checkBearer(req.headers.get("authorization"), token))) return new Response(null, { status: 401, headers: NO_STORE });

    const params = new URL(req.url).searchParams;
    const from = params.get("from") ?? "";
    const to = params.get("to") ?? "";
    const fromMs = parseDay(from);
    const toMs = parseDay(to);
    if (fromMs === null || toMs === null) return fail(400, "from and to must be YYYY-MM-DD");
    if (toMs <= fromMs) return fail(400, "to must be after from");
    if ((toMs - fromMs) / DAY_MS > maxDays) return fail(400, `range is at most ${maxDays} days`);

    const range: StatsRange = {
      from,
      to,
      fromIso: new Date(fromMs).toISOString(),
      toIso: new Date(toMs).toISOString(),
      days: daysBetween(from, to),
    };
    const since = options.countedSince;
    const readVisits = async (): Promise<VisitTotals | null> => {
      // Nothing before countedSince is read: those days were counted some other way.
      if (to <= since) return { visitorsByDay: new Map(), pages: [], sources: [] };
      try {
        return await options.store.read({ from: from > since ? from : since, to });
      } catch (err) {
        onError("visitor counts unavailable", err);
        return null;
      }
    };

    const finance = options.finance;
    const readFinance = async (): Promise<{ finance: Finance | null; failed: boolean }> => {
      if (!finance) return { finance: null, failed: false };
      const fr = financeRange(from, to);
      let raw: unknown;
      try {
        raw = await finance(fr);
      } catch (err) {
        onError("finance unavailable", err);
        return { finance: null, failed: true };
      }
      const checked = cleanFinance(raw, fr.months);
      if (checked.dropped.length) onError("finance months dropped", new Error(checked.dropped.join("; ")));
      if (checked.error) {
        onError("finance refused", new Error(checked.error));
        return { finance: null, failed: true };
      }
      return { finance: checked.finance, failed: false };
    };

    let body: StatsResponse;
    try {
      const [visits, extra, money] = await Promise.all([readVisits(), options.extra ? options.extra(range) : {}, readFinance()]);
      const withNote = money.failed ? { ...extra, notes: [...(extra.notes ?? []), "Finance unavailable for this range"] } : extra;
      body = buildStats({ from, to, countedSince: since, visits, extra: withNote, finance: money.finance });
    } catch (err) {
      onError("failed", err);
      return fail(500, "stats unavailable");
    }

    if (validate) {
      const problems = checkStatsResponse(body);
      if (problems.length) {
        onError("response doesn't fit contract v1", new Error(problems.join("; ")));
        return fail(500, "stats don't fit contract v1", { problems });
      }
    }
    return Response.json(body, { headers: OK_HEADERS });
  };
}
