import type { Channel } from "./channels.js";
/** One counted look at a page. Nothing in it is about a person: a day's code, a path, a channel name. */
export type Visit = {
    /** UTC day, YYYY-MM-DD. */
    day: string;
    /** visitorHash(): 64 hex characters, meaningless after the day ends. */
    visitorHash: string;
    /** Normalised path (normalisePath), or null when the app counts the visitor but not the page. */
    path: string | null;
    /** Where the visitor came from. Only the visitor's first visit of the day decides it. */
    channel: Channel;
};
/** What the stats feed reads back for [from, to), `to` exclusive. */
export type VisitTotals = {
    /** Unique visitors per day; a day with nobody may be missing (the feed fills it with 0). */
    visitorsByDay: Map<string, number>;
    /** Page views per path over the whole range, any order (the feed sorts and keeps the top 50). */
    pages: {
        path: string;
        views: number;
    }[];
    /** Visitors per channel over the whole range, any order. */
    sources: {
        name: string;
        visitors: number;
    }[];
};
/**
 * Where visits live. Two methods, so an app on some other database can write its own in a few
 * lines; supabaseStore and postgresStore are the two the apps use.
 *
 * - record: count one visit. Idempotent per (day, visitorHash) for visitors and sources; every call
 *   is one page view. Called after the response has gone, so it may be slow but must not hang.
 * - read: the totals for a range. May tidy up first (both stores total finished days and delete
 *   hashes older than two days there, so no cron job is needed).
 */
export interface VisitStore {
    record(visit: Visit): Promise<void>;
    read(range: {
        from: string;
        to: string;
    }): Promise<VisitTotals>;
}
