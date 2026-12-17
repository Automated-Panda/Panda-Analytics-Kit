import { describe, expect, it } from "vitest";
import { normaliseIp, utcDay, visitorHash } from "../src/index.js";

const base = { secret: "s3cret", day: "2026-12-17", ip: "203.0.113.5", userAgent: "Mozilla/5.0 Chrome/131" };

describe("visitorHash", () => {
  it("is 64 hex characters, and the same all day", async () => {
    const a = await visitorHash(base);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await visitorHash(base)).toBe(a);
  });

  it("is unrelated the next day", async () => {
    expect(await visitorHash({ ...base, day: "2026-12-18" })).not.toBe(await visitorHash(base));
  });

  it("differs by address, browser and secret", async () => {
    const a = await visitorHash(base);
    expect(await visitorHash({ ...base, ip: "203.0.113.6" })).not.toBe(a);
    expect(await visitorHash({ ...base, userAgent: "Mozilla/5.0 Firefox/133" })).not.toBe(a);
    expect(await visitorHash({ ...base, secret: "other" })).not.toBe(a);
  });

  it("never contains the address", async () => {
    expect(await visitorHash(base)).not.toContain("203");
  });

  it("treats two spellings of one IPv6 address as one visitor", async () => {
    const a = await visitorHash({ ...base, ip: "2001:db8::1" });
    expect(await visitorHash({ ...base, ip: "2001:0DB8:0:0:0:0:0:0001" })).toBe(a);
  });
});

describe("normaliseIp", () => {
  it("leaves IPv4 alone and expands IPv6", () => {
    expect(normaliseIp(" 203.0.113.5 ")).toBe("203.0.113.5");
    expect(normaliseIp("2001:db8::1")).toBe("2001:0db8:0000:0000:0000:0000:0000:0001");
    expect(normaliseIp("::ffff:203.0.113.5")).toBe("203.0.113.5");
    expect(normaliseIp("fe80::1%eth0")).toBe("fe80:0000:0000:0000:0000:0000:0000:0001");
  });
});

describe("utcDay", () => {
  it("is the UTC date", () => {
    expect(utcDay(new Date("2026-12-17T23:59:59-05:00"))).toBe("2026-12-18");
  });
});
