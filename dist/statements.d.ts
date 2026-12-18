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
    /** What they are paid for the month, the paid-back costs included. Never negative. */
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
    /** Longest range, in months. Default 36. */
    maxMonths?: number;
    /** A failure worth logging. Default: console.error with the error's message only. */
    onError?: (what: string, err: unknown) => void;
};
/** GET /api/statements?from=YYYY-MM&to=YYYY-MM (to exclusive) for Panda HQ. */
export declare function statementsHandler(options: StatementsHandlerOptions): (req: Request) => Promise<Response>;
