import { describe, expect, it } from "vitest";
import { normalizeSiteUrl, PRODUCTION_SITE_URL } from "./_core/env";

describe("public site URL for server-built links", () => {
  it("defaults to the production site, not the retired Manus host", () => {
    expect(PRODUCTION_SITE_URL).toBe("https://www.justputzit.com");
    expect(normalizeSiteUrl(undefined)).toBe(PRODUCTION_SITE_URL);
    expect(normalizeSiteUrl("")).toBe(PRODUCTION_SITE_URL);
    expect(normalizeSiteUrl("   ")).toBe(PRODUCTION_SITE_URL);
    expect(normalizeSiteUrl(undefined)).not.toContain("manus");
  });

  it("honors a configured site origin and removes trailing slashes or wrapping quotes", () => {
    expect(normalizeSiteUrl("https://staging.justputzit.com/")).toBe("https://staging.justputzit.com");
    expect(normalizeSiteUrl('"https://www.justputzit.com/"')).toBe("https://www.justputzit.com");
  });
});
