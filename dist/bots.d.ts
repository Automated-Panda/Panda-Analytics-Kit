/**
 * Substrings (case-insensitive) of user agents that are never a person. Each one is matched as a
 * plain substring, so keep them specific enough not to hit a real browser: "scan" and "monitor" are
 * safe today, "android" or "mobile" would not be.
 */
export declare const BOT_UA_WORDS: readonly string[];
/** Headers a browser sends when it loads a page ahead, before anyone asked to see it. */
export declare function isPrefetch(headers: Headers): boolean;
/** A user agent that names itself as a bot, a library or a headless browser. Empty counts as a bot. */
export declare function isBotUserAgent(userAgent: string | null | undefined): boolean;
/**
 * True for anything that isn't a person in a browser: a bot user agent (or none), no
 * accept-language, a prefetch or prerender, or a headless browser that admits it in its client hints.
 * Accepts a Request or its Headers.
 */
export declare function isBot(req: Request | Headers): boolean;
