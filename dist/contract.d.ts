export type CampaignCounts = {
    sent: number;
    delivered: number;
    bounced: number;
    complained: number;
    /** null when open tracking is off. */
    opened: number | null;
    clicked: number;
    cameBack: number;
    imported: number;
    addedCars: number;
    unsubscribed: number;
    startedVi?: number;
};
/** Lifetime totals, not the request's range. */
export type Campaign = {
    id: string;
    name: string;
    startedAt: string | null;
    lastSentAt: string | null;
    totals: CampaignCounts;
    variants: {
        key: string;
        label: string;
        counts: CampaignCounts;
    }[];
};
/** How things stand now, not over the range. */
export type Current = {
    payingCustomers: number;
    activeSubscriptions: number;
    mrrCents: number;
    viPlayers?: number;
    viPlaythroughs?: number;
};
export type StatsDay = {
    date: string;
    signups: number;
    confirmed: number;
    checkoutStarted: number;
    purchases: number;
    revenueCents: number;
    visitors?: number;
    signupsVi?: number;
    renewals?: number;
};
export type SignupSource = {
    source: string;
    medium: string | null;
    signups: number;
};
export type StatsResponse = {
    version: 1;
    from: string;
    to: string;
    days: StatsDay[];
    signupSources: SignupSource[];
    current: Current;
    notes?: string[];
    campaigns?: Campaign[];
    pages?: {
        path: string;
        views: number;
    }[];
    sources?: {
        name: string;
        visitors: number;
    }[];
};
/**
 * Every way `value` breaks contract v1, as "path: problem" lines; empty when it fits. Like zod's
 * default objects, unknown keys are allowed (HQ strips them).
 */
export declare function checkStatsResponse(value: unknown): string[];
