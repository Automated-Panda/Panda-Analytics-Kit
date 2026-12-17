// Web Crypto only, so everything here runs in Node, Edge and the browser alike.

const enc = new TextEncoder();

async function hmac(key: Uint8Array<ArrayBuffer> | ArrayBuffer, message: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", k, enc.encode(message));
}

const toHex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");

/**
 * The day's anonymous visitor code (the Plausible approach, as GT Vault, Alongpad and MCA Vault did it):
 *   salt = HMAC-SHA256(secret, "panda-visitor-salt:" + day)
 *   hash = HMAC-SHA256(salt, ip + "\n" + userAgent)
 * The salt is made on the fly and never stored, the IP and user agent are never stored, and nothing
 * is set in the browser. Tomorrow's salt differs, so the same person gets an unrelated code each day.
 * 64 lower-case hex characters.
 */
export async function visitorHash(input: { secret: string; day: string; ip: string; userAgent: string }): Promise<string> {
  const salt = await hmac(enc.encode(input.secret), `panda-visitor-salt:${input.day}`);
  return toHex(await hmac(salt, `${normaliseIp(input.ip)}\n${input.userAgent}`));
}

/**
 * One spelling per address, so the same IPv6 address written two ways is one visitor (LeadDrawer's
 * addressKey). IPv4 as is; IPv6 lower case and fully expanded, an IPv4-mapped one as its IPv4.
 */
export function normaliseIp(ip: string): string {
  const address = ip.trim().split("%")[0]!;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(address)) return address;
  if (!address.includes(":")) return address.toLowerCase();
  let host: string;
  try {
    host = new URL(`http://[${address}]`).hostname.slice(1, -1);
  } catch {
    return address.toLowerCase();
  }
  const [head, tail] = host.split("::");
  const start = head ? head.split(":") : [];
  const end = tail ? tail.split(":") : [];
  const groups = tail === undefined ? start : [...start, ...Array<string>(8 - start.length - end.length).fill("0"), ...end];
  if (groups.slice(0, 5).every((g) => g === "0") && groups[5] === "ffff" && groups.length === 8) {
    const [high, low] = groups.slice(6).map((g) => parseInt(g, 16)) as [number, number];
    return [high >> 8, high & 255, low >> 8, low & 255].join(".");
  }
  return groups.map((g) => g.padStart(4, "0")).join(":");
}

/** SHA-256 of both sides, then a compare that always reads every byte: no timing, no length leak. */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  const ax = new Uint8Array(x);
  const by = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < ax.length; i++) diff |= ax[i]! ^ by[i]!;
  return diff === 0;
}

/** Today's UTC day, YYYY-MM-DD. */
export function utcDay(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}
