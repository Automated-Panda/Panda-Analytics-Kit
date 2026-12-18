import { checkStatsResponse, } from "./contract.js";
import { safeEqual } from "./hash.js";
const DAY_MS = 86_400_000;
const TOP_PAGES = 50;
/** A strict YYYY-MM-DD as its UTC midnight in ms, or null. */
export function parseDay(v) {
    if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v))
        return null;
    const t = Date.parse(`${v}T00:00:00Z`);
    if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== v)
        return null;
    return t;
}
/** Every day in [from, to). */
export function daysBetween(from, to) {
    const out = [];
    const end = parseDay(to);
    for (let t = parseDay(from); t < end; t += DAY_MS)
        out.push(new Date(t).toISOString().slice(0, 10));
    return out;
}
/** Constant-time check of `Authorization: Bearer <token>`. The token is trimmed; the scheme matches in any case. */
export async function checkBearer(header, token) {
    const want = token?.trim();
    if (!want || !header)
        return false;
    const given = /^bearer\s+(.+)$/i.exec(header)?.[1]?.trim();
    if (!given)
        return false;
    return safeEqual(given, want);
}
/** The whole calendar months that overlap the days [from, to). Both are YYYY-MM-DD, `to` after `from`. */
export function financeRange(from, to) {
    const lastDay = new Date(parseDay(to) - DAY_MS).toISOString();
    const first = from.slice(0, 7);
    const last = lastDay.slice(0, 7);
    const months = [];
    let [y, m] = first.split("-").map(Number);
    for (let cur = first; cur <= last;) {
        months.push(cur);
        m += 1;
        if (m > 12)
            (m = 1), (y += 1);
        cur = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
    }
    const after = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-01`;
    return { from: `${first}-01`, to: after, fromIso: `${first}-01T00:00:00.000Z`, toIso: `${after}T00:00:00.000Z`, months };
}
const CURRENCY = /^[A-Z]{3}$/;
const isMinor = (v) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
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
export function cleanFinance(value, months) {
    const dropped = [];
    const refuse = (error) => ({ finance: null, dropped, error });
    if (value === null || value === undefined)
        return { finance: null, dropped };
    if (typeof value !== "object" || Array.isArray(value))
        return refuse("finance: expected an object");
    const v = value;
    const currency = typeof v.currency === "string" ? v.currency.trim().toUpperCase() : "";
    if (!CURRENCY.test(currency))
        return refuse(`finance.currency: expected an ISO 4217 code such as GBP (got ${JSON.stringify(v.currency)})`);
    if (!Array.isArray(v.months))
        return refuse("finance.months: expected an array");
    const wanted = new Set(months);
    const byMonth = new Map();
    for (const [i, m] of v.months.entries()) {
        if (typeof m !== "object" || m === null || Array.isArray(m)) {
            dropped.push(`months[${i}]: not an object`);
            continue;
        }
        const o = m;
        if (typeof o.month !== "string" || !wanted.has(o.month)) {
            dropped.push(`months[${i}]: ${JSON.stringify(o.month)} is not a YYYY-MM month in the range asked for`);
            continue;
        }
        for (const k of ["revenueMinor", "expensesMinor"]) {
            if (!isMinor(o[k]))
                return refuse(`finance.months[${i}].${k} (${o.month}): expected a whole number of minor units >= 0 (got ${JSON.stringify(o[k])})`);
        }
        if (byMonth.has(o.month))
            return refuse(`finance.months: ${o.month} appears more than once`);
        byMonth.set(o.month, { month: o.month, revenueMinor: o.revenueMinor, expensesMinor: o.expensesMinor });
    }
    return { finance: { currency, months: [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month)) }, dropped };
}
const NO_STORE = { "Cache-Control": "no-store" };
const OK_HEADERS = { "Cache-Control": "private, max-age=300" };
const fail = (status, error, extra = {}) => Response.json({ error, ...extra }, { status, headers: NO_STORE });
const sortDesc = (items, n, key) => [...items].sort((a, b) => n(b) - n(a) || key(a).localeCompare(key(b)));
function prettyDay(day) {
    return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
/** Builds the response from the parts. Pure, so tests can call it without a request. */
export function buildStats(input) {
    const { from, to, countedSince, visits, extra } = input;
    const extraDays = extra.days instanceof Map ? extra.days : new Map(Object.entries(extra.days ?? {}));
    const counted = visits !== null && to > countedSince;
    const days = daysBetween(from, to).map((date) => {
        const e = extraDays.get(date) ?? {};
        const day = {
            date,
            signups: e.signups ?? 0,
            confirmed: e.confirmed ?? 0,
            checkoutStarted: e.checkoutStarted ?? 0,
            purchases: e.purchases ?? 0,
            revenueCents: e.revenueCents ?? 0,
        };
        if (visits && date >= countedSince)
            day.visitors = visits.visitorsByDay.get(date) ?? 0;
        if (e.signupsVi !== undefined)
            day.signupsVi = e.signupsVi;
        if (e.renewals !== undefined)
            day.renewals = e.renewals;
        return day;
    });
    const notes = [...(extra.notes ?? [])];
    if (!visits)
        notes.push("Visitor counts unavailable for this range");
    else if (from < countedSince)
        notes.push(`Visitors, pages and sources are people who used the page, counted from ${prettyDay(countedSince)}`);
    const response = {
        version: 1,
        from,
        to,
        days,
        signupSources: sortDesc(extra.signupSources ?? [], (s) => s.signups, (s) => s.source),
        current: { payingCustomers: 0, activeSubscriptions: 0, mrrCents: 0, ...extra.current },
    };
    if (notes.length)
        response.notes = notes;
    if (extra.campaigns)
        response.campaigns = extra.campaigns;
    if (counted) {
        response.pages = sortDesc(visits.pages.filter((p) => p.views > 0), (p) => p.views, (p) => p.path).slice(0, TOP_PAGES);
        response.sources = sortDesc(visits.sources.filter((s) => s.visitors > 0), (s) => s.visitors, (s) => s.name);
    }
    if (input.finance)
        response.finance = input.finance;
    return response;
}
function isProduction() {
    const env = globalThis.process?.env;
    return env?.NODE_ENV === "production";
}
/**
 * GET /api/stats?from=YYYY-MM-DD&to=YYYY-MM-DD (to exclusive) for Panda HQ, in contract v1. Counts
 * only, never a name or an email. A store that can't be read leaves visitors out with a note rather
 * than failing the feed; an `extra` that throws is a 500.
 */
export function statsHandler(options) {
    const maxDays = options.maxDays ?? 120;
    const validate = options.validate ?? !isProduction();
    const onError = options.onError ?? ((what, err) => console.error(`[stats] ${what}:`, err instanceof Error ? err.message : "error"));
    if (parseDay(options.countedSince) === null)
        throw new Error("statsHandler: countedSince must be YYYY-MM-DD");
    return async (req) => {
        const token = options.token?.trim();
        if (!token)
            return fail(500, "stats not configured");
        if (!(await checkBearer(req.headers.get("authorization"), token)))
            return new Response(null, { status: 401, headers: NO_STORE });
        const params = new URL(req.url).searchParams;
        const from = params.get("from") ?? "";
        const to = params.get("to") ?? "";
        const fromMs = parseDay(from);
        const toMs = parseDay(to);
        if (fromMs === null || toMs === null)
            return fail(400, "from and to must be YYYY-MM-DD");
        if (toMs <= fromMs)
            return fail(400, "to must be after from");
        if ((toMs - fromMs) / DAY_MS > maxDays)
            return fail(400, `range is at most ${maxDays} days`);
        const range = {
            from,
            to,
            fromIso: new Date(fromMs).toISOString(),
            toIso: new Date(toMs).toISOString(),
            days: daysBetween(from, to),
        };
        const since = options.countedSince;
        const readVisits = async () => {
            // Nothing before countedSince is read: those days were counted some other way.
            if (to <= since)
                return { visitorsByDay: new Map(), pages: [], sources: [] };
            try {
                return await options.store.read({ from: from > since ? from : since, to });
            }
            catch (err) {
                onError("visitor counts unavailable", err);
                return null;
            }
        };
        const finance = options.finance;
        const readFinance = async () => {
            if (!finance)
                return { finance: null, failed: false };
            const fr = financeRange(from, to);
            let raw;
            try {
                raw = await finance(fr);
            }
            catch (err) {
                onError("finance unavailable", err);
                return { finance: null, failed: true };
            }
            const checked = cleanFinance(raw, fr.months);
            if (checked.dropped.length)
                onError("finance months dropped", new Error(checked.dropped.join("; ")));
            if (checked.error) {
                onError("finance refused", new Error(checked.error));
                return { finance: null, failed: true };
            }
            return { finance: checked.finance, failed: false };
        };
        let body;
        try {
            const [visits, extra, money] = await Promise.all([readVisits(), options.extra ? options.extra(range) : {}, readFinance()]);
            const withNote = money.failed ? { ...extra, notes: [...(extra.notes ?? []), "Finance unavailable for this range"] } : extra;
            body = buildStats({ from, to, countedSince: since, visits, extra: withNote, finance: money.finance });
        }
        catch (err) {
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
