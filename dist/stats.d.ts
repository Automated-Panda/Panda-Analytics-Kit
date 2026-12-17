import { type Campaign, type Current, type SignupSource, type StatsDay, type StatsResponse } from "./contract.js";
import type { VisitStore, VisitTotals } from "./store.js";
/** A strict YYYY-MM-DD as its UTC midnight in ms, or null. */
export declare function parseDay(v: string | null | undefined): number | null;
/** Every day in [from, to). */
export declare function daysBetween(from: string, to: string): string[];
/** Constant-time check of `Authorization: Bearer <token>`. The token is trimmed; the scheme matches in any case. */
export declare function checkBearer(header: string | null, token: string | undefined): Promise<boolean>;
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
/** Builds the response from the parts. Pure, so tests can call it without a request. */
export declare function buildStats(input: {
    from: string;
    to: string;
    countedSince: string;
    /** null when the store couldn't be read: visitors, pages and sources are then left out, with a note. */
    visits: VisitTotals | null;
    extra: StatsExtra;
}): StatsResponse;
/**
 * GET /api/stats?from=YYYY-MM-DD&to=YYYY-MM-DD (to exclusive) for Panda HQ, in contract v1. Counts
 * only, never a name or an email. A store that can't be read leaves visitors out with a note rather
 * than failing the feed; an `extra` that throws is a 500.
 */
export declare function statsHandler(options: StatsHandlerOptions): (req: Request) => Promise<Response>;
