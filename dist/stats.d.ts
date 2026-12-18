import { type Campaign, type Current, type Finance, type FinanceMonth, type SignupSource, type StatsDay, type StatsResponse } from "./contract.js";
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
/**
 * The months the app's `finance` callback is asked for: every calendar month that overlaps the
 * request's [from, to). `from` is the first of the first month and `to` the first of the month after
 * the last (exclusive, like the feed's own `to`), so a whole month is always asked for whole.
 */
export type FinanceRange = {
    from: string;
    to: string;
    /** `${from}T00:00:00.000Z`, for timestamptz comparisons. */
    fromIso: string;
    toIso: string;
    /** Every month in [from, to), YYYY-MM, ascending. */
    months: string[];
};
/** What the app's `finance` callback returns: amounts in minor units, any months in any order. */
export type FinanceInput = {
    currency: string;
    months: FinanceMonth[];
};
/** The whole calendar months that overlap the days [from, to). Both are YYYY-MM-DD, `to` after `from`. */
export declare function financeRange(from: string, to: string): FinanceRange;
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
export declare function cleanFinance(value: unknown, months: string[]): {
    finance: Finance | null;
    dropped: string[];
    error?: string;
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
    /**
     * The app's own monthly revenue and expenses (v0.3), for Panda HQ's Partnerships. Called with the
     * whole calendar months overlapping the request (see `FinanceRange`); return amounts in minor
     * units, or null for "nothing to report". Without this option the feed is exactly v0.2's. If it
     * throws or returns a malformed block, the block is left out with a note and an `onError` log;
     * the rest of the feed is still served.
     */
    finance?: (range: FinanceRange) => Promise<FinanceInput | null> | FinanceInput | null;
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
    /** Already checked (see `cleanFinance`). Absent or null: no `finance` key at all. */
    finance?: Finance | null;
}): StatsResponse;
/**
 * GET /api/stats?from=YYYY-MM-DD&to=YYYY-MM-DD (to exclusive) for Panda HQ, in contract v1. Counts
 * only, never a name or an email. A store that can't be read leaves visitors out with a note rather
 * than failing the feed; an `extra` that throws is a 500.
 */
export declare function statsHandler(options: StatsHandlerOptions): (req: Request) => Promise<Response>;
