import { describe, expect, it, vi } from "vitest";
import { formatDate } from "./format";

describe("formatDate", () => {
  it("formats a date as \"Month D, YYYY\"", () => {
    expect(formatDate(new Date("2024-03-05"))).toBe("March 5, 2024");
  });

  it("shows the calendar date as written, even west of UTC", () => {
    vi.stubEnv("TZ", "America/New_York");
    try {
      const date = new Date("2024-01-01");
      expect(date.getDate()).toBe(31); // the zone took effect
      expect(formatDate(date)).toBe("January 1, 2024");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
