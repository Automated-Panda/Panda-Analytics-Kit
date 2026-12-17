export declare const CHANNELS: readonly ["Direct", "Organic Search", "Organic Social", "Email", "Paid Search", "Paid Social", "Referral", "Unassigned"];
export type Channel = (typeof CHANNELS)[number];
export type Utm = {
    source?: string | null;
    medium?: string | null;
    campaign?: string | null;
};
/** Trimmed, at most 100 characters, no control characters; empty is null. */
export declare function cleanTag(value: unknown): string | null;
/**
 * A referrer's host, lower case, when it is someone else's: null for none, for one of `ownHosts`
 * (and their subdomains), and for localhost. Takes a full URL or a bare host.
 */
export declare function referrerHost(referrer: string | null | undefined, ownHosts?: readonly string[]): string | null;
/** The UTM tags on an address. */
export declare function utmFromUrl(url: URL | string): Utm;
/**
 * A landing's GA4 channel. UTM tags win over the referrer; tags that fit no channel are Unassigned.
 * With no tags, the referring site decides, and no referrer (or one of our own pages) is Direct.
 */
export declare function channelFor(input: {
    referrer?: string | null;
    utm?: Utm | null;
    ownHosts?: readonly string[];
}): Channel;
