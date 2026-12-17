import { describe, expect, it } from "vitest";
import { BOT_UA_WORDS, isBot, isBotUserAgent, isPrefetch } from "../src/index.js";

/** Real user agents, as sent. */
const PEOPLE: Record<string, string> = {
  "Chrome on Windows": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Edge on Windows": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  "Firefox on Windows": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
  "Safari on a Mac": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  "Safari on an iPhone":
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  "Chrome on Android": "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  "Samsung Internet":
    "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
  "Instagram's in-app browser":
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 337.0.3.23.54 (iPhone14,5; iOS 17_5; en_US; en; scale=3.00; 1170x2532; 618023787)",
  "Facebook's in-app browser":
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.37.108;FBBV/634441111;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBID/phone;FBLC/en_GB;FBOP/5]",
  "LinkedIn's in-app browser":
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [LinkedInApp]/9.30.1234",
};

const BOTS: Record<string, string> = {
  Googlebot: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  "Googlebot smartphone":
    "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.69 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  GPTBot: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)",
  "ChatGPT-User": "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot",
  ClaudeBot: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
  PerplexityBot: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
  Bingbot: "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
  Bytespider: "Mozilla/5.0 (Linux; Android 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Safari/537.36 (compatible; Bytespider; spider-feedback@bytedance.com)",
  curl: "curl/8.7.1",
  wget: "Wget/1.21.4",
  "python-requests": "python-requests/2.32.3",
  "Go client": "Go-http-client/2.0",
  "Node undici": "undici",
  HeadlessChrome: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36",
  Lighthouse:
    "Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 Chrome-Lighthouse",
  "Vercel screenshot":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 vercel-screenshot/1.0",
  "Vercel favicon": "vercel-favicon/1.0",
  "Facebook link preview": "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
  "Slack unfurl": "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
  "WhatsApp preview": "WhatsApp/2.23.20.0",
  "Uptime check": "Mozilla/5.0 (compatible; UptimeRobot/2.0; http://www.uptimerobot.com/)",
};

const browser = (ua: string, extra: Record<string, string> = {}) =>
  new Headers({ "user-agent": ua, "accept-language": "en-GB,en;q=0.9", ...extra });

describe("isBot", () => {
  it.each(Object.entries(PEOPLE))("lets a person through: %s", (_, ua) => {
    expect(isBotUserAgent(ua)).toBe(false);
    expect(isBot(browser(ua))).toBe(false);
  });

  it.each(Object.entries(BOTS))("stops a bot: %s", (_, ua) => {
    expect(isBot(browser(ua))).toBe(true);
  });

  it("stops an empty or missing user agent", () => {
    expect(isBot(new Headers({ "accept-language": "en" }))).toBe(true);
    expect(isBot(browser("   "))).toBe(true);
  });

  it("stops a browser with no accept-language", () => {
    expect(isBot(new Headers({ "user-agent": PEOPLE["Chrome on Windows"]! }))).toBe(true);
    expect(isBot(browser(PEOPLE["Chrome on Windows"]!, { "accept-language": " " }))).toBe(true);
  });

  it("stops prefetches and prerenders", () => {
    const ua = PEOPLE["Chrome on Windows"]!;
    for (const h of <Record<string, string>[]>[
      { "sec-purpose": "prefetch" },
      { "sec-purpose": "prefetch;prerender" },
      { purpose: "prefetch" },
      { "x-purpose": "preview" },
      { "x-moz": "prefetch" },
      { "next-router-prefetch": "1" },
    ]) {
      expect(isPrefetch(new Headers(h))).toBe(true);
      expect(isBot(browser(ua, h))).toBe(true);
    }
    expect(isPrefetch(new Headers())).toBe(false);
  });

  it("stops a headless browser that hides its user agent but not its client hints", () => {
    expect(isBot(browser(PEOPLE["Chrome on Windows"]!, { "sec-ch-ua": '"HeadlessChrome";v="131", "Chromium";v="131"' }))).toBe(true);
    expect(isBot(browser(PEOPLE["Chrome on Windows"]!, { "sec-ch-ua": '"Google Chrome";v="131", "Chromium";v="131"' }))).toBe(false);
  });

  it("takes a Request as well as Headers", () => {
    expect(isBot(new Request("https://x.test/", { headers: browser(BOTS.Googlebot!) }))).toBe(true);
    expect(isBot(new Request("https://x.test/", { headers: browser(PEOPLE["Safari on an iPhone"]!) }))).toBe(false);
  });

  it("keeps its word list lower case and specific", () => {
    for (const w of BOT_UA_WORDS) {
      expect(w).toBe(w.toLowerCase());
      expect(w.length).toBeGreaterThanOrEqual(3);
    }
  });
});
