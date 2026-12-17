/**
 * The day's anonymous visitor code (the Plausible approach, as GT Vault, Alongpad and MCA Vault did it):
 *   salt = HMAC-SHA256(secret, "panda-visitor-salt:" + day)
 *   hash = HMAC-SHA256(salt, ip + "\n" + userAgent)
 * The salt is made on the fly and never stored, the IP and user agent are never stored, and nothing
 * is set in the browser. Tomorrow's salt differs, so the same person gets an unrelated code each day.
 * 64 lower-case hex characters.
 */
export declare function visitorHash(input: {
    secret: string;
    day: string;
    ip: string;
    userAgent: string;
}): Promise<string>;
/**
 * One spelling per address, so the same IPv6 address written two ways is one visitor (LeadDrawer's
 * addressKey). IPv4 as is; IPv6 lower case and fully expanded, an IPv4-mapped one as its IPv4.
 */
export declare function normaliseIp(ip: string): string;
/** SHA-256 of both sides, then a compare that always reads every byte: no timing, no length leak. */
export declare function safeEqual(a: string, b: string): Promise<boolean>;
/** Today's UTC day, YYYY-MM-DD. */
export declare function utcDay(now?: Date): string;
