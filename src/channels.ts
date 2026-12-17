// Where a visit came from, in Google Analytics 4's default channel names, so Panda HQ shows every
// app's sources the way it shows GA4's. Taken from Alongpad's lib/analytics/attribution.ts
// (channelFor), cut down to the channels a small site sees. Worked out from the referring host and
// the landing address's UTM tags; only the channel's NAME is ever stored.

export const CHANNELS = [
  "Direct",
  "Organic Search",
  "Organic Social",
  "Email",
  "Paid Search",
  "Paid Social",
  "Referral",
  "Unassigned",
] as const;
export type Channel = (typeof CHANNELS)[number];

export type Utm = { source?: string | null; medium?: string | null; campaign?: string | null };

/** Search engines, by a label of the host ("www.google.co.uk") or a utm_source of that name. */
const SEARCH_NAMES = ["google", "bing", "duckduckgo", "yahoo", "ecosia", "brave", "yandex", "baidu", "startpage", "kagi", "qwant"];
/** Social networks, by a label of the host ("l.facebook.com") or a utm_source of that name. */
const SOCIAL_NAMES = ["facebook", "instagram", "linkedin", "twitter", "reddit", "youtube", "tiktok", "pinterest", "threads", "bluesky", "mastodon"];
/** Social networks whose name is too short or common to match as a label: the domain itself. */
const SOCIAL_DOMAINS = ["x.com", "t.co", "lnkd.in", "fb.com", "fb.me", "youtu.be", "threads.net", "bsky.app"];
/** utm_source shorthands people tag social links with. */
const SOCIAL_SOURCES = ["fb", "ig", "x", "yt", "li", "tw"];
/** Webmail, which sends a Referer when someone follows a link in an email. */
const WEBMAIL_HOSTS = [
  "mail.google.com",
  "outlook.live.com",
  "outlook.office.com",
  "outlook.office365.com",
  "mail.yahoo.com",
  "mail.aol.com",
  "mail.proton.me",
  "mail.zoho.com",
  "app.fastmail.com",
];
const EMAIL_TAGS = ["email", "e-mail", "e_mail", "e mail", "newsletter"];
const SOCIAL_MEDIUMS = ["social", "social-network", "social-media", "sm", "social network", "social media"];
/** GA4's paid mediums: anything with "cp" in it (cpc, cpm, cpv), ppc, retargeting, paid... */
const PAID_MEDIUM = /^(.*cp.*|ppc|retargeting|paid.*)$/;

const onDomain = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);
const hasLabel = (host: string, names: string[]) => host.split(".").some((label) => names.includes(label));

type Kind = "search" | "social" | "email" | null;

function hostKind(host: string): Kind {
  // Webmail first, so mail.google.com isn't Google search.
  if (WEBMAIL_HOSTS.some((d) => onDomain(host, d)) || host.startsWith("webmail.")) return "email";
  if (SOCIAL_DOMAINS.some((d) => onDomain(host, d)) || hasLabel(host, SOCIAL_NAMES)) return "social";
  if (hasLabel(host, SEARCH_NAMES)) return "search";
  return null;
}

function sourceKind(source: string): Kind {
  if (EMAIL_TAGS.includes(source)) return "email";
  if (source.includes(".")) return hostKind(source);
  if (SOCIAL_NAMES.includes(source) || SOCIAL_SOURCES.includes(source)) return "social";
  if (SEARCH_NAMES.includes(source)) return "search";
  return null;
}

/** Trimmed, at most 100 characters, no control characters; empty is null. */
export function cleanTag(value: unknown): string | null {
  if (typeof value !== "string") return null;
  // eslint-disable-next-line no-control-regex
  const v = value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 100).trim();
  return v === "" ? null : v;
}

/**
 * A referrer's host, lower case, when it is someone else's: null for none, for one of `ownHosts`
 * (and their subdomains), and for localhost. Takes a full URL or a bare host.
 */
export function referrerHost(referrer: string | null | undefined, ownHosts: readonly string[] = []): string | null {
  const raw = cleanTag(referrer);
  if (!raw) return null;
  let host: string;
  try {
    host = (raw.includes("://") ? new URL(raw).hostname : new URL(`https://${raw}`).hostname).toLowerCase().replace(/\.$/, "");
  } catch {
    return null;
  }
  if (!/^[a-z0-9.-]{1,100}$/.test(host)) return null;
  if (host === "localhost" || host.endsWith(".localhost") || host === "127.0.0.1") return null;
  const own = ownHosts.map((h) => h.toLowerCase().split(":")[0]!.replace(/^www\./, ""));
  const bare = host.replace(/^www\./, "");
  if (own.some((o) => o && (bare === o || bare.endsWith(`.${o}`)))) return null;
  return host;
}

/** The UTM tags on an address. */
export function utmFromUrl(url: URL | string): Utm {
  const q = (typeof url === "string" ? new URL(url) : url).searchParams;
  return { source: cleanTag(q.get("utm_source")), medium: cleanTag(q.get("utm_medium")), campaign: cleanTag(q.get("utm_campaign")) };
}

/**
 * A landing's GA4 channel. UTM tags win over the referrer; tags that fit no channel are Unassigned.
 * With no tags, the referring site decides, and no referrer (or one of our own pages) is Direct.
 */
export function channelFor(input: { referrer?: string | null; utm?: Utm | null; ownHosts?: readonly string[] }): Channel {
  const source = cleanTag(input.utm?.source)?.toLowerCase() ?? null;
  const medium = cleanTag(input.utm?.medium)?.toLowerCase() ?? null;

  if (source || medium) {
    const kind = source ? sourceKind(source) : null;
    if ((medium && EMAIL_TAGS.includes(medium)) || kind === "email") return "Email";
    if (medium && PAID_MEDIUM.test(medium)) {
      if (kind === "search") return "Paid Search";
      if (kind === "social") return "Paid Social";
      return "Unassigned";
    }
    if (kind === "social" || (medium && SOCIAL_MEDIUMS.includes(medium))) return "Organic Social";
    if (kind === "search" || medium === "organic") return "Organic Search";
    if (medium === "referral" || medium === "link" || medium === "app") return "Referral";
    return "Unassigned";
  }

  const host = referrerHost(input.referrer, input.ownHosts);
  if (!host) return "Direct";
  switch (hostKind(host)) {
    case "email":
      return "Email";
    case "social":
      return "Organic Social";
    case "search":
      return "Organic Search";
    default:
      return "Referral";
  }
}
