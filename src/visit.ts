import { isBot } from "./bots.js";
import { channelFor, cleanTag, type Utm } from "./channels.js";
import { utcDay, visitorHash } from "./hash.js";
import type { VisitStore } from "./store.js";

/** What <CountVisit> sends. Never a query string or a full referring address. */
export type VisitMessage = { path: string; referrer: string | null; utm: Utm };

const MAX_BODY = 2000;

/**
 * A path as the page counts keep it, and as sql/visits.sql's check allows: lower case, no query or
 * fragment, no trailing or doubled slash, at most 200 characters, and only a-z 0-9 _ - in a segment
 * (anything else, a dot or %20, becomes "-"). The home page is "/".
 */
export function normalisePath(pathname: string): string {
  const bare = (pathname.split(/[?#]/)[0] ?? "").toLowerCase();
  const segments = bare
    .split("/")
    .map((s) => s.replace(/[^a-z0-9_-]+/g, "-"))
    .filter(Boolean);
  let out = `/${segments.join("/")}`;
  while (out.length > 200) out = out.slice(0, out.lastIndexOf("/")) || "/";
  return out;
}

/** The beacon's body read back, or null for anything that isn't one. */
export function parseVisitMessage(body: string): VisitMessage | null {
  if (!body || body.length > MAX_BODY) return null;
  try {
    const m = JSON.parse(body) as Record<string, unknown>;
    if (typeof m.path !== "string" || !m.path.startsWith("/")) return null;
    const utm = (m.utm && typeof m.utm === "object" ? m.utm : {}) as Record<string, unknown>;
    return {
      path: normalisePath(m.path),
      referrer: cleanTag(m.referrer),
      utm: { source: cleanTag(utm.source), medium: cleanTag(utm.medium), campaign: cleanTag(utm.campaign) },
    };
  } catch {
    return null;
  }
}

/** The visitor's IP as Vercel reports it: the first x-forwarded-for hop, else x-real-ip. */
export function clientIp(headers: Headers): string | null {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  return headers.get("x-real-ip")?.trim() || null;
}

const hostOf = (value: string) => value.trim().toLowerCase().replace(/\.$/, "");

/** Is `host` (maybe with a port) one of `allowed`? An entry with a port must match it; one without matches any port. */
export function hostAllowed(host: string | null | undefined, allowed: readonly string[]): boolean {
  if (!host) return false;
  const h = hostOf(host);
  const name = h.replace(/:\d+$/, "");
  return allowed.some((a) => {
    const want = hostOf(a);
    return want.includes(":") ? h === want : name === want;
  });
}

/**
 * Should this POST count at all? Sent by one of our own pages (Origin on an allowed host, and
 * sec-fetch-site, when the browser sends it, same-origin), to an allowed host (so preview
 * deployments and localhost never count), from something that isn't a bot.
 */
export function shouldCount(req: Request, hosts: readonly string[]): boolean {
  if (req.method.toUpperCase() !== "POST") return false;
  const host = req.headers.get("host") ?? safeUrlHost(req.url);
  if (!hostAllowed(host, hosts)) return false;
  const site = req.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") return false;
  const origin = safeUrlHost(req.headers.get("origin"));
  if (!origin || !hostAllowed(origin, hosts) || hostOf(origin) !== hostOf(host ?? "")) return false;
  return !isBot(req);
}

function safeUrlHost(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).host || null;
  } catch {
    return null;
  }
}

export type VisitHandlerOptions = {
  store: VisitStore;
  /** VISITOR_HASH_SECRET. Missing or empty: nothing is counted, with one warning. */
  secret: string | undefined;
  /**
   * The site's real hosts ("alongpad.com", "www.alongpad.com"). Visits to any other host (a Vercel
   * preview, the .vercel.app alias, localhost) are never counted. Add "localhost:3000" to try it locally.
   */
  hosts: readonly string[];
  /** Which paths count (after normalisePath). Default: all. A path it refuses records nothing. */
  countPath?: (path: string) => boolean;
  /**
   * Runs the write after the response has gone: Next's `after` (from next/server), or a Vercel
   * proxy's `event.waitUntil`. Without it the handler waits for the write before answering.
   */
  waitUntil?: (task: Promise<unknown>) => void;
  /** The client IP, when not on Vercel. Default: clientIp(req.headers). */
  getIp?: (req: Request) => string | null;
  /** A write that failed. Default: one console.warn with the error's message, never request details. */
  onError?: (err: unknown) => void;
  /** For tests. */
  now?: () => Date;
};

const NO_CONTENT = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

/**
 * POST /api/visit. Answers the same empty 204 whatever happened, so it says nothing about what was
 * counted, and never waits on anything but its own checks when `waitUntil` is given.
 */
export function visitHandler(options: VisitHandlerOptions): (req: Request) => Promise<Response> {
  let warned = false;
  const onError =
    options.onError ??
    ((err: unknown) => console.warn("[stats] couldn't count a visit:", err instanceof Error ? err.message : "error"));

  return async (req: Request) => {
    const secret = options.secret?.trim();
    if (!secret) {
      if (!warned) console.warn("[stats] VISITOR_HASH_SECRET isn't set, so visits aren't counted.");
      warned = true;
      return NO_CONTENT();
    }
    if (!shouldCount(req, options.hosts)) return NO_CONTENT();
    const ip = (options.getIp ?? ((r: Request) => clientIp(r.headers)))(req);
    if (!ip) return NO_CONTENT();
    const message = parseVisitMessage(await req.text().catch(() => ""));
    if (!message) return NO_CONTENT();
    if (options.countPath && !options.countPath(message.path)) return NO_CONTENT();

    const day = utcDay(options.now?.() ?? new Date());
    const userAgent = req.headers.get("user-agent") ?? "";
    const channel = channelFor({ referrer: message.referrer, utm: message.utm, ownHosts: options.hosts });
    const task = (async () => {
      try {
        await options.store.record({ day, visitorHash: await visitorHash({ secret, day, ip, userAgent }), path: message.path, channel });
      } catch (err) {
        onError(err);
      }
    })();
    if (options.waitUntil) options.waitUntil(task);
    else await task;
    return NO_CONTENT();
  };
}
