// Panda HQ's stats contract, version 1. The authority is Panda HQ's
// apps/hq/src/lib/analytics/stats-contract.ts (zod). These types mirror it field for field, and
// checkStatsResponse is a dependency-free check of the same rules; test/contract.test.ts holds a copy
// of HQ's zod schema and proves the two agree. If HQ's contract changes, change both.
const isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const isCount = (v) => typeof v === "number" && Number.isInteger(v) && v >= 0;
function count(p, at, v, opts = {}) {
    if (v === undefined && opts.optional)
        return;
    if (v === null && opts.nullable)
        return;
    if (!isCount(v))
        p.push(`${at}: expected a whole number >= 0`);
}
function str(p, at, v, opts = {}) {
    if (v === null && opts.nullable)
        return;
    if (typeof v !== "string")
        p.push(`${at}: expected a string`);
}
function arr(p, at, v, each, optional = false) {
    if (v === undefined && optional)
        return;
    if (!Array.isArray(v))
        return void p.push(`${at}: expected an array`);
    v.forEach((item, i) => each(item, `${at}[${i}]`));
}
function obj(p, at, v, body) {
    if (!isObj(v))
        return void p.push(`${at}: expected an object`);
    body(v);
}
function campaignCounts(p, at, v) {
    obj(p, at, v, (o) => {
        for (const k of ["sent", "delivered", "bounced", "complained", "clicked", "cameBack", "imported", "addedCars", "unsubscribed"])
            count(p, `${at}.${k}`, o[k]);
        count(p, `${at}.opened`, o.opened, { nullable: true });
        count(p, `${at}.startedVi`, o.startedVi, { optional: true });
    });
}
const CURRENCY = /^[A-Z]{3}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
function finance(p, v) {
    if (v === undefined)
        return;
    obj(p, "$.finance", v, (f) => {
        if (typeof f.currency !== "string" || !CURRENCY.test(f.currency))
            p.push("$.finance.currency: expected an upper-case ISO 4217 code");
        let last = "";
        arr(p, "$.finance.months", f.months, (m, at) => obj(p, at, m, (o) => {
            if (typeof o.month !== "string" || !MONTH.test(o.month))
                p.push(`${at}.month: expected YYYY-MM`);
            else if (o.month <= last)
                p.push(`${at}.month: expected months ascending, each once`);
            else
                last = o.month;
            count(p, `${at}.revenueMinor`, o.revenueMinor);
            count(p, `${at}.expensesMinor`, o.expensesMinor);
        }));
    });
}
/**
 * Every way `value` breaks contract v1, as "path: problem" lines; empty when it fits. Like zod's
 * default objects, unknown keys are allowed (HQ strips them).
 */
export function checkStatsResponse(value) {
    const p = [];
    obj(p, "$", value, (r) => {
        if (r.version !== 1)
            p.push("$.version: expected 1");
        str(p, "$.from", r.from);
        str(p, "$.to", r.to);
        arr(p, "$.days", r.days, (d, at) => obj(p, at, d, (o) => {
            str(p, `${at}.date`, o.date);
            for (const k of ["signups", "confirmed", "checkoutStarted", "purchases", "revenueCents"])
                count(p, `${at}.${k}`, o[k]);
            for (const k of ["visitors", "signupsVi", "renewals"])
                count(p, `${at}.${k}`, o[k], { optional: true });
        }));
        arr(p, "$.signupSources", r.signupSources, (s, at) => obj(p, at, s, (o) => {
            str(p, `${at}.source`, o.source);
            str(p, `${at}.medium`, o.medium, { nullable: true });
            count(p, `${at}.signups`, o.signups);
        }));
        obj(p, "$.current", r.current, (o) => {
            for (const k of ["payingCustomers", "activeSubscriptions", "mrrCents"])
                count(p, `$.current.${k}`, o[k]);
            for (const k of ["viPlayers", "viPlaythroughs"])
                count(p, `$.current.${k}`, o[k], { optional: true });
        });
        arr(p, "$.notes", r.notes, (n, at) => str(p, at, n), true);
        arr(p, "$.campaigns", r.campaigns, (c, at) => obj(p, at, c, (o) => {
            str(p, `${at}.id`, o.id);
            str(p, `${at}.name`, o.name);
            str(p, `${at}.startedAt`, o.startedAt, { nullable: true });
            str(p, `${at}.lastSentAt`, o.lastSentAt, { nullable: true });
            campaignCounts(p, `${at}.totals`, o.totals);
            arr(p, `${at}.variants`, o.variants, (vv, vat) => obj(p, vat, vv, (vo) => {
                str(p, `${vat}.key`, vo.key);
                str(p, `${vat}.label`, vo.label);
                campaignCounts(p, `${vat}.counts`, vo.counts);
            }));
        }), true);
        arr(p, "$.pages", r.pages, (g, at) => obj(p, at, g, (o) => {
            str(p, `${at}.path`, o.path);
            count(p, `${at}.views`, o.views);
        }), true);
        arr(p, "$.sources", r.sources, (s, at) => obj(p, at, s, (o) => {
            str(p, `${at}.name`, o.name);
            count(p, `${at}.visitors`, o.visitors);
        }), true);
        finance(p, r.finance);
    });
    return p;
}
