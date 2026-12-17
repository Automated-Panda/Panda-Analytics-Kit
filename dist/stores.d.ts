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
/** Visits in Supabase, through the RPC functions in sql/visits.sql + sql/supabase-lockdown.sql. */
export declare function supabaseStore(client: SupabaseRpcClient): VisitStore;
/**
 * Runs one parameterised statement ($1, $2...) and resolves to its rows. Every Postgres driver has
 * one:
 *   Neon:        (text, params) => sql.query(text, params)
 *   postgres.js: (text, params) => sql.unsafe(text, params)
 *   pg:          async (text, params) => (await pool.query(text, params)).rows
 */
export type PostgresQuery = (text: string, params: unknown[]) => Promise<readonly Record<string, unknown>[]> | PromiseLike<readonly Record<string, unknown>[]>;
/** Visits in any Postgres (Neon for MCA Vault and LeadDrawer), through the functions in sql/visits.sql. */
export declare function postgresStore(query: PostgresQuery): VisitStore;
export {};
