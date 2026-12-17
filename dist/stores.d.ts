import type { VisitStore } from "./store.js";
type RpcResult = {
    data: unknown;
    error: {
        message: string;
    } | null;
};
/**
 * The part of a Supabase client the store uses. A service-role client (`createClient(url,
 * secretKey)` from @supabase/supabase-js): the functions are granted to service_role only.
 */
export type SupabaseRpcClient = {
    rpc(fn: string, args?: Record<string, unknown>): PromiseLike<RpcResult>;
};
/** Options both stores take. */
export type StoreOptions = {
    /**
     * Which site's rows to read and write, when several sites share one database and one set of
     * tables (the `site` column in sql/visits.sql). Lower case letters, digits, - and _, at most 40.
     * Default '': the only site in the database. Without it the stores make exactly v0.1's calls, so
     * they also work against a database still on v0.1's SQL.
     */
    site?: string;
};
/**
 * Visits in Supabase, through the RPC functions in sql/visits.sql + sql/supabase-lockdown.sql.
 * With a `site`, every call names it and read() rolls up that site only. Without one, the calls are
 * v0.1's and read() rolls up every site.
 */
export declare function supabaseStore(client: SupabaseRpcClient, options?: StoreOptions): VisitStore;
/**
 * Runs one parameterised statement ($1, $2...) and resolves to its rows. Every Postgres driver has
 * one:
 *   Neon:        (text, params) => sql.query(text, params)
 *   postgres.js: (text, params) => sql.unsafe(text, params)
 *   pg:          async (text, params) => (await pool.query(text, params)).rows
 */
export type PostgresQuery = (text: string, params: unknown[]) => Promise<readonly Record<string, unknown>[]> | PromiseLike<readonly Record<string, unknown>[]>;
/**
 * Visits in any Postgres (Neon for MCA Vault and LeadDrawer), through the functions in sql/visits.sql.
 * `site` works as in supabaseStore.
 */
export declare function postgresStore(query: PostgresQuery, options?: StoreOptions): VisitStore;
export {};
