import { describe, expect, it } from "vitest";
import { channelFor, referrerHost, utmFromUrl } from "../src/index.js";

const own = ["alongpad.com"];

describe("channelFor", () => {
  it.each([
    [null, "Direct"],
    ["https://alongpad.com/pricing", "Direct"],
    ["https://www.alongpad.com/", "Direct"],
    ["http://localhost:3000/", "Direct"],
    ["https://www.google.co.uk/", "Organic Search"],
    ["www.bing.com", "Organic Search"],
    ["https://duckduckgo.com/", "Organic Search"],
    ["https://mail.google.com/", "Email"],
    ["https://outlook.live.com/mail/0/", "Email"],
    ["https://l.facebook.com/", "Organic Social"],
    ["https://t.co/abc", "Organic Social"],
    ["https://www.linkedin.com/feed/", "Organic Social"],
    ["https://bsky.app/profile/x", "Organic Social"],
    ["https://news.ycombinator.com/item?id=1", "Referral"],
    ["https://someblog.example/post", "Referral"],
    ["not a url at all !!", "Direct"],
  ])("referrer %s is %s", (referrer, channel) => {
    expect(channelFor({ referrer, ownHosts: own })).toBe(channel);
  });

  it.each([
    [{ source: "newsletter" }, "Email"],
    [{ source: "zoho", medium: "email" }, "Email"],
    [{ source: "google", medium: "cpc" }, "Paid Search"],
    [{ source: "facebook", medium: "paid_social" }, "Paid Social"],
    [{ source: "fb", medium: "cpm" }, "Paid Social"],
    [{ source: "partner", medium: "cpc" }, "Unassigned"],
    [{ source: "ig" }, "Organic Social"],
    [{ source: "anything", medium: "social" }, "Organic Social"],
    [{ source: "google" }, "Organic Search"],
    [{ source: "news.google.com" }, "Organic Search"],
    [{ source: "partner", medium: "referral" }, "Referral"],
    [{ source: "mystery" }, "Unassigned"],
  ])("tags %j are %s, whatever the referrer", (utm, channel) => {
    expect(channelFor({ referrer: "https://someblog.example/", utm, ownHosts: own })).toBe(channel);
  });

  it("ignores empty tags", () => {
    expect(channelFor({ referrer: "https://www.google.com/", utm: { source: "  ", medium: "" } })).toBe("Organic Search");
  });
});

describe("referrerHost and utmFromUrl", () => {
  it("keeps only someone else's host", () => {
    expect(referrerHost("https://Example.COM./a?b=c")).toBe("example.com");
    expect(referrerHost("https://app.alongpad.com/x", own)).toBeNull();
    expect(referrerHost("")).toBeNull();
  });
  it("reads the three tags", () => {
    expect(utmFromUrl("https://x.test/?utm_source=Google&utm_medium=cpc&utm_campaign=launch&email=a@b.c")).toEqual({
      source: "Google",
      medium: "cpc",
      campaign: "launch",
    });
  });
});
