// Is this request a bot, a crawler, a link preview, a prefetch or a headless browser?
//
// The union of the strongest rules the apps had before the kit: MCA Vault's and LeadDrawer's long
// user-agent list, an empty user agent, no accept-language, Alongpad's prefetch headers, and
// LeadDrawer's sec-purpose check. Data, not code: add a word to BOT_UA_WORDS and a test case.
//
// ⚠️ This is the first filter, not the main one. Most scrapers send an ordinary browser's user agent
// and accept-language, so nothing in a request gives them away. What keeps them out of the count is
// that <CountVisit> only reports after a person moves, taps, scrolls or types.
/**
 * Substrings (case-insensitive) of user agents that are never a person. Each one is matched as a
 * plain substring, so keep them specific enough not to hit a real browser: "scan" and "monitor" are
 * safe today, "android" or "mobile" would not be.
 */
export const BOT_UA_WORDS = [
    // Generic markers: Googlebot, bingbot, GPTBot, ClaudeBot, Applebot, Twitterbot, Slackbot...
    "bot",
    "crawl",
    "spider",
    "slurp",
    "scrape",
    "archiver",
    // Link previews and unfurlers.
    "preview",
    "facebookexternalhit",
    "facebookcatalog",
    "meta-externalagent",
    "meta-externalfetcher",
    "embedly",
    "slack-imgproxy",
    "whatsapp",
    "skypeuripreview",
    "vkshare",
    // AI fetchers whose agents don't say "bot".
    "chatgpt-user",
    "oai-searchbot",
    "perplexity",
    "anthropic",
    "claude-user",
    "claude-web",
    "ccbot",
    "bytespider",
    "google-extended",
    "googleother",
    "google-inspectiontool",
    "mediapartners-google",
    "adsbot",
    "feedfetcher",
    "cohere-ai",
    "diffbot",
    // Headless and automated browsers, audits, screenshots.
    "headless",
    "phantom",
    "puppeteer",
    "playwright",
    "selenium",
    "webdriver",
    "lighthouse",
    "pagespeed",
    "gtmetrix",
    "vercel-screenshot",
    "vercel-favicon",
    "screenshot",
    // Scripts and HTTP libraries.
    "curl",
    "wget",
    "httpie",
    "python",
    "scrapy",
    "httpclient",
    "okhttp",
    "axios",
    "node-fetch",
    "undici",
    "got (",
    "go-http",
    "java/",
    "libwww",
    "perl",
    "ruby",
    "php/",
    "guzzlehttp",
    "postman",
    "insomnia",
    "deno/",
    "bun/",
    // Uptime and security checks.
    "scan",
    "monitor",
    "uptime",
    "pingdom",
    "statuscake",
    "datadog",
    "checkly",
    "nessus",
    "nmap",
    "zgrab",
    "masscan",
];
const BOT_UA = new RegExp(BOT_UA_WORDS.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "i");
/** Headers a browser sends when it loads a page ahead, before anyone asked to see it. */
export function isPrefetch(headers) {
    if (headers.has("next-router-prefetch"))
        return true;
    const purpose = `${headers.get("purpose") ?? ""} ${headers.get("sec-purpose") ?? ""} ${headers.get("x-purpose") ?? ""} ${headers.get("x-moz") ?? ""}`.toLowerCase();
    return purpose.includes("prefetch") || purpose.includes("prerender") || purpose.includes("preview");
}
/** A user agent that names itself as a bot, a library or a headless browser. Empty counts as a bot. */
export function isBotUserAgent(userAgent) {
    const ua = (userAgent ?? "").trim();
    return !ua || BOT_UA.test(ua);
}
/**
 * True for anything that isn't a person in a browser: a bot user agent (or none), no
 * accept-language, a prefetch or prerender, or a headless browser that admits it in its client hints.
 * Accepts a Request or its Headers.
 */
export function isBot(req) {
    const headers = req instanceof Headers ? req : req.headers;
    if (isBotUserAgent(headers.get("user-agent")))
        return true;
    if (!(headers.get("accept-language") ?? "").trim())
        return true;
    if (isPrefetch(headers))
        return true;
    if (/headless/i.test(headers.get("sec-ch-ua") ?? ""))
        return true;
    return false;
}
