// Panda HQ's stats contract, version 1. The authority is Panda HQ's
// apps/hq/src/lib/analytics/stats-contract.ts (zod). These types mirror it field for field, and
// checkStatsResponse is a dependency-free check of the same rules; test/contract.test.ts holds a copy
// of HQ's zod schema and proves the two agree. If HQ's contract changes, change both.

export type CampaignCounts = {
  sent: number;
  delivered: number;
  bounced: number;
  complained: number;
  /** null when open tracking is off. */
  opened: number | null;
  clicked: number;
  cameBack: number;
  imported: number;
  addedCars: number;
  unsubscribed: number;
  startedVi?: number;
};

/** Lifetime totals, not the request's range. */
export type Campaign = {
  id: string;
  name: string;
  startedAt: string | null;
  lastSentAt: string | null;
  totals: CampaignCounts;
  variants: { key: string; label: string; counts: CampaignCounts }[];
};

/** How things stand now, not over the range. */
export type Current = {
  payingCustomers: number;
  activeSubscriptions: number;
  mrrCents: number;
  viPlayers?: number;
  viPlaythroughs?: number;
};

export type StatsDay = {
  date: string;
  signups: number;
  confirmed: number;
  checkoutStarted: number;
  purchases: number;
  revenueCents: number;
  visitors?: number;
  signupsVi?: number;
  renewals?: number;
};

export type SignupSource = { source: string; medium: string | null; signups: number };

/** One calendar month's money, in the currency's minor units (pence, cents). Whole numbers >= 0. */
export type FinanceMonth = { month: string; revenueMinor: number; expensesMinor: number };

/**
 * An app's own monthly revenue and expenses (v0.3), for Panda HQ's Partnerships. `currency` is an
 * ISO 4217 code in upper case; `months` are YYYY-MM, ascending, each at most once. Optional: an app
 * that doesn't report money leaves the whole field out.
 */
export type Finance = { currency: string; months: FinanceMonth[] };

export type StatsResponse = {
  version: 1;
  from: string;
  to: string;
  days: StatsDay[];
  signupSources: SignupSource[];
  current: Current;
  notes?: string[];
  campaigns?: Campaign[];
  pages?: { path: string; views: number }[];
  sources?: { name: string; visitors: number }[];
  finance?: Finance;
};

// ---- the check ------------------------------------------------------------------------------

type Problems = string[];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isCount = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 0;

function count(p: Problems, at: string, v: unknown, opts: { optional?: boolean; nullable?: boolean } = {}) {
  if (v === undefined && opts.optional) return;
  if (v === null && opts.nullable) return;
  if (!isCount(v)) p.push(`${at}: expected a whole number >= 0`);
}
function str(p: Problems, at: string, v: unknown, opts: { nullable?: boolean } = {}) {
  if (v === null && opts.nullable) return;
  if (typeof v !== "string") p.push(`${at}: expected a string`);
}
function arr(p: Problems, at: string, v: unknown, each: (item: unknown, at: string) => void, optional = false) {
  if (v === undefined && optional) return;
  if (!Array.isArray(v)) return void p.push(`${at}: expected an array`);
  v.forEach((item, i) => each(item, `${at}[${i}]`));
}
function obj(p: Problems, at: string, v: unknown, body: (o: Record<string, unknown>) => void) {
  if (!isObj(v)) return void p.push(`${at}: expected an object`);
  body(v);
}

function campaignCounts(p: Problems, at: string, v: unknown) {
  obj(p, at, v, (o) => {
    for (const k of ["sent", "delivered", "bounced", "complained", "clicked", "cameBack", "imported", "addedCars", "unsubscribed"]) count(p, `${at}.${k}`, o[k]);
    count(p, `${at}.opened`, o.opened, { nullable: true });
    count(p, `${at}.startedVi`, o.startedVi, { optional: true });
  });
}

const CURRENCY = /^[A-Z]{3}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

function finance(p: Problems, v: unknown) {
  if (v === undefined) return;
  obj(p, "$.finance", v, (f) => {
    if (typeof f.currency !== "string" || !CURRENCY.test(f.currency)) p.push("$.finance.currency: expected an upper-case ISO 4217 code");
    let last = "";
    arr(p, "$.finance.months", f.months, (m, at) =>
      obj(p, at, m, (o) => {
        if (typeof o.month !== "string" || !MONTH.test(o.month)) p.push(`${at}.month: expected YYYY-MM`);
        else if (o.month <= last) p.push(`${at}.month: expected months ascending, each once`);
        else last = o.month;
        count(p, `${at}.revenueMinor`, o.revenueMinor);
        count(p, `${at}.expensesMinor`, o.expensesMinor);
      }),
    );
  });
}

/**
 * Every way `value` breaks contract v1, as "path: problem" lines; empty when it fits. Like zod's
 * default objects, unknown keys are allowed (HQ strips them).
 */
export function checkStatsResponse(value: unknown): string[] {
  const p: Problems = [];
  obj(p, "$", value, (r) => {
    if (r.version !== 1) p.push("$.version: expected 1");
    str(p, "$.from", r.from);
    str(p, "$.to", r.to);
    arr(p, "$.days", r.days, (d, at) =>
      obj(p, at, d, (o) => {
        str(p, `${at}.date`, o.date);
        for (const k of ["signups", "confirmed", "checkoutStarted", "purchases", "revenueCents"]) count(p, `${at}.${k}`, o[k]);
        for (const k of ["visitors", "signupsVi", "renewals"]) count(p, `${at}.${k}`, o[k], { optional: true });
      }),
    );
    arr(p, "$.signupSources", r.signupSources, (s, at) =>
      obj(p, at, s, (o) => {
        str(p, `${at}.source`, o.source);
        str(p, `${at}.medium`, o.medium, { nullable: true });
        count(p, `${at}.signups`, o.signups);
      }),
    );
    obj(p, "$.current", r.current, (o) => {
      for (const k of ["payingCustomers", "activeSubscriptions", "mrrCents"]) count(p, `$.current.${k}`, o[k]);
      for (const k of ["viPlayers", "viPlaythroughs"]) count(p, `$.current.${k}`, o[k], { optional: true });
    });
    arr(p, "$.notes", r.notes, (n, at) => str(p, at, n), true);
    arr(
      p,
      "$.campaigns",
      r.campaigns,
      (c, at) =>
        obj(p, at, c, (o) => {
          str(p, `${at}.id`, o.id);
          str(p, `${at}.name`, o.name);
          str(p, `${at}.startedAt`, o.startedAt, { nullable: true });
          str(p, `${at}.lastSentAt`, o.lastSentAt, { nullable: true });
          campaignCounts(p, `${at}.totals`, o.totals);
          arr(p, `${at}.variants`, o.variants, (vv, vat) =>
            obj(p, vat, vv, (vo) => {
              str(p, `${vat}.key`, vo.key);
              str(p, `${vat}.label`, vo.label);
              campaignCounts(p, `${vat}.counts`, vo.counts);
            }),
          );
        }),
      true,
    );
    arr(
      p,
      "$.pages",
      r.pages,
      (g, at) =>
        obj(p, at, g, (o) => {
          str(p, `${at}.path`, o.path);
          count(p, `${at}.views`, o.views);
        }),
      true,
    );
    arr(
      p,
      "$.sources",
      r.sources,
      (s, at) =>
        obj(p, at, s, (o) => {
          str(p, `${at}.name`, o.name);
          count(p, `${at}.visitors`, o.visitors);
        }),
      true,
    );
    finance(p, r.finance);
  });
  return p;
}
