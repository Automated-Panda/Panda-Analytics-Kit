async function call(client, fn, args) {
    const { data, error } = await client.rpc(fn, args);
    if (error)
        throw new Error(`${fn}: ${error.message}`);
    return data;
}
const rows = (data) => (Array.isArray(data) ? data : []);
const day = (v) => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);
function totals(visitors, pages, sources) {
    return {
        visitorsByDay: new Map(visitors.map((r) => [day(r.day), Number(r.visitors) || 0])),
        pages: pages.map((r) => ({ path: String(r.path), views: Number(r.views) || 0 })),
        sources: sources.map((r) => ({ name: String(r.channel), visitors: Number(r.visitors) || 0 })),
    };
}
const SITE = /^[a-z0-9_-]{0,40}$/;
function siteOf(options) {
    const site = options?.site ?? "";
    if (!SITE.test(site)) {
        throw new Error(`@automatedpanda/stats: site must be lower case letters, digits, - or _, at most 40 characters (got ${JSON.stringify(site)})`);
    }
    return site;
}
/**
 * Visits in Supabase, through the RPC functions in sql/visits.sql + sql/supabase-lockdown.sql.
 * With a `site`, every call names it and read() rolls up that site only. Without one, the calls are
 * v0.1's and read() rolls up every site.
 */
export function supabaseStore(client, options) {
    const site = siteOf(options);
    const withSite = (args) => (site ? { ...args, p_site: site } : args);
    return {
        async record(v) {
            await call(client, "record_visit", withSite({ p_day: v.day, p_visitor_hash: v.visitorHash, p_path: v.path, p_channel: v.channel }));
        },
        async read({ from, to }) {
            if (site)
                await call(client, "rollup_daily_visits", { p_site: site });
            else
                await call(client, "rollup_daily_visits");
            const range = withSite({ p_from: from, p_to: to });
            const [visitors, pages, sources] = await Promise.all([
                call(client, "visitor_counts", range),
                call(client, "page_counts", range),
                call(client, "source_counts", range),
            ]);
            return totals(rows(visitors), rows(pages), rows(sources));
        },
    };
}
/**
 * Visits in any Postgres (Neon for MCA Vault and LeadDrawer), through the functions in sql/visits.sql.
 * `site` works as in supabaseStore.
 */
export function postgresStore(query, options) {
    const site = siteOf(options);
    const q = async (text, params) => [...(await query(text, params))];
    // Without a site: exactly v0.1's statements. With one: the same, plus the site as the last argument.
    const s = (n) => (site ? `, $${n}::text` : "");
    const p = (params) => (site ? [...params, site] : params);
    return {
        async record(v) {
            await q(`select public.record_visit($1::date, $2::text, $3::text, $4::text${s(5)})`, p([v.day, v.visitorHash, v.path, v.channel]));
        },
        async read({ from, to }) {
            await q(site ? "select * from public.rollup_daily_visits($1::text)" : "select * from public.rollup_daily_visits()", p([]));
            const [visitors, pages, sources] = await Promise.all([
                q(`select to_char(day, 'YYYY-MM-DD') as day, visitors from public.visitor_counts($1::date, $2::date${s(3)})`, p([from, to])),
                q(`select path, views from public.page_counts($1::date, $2::date${s(3)})`, p([from, to])),
                q(`select channel, visitors from public.source_counts($1::date, $2::date${s(3)})`, p([from, to])),
            ]);
            return totals(visitors, pages, sources);
        },
    };
}
