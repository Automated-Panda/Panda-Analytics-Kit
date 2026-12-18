// The statements feed (contract v1): an app's finished monthly money, for Panda HQ's Partnerships.
//
// The app works out its own split, by its own rules, and this sends the answer. HQ never recomputes it.
// What the kit does insist on is that every month ADDS UP, because a wrong figure here becomes money:
//
//   profitMinor            = revenueMinor - sum(costs)
//   sum(people.shareMinor) = profitMinor + carriedInMinor - carriedOutMinor          (the month's own carry)
//   person.dueMinor        = shareMinor + carriedInMinor - carriedOutMinor + paidBackMinor + absorbedMinor
//
// A month that doesn't is left out and named in `problems`; the good months still go.
import { checkBearer } from "./stats.js";
/** The shared kinds of cost, so HQ can compare apps. The label is the app's own wording. */
export const COST_TYPES = ["payment_fees", "refunds", "hosting", "software", "data", "marketing", "other"];
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_COSTS = 200;
const MAX_PEOPLE = 50;
export const isMonth = (v) => typeof v === "string" && MONTH.test(v);
const nextMonth = (m) => {
    const [y, n] = m.split("-").map(Number);
    return n === 12 ? `${String(y + 1).padStart(4, "0")}-01` : `${m.slice(0, 4)}-${String(n + 1).padStart(2, "0")}`;
};
/** Every month in [from, to). */
export function monthsBetween(from, to) {
    const out = [];
    for (let m = from; m < to; m = nextMonth(m))
        out.push(m);
    return out;
}
const isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const isMinor = (v) => typeof v === "number" && Number.isSafeInteger(v);
const isText = (v) => typeof v === "string" && v.trim() !== "";
const isDay = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const isHttps = (v) => {
    try {
        return new URL(v).protocol === "https:";
    }
    catch {
        return false;
    }
};
const plus = (items, n) => items.reduce((sum, t) => sum + n(t), 0);
/** Everything wrong with one month, as plain lines. Empty when it is well formed and adds up. */
export function checkStatementMonth(value) {
    if (!isObj(value))
        return ["expected an object"];
    const m = value;
    const p = [];
    const minor = (at, v) => {
        if (!isMinor(v))
            p.push(`${at}: expected a whole number of minor units`);
    };
    if (!isMonth(m.month))
        p.push("month: expected YYYY-MM");
    if (m.status !== "open" && m.status !== "closed")
        p.push('status: expected "open" or "closed"');
    if (m.status === "closed" && !isDay(m.closedOn))
        p.push("closedOn: a closed month needs a YYYY-MM-DD");
    if (m.status === "open" && m.closedOn !== null)
        p.push("closedOn: expected null in an open month");
    if (m.url !== null && !(typeof m.url === "string" && isHttps(m.url)))
        p.push("url: expected an https address or null");
    minor("revenueMinor", m.revenueMinor);
    minor("profitMinor", m.profitMinor);
    minor("carriedInMinor", m.carriedInMinor);
    minor("carriedOutMinor", m.carriedOutMinor);
    if (!Array.isArray(m.costs) || m.costs.length > MAX_COSTS)
        p.push(`costs: expected a list of at most ${MAX_COSTS}`);
    else {
        const seen = new Set();
        m.costs.forEach((c, i) => {
            const at = `costs[${i}]`;
            if (!isObj(c))
                return void p.push(`${at}: expected an object`);
            if (!isText(c.key))
                p.push(`${at}.key: expected text`);
            else if (seen.has(c.key))
                p.push(`${at}.key: "${c.key}" appears twice`);
            else
                seen.add(c.key);
            if (!isText(c.label))
                p.push(`${at}.label: expected text`);
            if (!COST_TYPES.includes(c.type))
                p.push(`${at}.type: expected one of ${COST_TYPES.join(", ")}`);
            minor(`${at}.amountMinor`, c.amountMinor);
        });
    }
    if (!Array.isArray(m.people) || m.people.length === 0 || m.people.length > MAX_PEOPLE)
        p.push(`people: expected a list of 1 to ${MAX_PEOPLE}`);
    else {
        const seen = new Set();
        m.people.forEach((v, i) => {
            const at = `people[${i}]`;
            if (!isObj(v))
                return void p.push(`${at}: expected an object`);
            if (!isText(v.key))
                p.push(`${at}.key: expected text`);
            else if (v.key.includes("@"))
                p.push(`${at}.key: use the app's id, never an email`);
            else if (seen.has(v.key))
                p.push(`${at}.key: "${v.key}" appears twice`);
            else
                seen.add(v.key);
            if (!isText(v.name))
                p.push(`${at}.name: expected text`);
            if (typeof v.you !== "boolean")
                p.push(`${at}.you: expected true or false`);
            for (const k of ["shareMinor", "carriedInMinor", "carriedOutMinor", "paidBackMinor", "dueMinor"])
                minor(`${at}.${k}`, v[k]);
            if (isMinor(v.paidBackMinor) && v.paidBackMinor < 0)
                p.push(`${at}.paidBackMinor: expected 0 or more`);
            if (isMinor(v.dueMinor) && v.dueMinor < 0)
                p.push(`${at}.dueMinor: expected 0 or more (send a loss as carriedOutMinor or absorbedMinor)`);
            if (v.absorbedMinor !== undefined) {
                minor(`${at}.absorbedMinor`, v.absorbedMinor);
                if (isMinor(v.absorbedMinor) && v.absorbedMinor < 0)
                    p.push(`${at}.absorbedMinor: expected 0 or more`);
                if (isMinor(v.absorbedMinor) && v.absorbedMinor > 0 && v.dueMinor !== 0)
                    p.push(`${at}.absorbedMinor: only with a dueMinor of 0`);
            }
            if (v.paidOn !== null && !isDay(v.paidOn))
                p.push(`${at}.paidOn: expected YYYY-MM-DD or null`);
            if (m.status === "open" && v.paidOn !== null)
                p.push(`${at}.paidOn: an open month can't be paid`);
        });
        if (m.people.filter((v) => isObj(v) && v.you === true).length !== 1)
            p.push("people: exactly one needs you: true");
    }
    // The sums only mean something once the parts are numbers.
    if (p.length)
        return p;
    const costs = plus(m.costs, (c) => c.amountMinor);
    if (m.revenueMinor - costs !== m.profitMinor)
        p.push(`profitMinor: ${m.revenueMinor} in less ${costs} of costs is ${m.revenueMinor - costs}, but it says ${m.profitMinor}`);
    const shares = plus(m.people, (v) => v.shareMinor);
    const toSplit = m.profitMinor + m.carriedInMinor - m.carriedOutMinor;
    if (shares !== toSplit)
        p.push(`people: the shares add up to ${shares}, but there is ${toSplit} to split`);
    for (const v of m.people) {
        const due = v.shareMinor + v.carriedInMinor - v.carriedOutMinor + v.paidBackMinor + (v.absorbedMinor ?? 0);
        if (due !== v.dueMinor)
            p.push(`people "${v.key}": dueMinor should be ${due}, but it says ${v.dueMinor}`);
    }
    return p;
}
/** Only the contract's own fields, so nothing else an app has on its rows (a customer's name, say) is sent. */
const tidy = (m) => ({
    month: m.month,
    status: m.status,
    closedOn: m.closedOn,
    revenueMinor: m.revenueMinor,
    costs: m.costs.map((c) => ({ key: c.key, label: c.label, type: c.type, amountMinor: c.amountMinor })),
    profitMinor: m.profitMinor,
    carriedInMinor: m.carriedInMinor,
    carriedOutMinor: m.carriedOutMinor,
    people: m.people.map((v) => ({
        key: v.key,
        name: v.name,
        you: v.you,
        shareMinor: v.shareMinor,
        carriedInMinor: v.carriedInMinor,
        carriedOutMinor: v.carriedOutMinor,
        paidBackMinor: v.paidBackMinor,
        // Only when there is one, so every other month reads exactly as it did.
        ...(v.absorbedMinor ? { absorbedMinor: v.absorbedMinor } : {}),
        dueMinor: v.dueMinor,
        paidOn: v.paidOn,
    })),
    url: m.url,
});
/** Builds the response. Pure. Throws only when the currency or the list itself is unusable. */
export function buildStatements(range, value) {
    const currency = typeof value?.currency === "string" ? value.currency.trim().toUpperCase() : "";
    if (!/^[A-Z]{3}$/.test(currency))
        throw new Error("currency: expected an ISO 4217 code such as USD");
    if (!Array.isArray(value.months))
        throw new Error("months: expected a list");
    const problems = [];
    const times = new Map();
    for (const m of value.months)
        if (isMonth(m?.month))
            times.set(m.month, (times.get(m.month) ?? 0) + 1);
    const months = [];
    const twice = new Set();
    for (const m of value.months) {
        const month = isMonth(m?.month) ? m.month : null;
        if (month && (month < range.from || month >= range.to))
            continue;
        if (month && times.get(month) > 1) {
            // Which one is right isn't ours to guess.
            if (!twice.has(month))
                problems.push({ month, problem: "sent more than once" });
            twice.add(month);
            continue;
        }
        const wrong = checkStatementMonth(m);
        if (wrong.length)
            problems.push({ month, problem: wrong.join("; ") });
        else
            months.push(tidy(m));
    }
    months.sort((a, b) => a.month.localeCompare(b.month));
    return { version: 1, from: range.from, to: range.to, currency, months, problems };
}
const NO_STORE = { "Cache-Control": "no-store" };
const fail = (status, error) => Response.json({ error }, { status, headers: NO_STORE });
const MAX_BODY = 4096;
function parseMarkPaid(text, mark) {
    let v;
    try {
        v = JSON.parse(text);
    }
    catch {
        return "expected JSON";
    }
    if (!isObj(v))
        return "expected an object";
    const { month, person, paidOn, expectedMinor } = v;
    if (!isMonth(month))
        return "month must be YYYY-MM";
    if (!isMinor(expectedMinor))
        return "expectedMinor must be a whole number";
    if (mark === "month")
        return person === null && paidOn === null ? { month, person, paidOn, expectedMinor } : "person and paidOn must be null";
    if (!isText(person))
        return "person must be a key";
    if (!isDay(paidOn))
        return "paidOn must be YYYY-MM-DD";
    // Two days' grace covers every time zone; anything past that is a mistyped year.
    if (paidOn > new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10))
        return "paidOn is in the future";
    return { month, person, paidOn, expectedMinor };
}
/**
 * GET ?from=YYYY-MM&to=YYYY-MM (to exclusive) for Panda HQ, and with `payouts` a POST that marks one paid.
 * Export the same handler as both GET and POST.
 */
