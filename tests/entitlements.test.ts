import { describe, expect, it } from "vitest";
import { getEffectiveProStatus } from "../src/lib/entitlements";

describe("getEffectiveProStatus", () => {
  it("returns false for null or free profiles", () => {
    expect(getEffectiveProStatus(null)).toBe(false);
    expect(getEffectiveProStatus({ is_pro: false, pro_expires_at: null })).toBe(false);
  });

  it("returns true for active lifetime Pro (null expiration)", () => {
    expect(getEffectiveProStatus({ is_pro: true, pro_expires_at: null })).toBe(true);
  });

  it("returns true when pro_expires_at is in the future", () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    expect(getEffectiveProStatus({ is_pro: true, pro_expires_at: future })).toBe(true);
  });

  it("returns false when pro_expires_at is in the past", () => {
    const past = new Date(Date.now() - 86_400_000).toISOString();
    expect(getEffectiveProStatus({ is_pro: true, pro_expires_at: past })).toBe(false);
  });
});
