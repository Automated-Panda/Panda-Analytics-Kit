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
/** Visits in Supabase, through the RPC functions in sql/visits.sql + sql/supabase-lockdown.sql. */
export function supabaseStore(client) {
    return {
        async record(v) {
            await call(client, "record_visit", { p_day: v.day, p_visitor_hash: v.visitorHash, p_path: v.path, p_channel: v.channel });
        },
        async read({ from, to }) {
            await call(client, "rollup_daily_visits");
            const range = { p_from: from, p_to: to };
            const [visitors, pages, sources] = await Promise.all([
                call(client, "visitor_counts", range),
                call(client, "page_counts", range),
                call(client, "source_counts", range),
            ]);
            return totals(rows(visitors), rows(pages), rows(sources));
        },
    };
}
/** Visits in any Postgres (Neon for MCA Vault and LeadDrawer), through the functions in sql/visits.sql. */
export function postgresStore(query) {
    const q = async (text, params) => [...(await query(text, params))];
    return {
        async record(v) {
            await q("select public.record_visit($1::date, $2::text, $3::text, $4::text)", [v.day, v.visitorHash, v.path, v.channel]);
        },
        async read({ from, to }) {
            await q("select * from public.rollup_daily_visits()", []);
            const [visitors, pages, sources] = await Promise.all([
                q("select to_char(day, 'YYYY-MM-DD') as day, visitors from public.visitor_counts($1::date, $2::date)", [from, to]),
                q("select path, views from public.page_counts($1::date, $2::date)", [from, to]),
                q("select channel, visitors from public.source_counts($1::date, $2::date)", [from, to]),
            ]);
            return totals(visitors, pages, sources);
        },
    };
}