export function statementsHandler(options) {
    const maxMonths = options.maxMonths ?? 36;
    const onError = options.onError ?? ((what, err) => console.error(`[statements] ${what}:`, err instanceof Error ? err.message : "error"));
    const readMonth = async (month) => {
        const range = { from: month, to: nextMonth(month) };
        return buildStatements(range, await options.read({ ...range, months: [month] })).months[0] ?? null;
    };
    const markPaid = async (req, payouts) => {
        const text = await req.text();
        if (text.length > MAX_BODY)
            return fail(413, "too large");
        const input = parseMarkPaid(text, payouts.mark);
        if (typeof input === "string")
            return fail(400, input);
        const done = (month) => Response.json({ version: 1, month }, { headers: NO_STORE });
        try {
            const before = await readMonth(input.month);
            if (!before)
                return fail(409, "The app can't read that month right now.");
            if (payouts.mark === "person") {
                const person = before.people.find((v) => v.key === input.person);
                if (!person)
                    return fail(409, "That person isn't in that month.");
                if (before.status !== "closed")
                    return fail(409, "That month is still open.");
                if (person.dueMinor !== input.expectedMinor)
                    return fail(409, "The amount has changed. Refresh and check it.");
                // Pressed twice, or a retry after a lost answer.
                if (person.paidOn === input.paidOn)
                    return done(before);
                if (person.paidOn !== null)
                    return fail(409, `It's already marked paid on ${person.paidOn}.`);
            }
            else {
                if (plus(before.people, (v) => v.dueMinor) !== input.expectedMinor)
                    return fail(409, "The amounts have changed. Refresh and check them.");
                if (before.status === "closed")
                    return done(before);
            }
            const result = await payouts.markPaid(input);
            if (!result.ok)
                return fail(409, result.error);
        }
        catch (err) {
            onError("marking paid failed", err);
            return fail(500, "The app couldn't mark that paid.");
        }
        try {
            return done(await readMonth(input.month));
        }
        catch (err) {
            onError("marked paid, but couldn't read it back", err);
            return done(null);
        }
    };
    return async (req) => {
        const token = options.token?.trim();
        if (!token)
            return fail(500, "statements not configured");
        if (!(await checkBearer(req.headers.get("authorization"), token)))
            return new Response(null, { status: 401, headers: NO_STORE });
        if (req.method === "POST")
            return options.payouts ? markPaid(req, options.payouts) : fail(405, "payouts are marked in the app");
        if (req.method !== "GET")
            return fail(405, "GET only");
        const params = new URL(req.url).searchParams;
        const from = params.get("from");
        const to = params.get("to");
        if (!isMonth(from) || !isMonth(to))
            return fail(400, "from and to must be YYYY-MM");
        if (to <= from)
            return fail(400, "to must be after from");
        const span = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5)) - Number(from.slice(5));
        if (span > maxMonths)
            return fail(400, `range is at most ${maxMonths} months`);
        try {
            const body = buildStatements({ from, to }, await options.read({ from, to, months: monthsBetween(from, to) }));
            if (options.payouts)
                body.payouts = { mark: options.payouts.mark, notice: options.payouts.notice };
            if (body.problems.length)
                onError("months left out", new Error(body.problems.map((x) => `${x.month ?? "?"}: ${x.problem}`).join(" | ")));
            return Response.json(body, { headers: NO_STORE });
        }
        catch (err) {
            onError("failed", err);
            return fail(500, "statements unavailable");
        }
    };
}
