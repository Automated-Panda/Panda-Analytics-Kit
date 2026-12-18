/** The shared kinds of cost, so HQ can compare apps. The label is the app's own wording. */
export declare const COST_TYPES: readonly ["payment_fees", "refunds", "hosting", "software", "data", "marketing", "other"];
export type CostType = (typeof COST_TYPES)[number];
/** Amounts are whole numbers in the currency's minor units (cents, pence) everywhere below. */
export type StatementCost = {
    /** Stable within the app, unique within the month, e.g. "stripe-fees". */
    key: string;
    label: string;
    type: CostType;
    /** Positive is a cost; negative is a credit. */
    amountMinor: number;
};
export type StatementPerson = {
    /** The app's own stable id for them. Never an email. */
    key: string;
    name: string;
    /** True for the person whose Panda HQ reads this, and only for them. */
    you: boolean;
    /** Their part of this month before their own carry. Negative when the month lost them money. */
    shareMinor: number;
    /** Brought in from their last month, when the app carries per person. Usually zero or negative. */
    carriedInMinor: number;
    /** Left over for their next month, when the app carries per person. */
    carriedOutMinor: number;
    /** Costs they paid themselves, given back on top. Not income. */
    paidBackMinor: number;
    /**
     * A loss they take in this month and never carry: above 0, and then `dueMinor` is 0 (v0.6). For an app where
     * somebody, usually the owner, stands the loss. Leave it out when there isn't one.
     */
    absorbedMinor?: number;
    /** What they are paid for the month, the paid-back costs included. Never negative: a loss is carried or absorbed. */
    dueMinor: number;
    /** YYYY-MM-DD once the app has it marked paid. Always null in an open month. */
    paidOn: string | null;
};
export type StatementMonth = {
    /** YYYY-MM */
    month: string;
    /** "open" figures are so far and can move. "closed" ones shouldn't change again. */
    status: "open" | "closed";
    /** YYYY-MM-DD for a closed month, null for an open one. */
    closedOn: string | null;
    /** Money in, before refunds and fees (those are costs). */
    revenueMinor: number;
    costs: StatementCost[];
    /** The app's own profit figure, checked against the two above. */
    profitMinor: number;
    /** Carry taken off (or added to) the whole month before it is split, when the app carries that way. Else 0. */
    carriedInMinor: number;
    carriedOutMinor: number;
    people: StatementPerson[];
    /** The month's page in the app, https, or null. */
    url: string | null;
};
export type Statements = {
    currency: string;
    months: StatementMonth[];
};
export type StatementProblem = {
    month: string | null;
    problem: string;
};
export type StatementsResponse = {
    version: 1;
    /** YYYY-MM, inclusive. */
    from: string;
    /** YYYY-MM, exclusive. */
    to: string;
    currency: string;
    /** Ascending, each month at most once. A month with nothing to say is absent, never a false zero. */
    months: StatementMonth[];
    /** Months the app sent that didn't add up, and why. Empty when all is well. */
    problems: StatementProblem[];
    /** Present when HQ may mark payouts paid (v0.5). Absent: the app is the only place to do it. */
    payouts?: PayoutMarking;
};
/** How the app records payouts. */
export type PayoutMarking = {
    /** "person": one person in a closed month. "month": the whole month at once, which also closes it. */
    mark: "person" | "month";
    /** Anything pressing it sets off that he should know first, e.g. "Emails the other owners." */
    notice: string | null;
};
/** What HQ posts to mark a payout paid. The app stays the only record of it. */
export type MarkPaidRequest = {
    /** YYYY-MM */
    month: string;
    /** The person's key for "person"; null for "month". */
    person: string | null;
    /** YYYY-MM-DD for "person"; null for "month", where the app uses its own day. */
    paidOn: string | null;
    /** What HQ was showing: that person's dueMinor, or everybody's added up for "month". Refused if it has moved. */
    expectedMinor: number;
};
/** `month` is the month as the app now has it, or null if it was saved but couldn't be read back. */
export type MarkPaidResponse = {
    version: 1;
    month: StatementMonth | null;
};
export declare const isMonth: (v: unknown) => v is string;
/** Every month in [from, to). */
export declare function monthsBetween(from: string, to: string): string[];
/** Everything wrong with one month, as plain lines. Empty when it is well formed and adds up. */
export declare function checkStatementMonth(value: unknown): string[];
/** Builds the response. Pure. Throws only when the currency or the list itself is unusable. */
export declare function buildStatements(range: {
    from: string;
    to: string;
}, value: Statements): StatementsResponse;
export type StatementsRange = {
    /** YYYY-MM, inclusive. */
    from: string;
    /** YYYY-MM, exclusive. */
    to: string;
    months: string[];
};
export type StatementsHandlerOptions = {
    /** STATEMENTS_API_TOKEN, its own token and not the stats one. Missing: every request is a 500. */
    token: string | undefined;
    /** The app's months in the range, closed ones as they were stored. Throwing is a 500. */
    read: (range: StatementsRange) => Promise<Statements> | Statements;
    /**
     * Lets HQ mark payouts paid, through a POST to the same address (v0.5). The kit has already checked the
     * token, that the month is readable and in the right state, and that the amount is what HQ was showing.
     * Do it through the app's own function, with its own checks and lock: return `{ ok: false, error }` in
     * plain words when it refuses. Leave this out and a POST is a 405.
     */
    payouts?: PayoutMarking & {
        markPaid: (input: MarkPaidRequest) => Promise<{
            ok: true;
        } | {
            ok: false;
            error: string;
        }>;
    };
    /** Longest range, in months. Default 36. */
    maxMonths?: number;
    /** A failure worth logging. Default: console.error with the error's message only. */
    onError?: (what: string, err: unknown) => void;
};
/**
 * GET ?from=YYYY-MM&to=YYYY-MM (to exclusive) for Panda HQ, and with `payouts` a POST that marks one paid.
 * Export the same handler as both GET and POST.
 */
export declare function statementsHandler(options: StatementsHandlerOptions): (req: Request) => Promise<Response>;
