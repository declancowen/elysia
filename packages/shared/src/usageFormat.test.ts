// oxlint-disable effecttsgo/global-date -- A fixed instant keeps calendar-window assertions deterministic.
import { describe, expect, it, vi } from "vite-plus/test";
import type { UsageSource } from "@elysiatools/contracts/usage";
import {
  enumerateHourStarts,
  formatDateTimeShort,
  formatHourShort,
  formatRelativeHourShort,
  formatTokens,
  makeWindow,
  usageSourceMessages,
} from "./usageFormat.ts";

function malformedSource(count: number, overrides: Partial<UsageSource> = {}): UsageSource {
  return {
    fingerprint: {
      hostId: "demo-host",
      provider: "codex",
      resolvedHomePath: "/demo/codex",
      volumeId: "demo-volume",
    },
    status: "partial",
    scannedFiles: 1,
    skippedFiles: 0,
    malformedRecords: count,
    distinctSessions: 1,
    message: `${count} malformed or inconsistent usage record(s) were skipped; usage may be incomplete.`,
    ...overrides,
  };
}

describe("usage source messages", () => {
  it("combines different skipped-record counts into one warning", () => {
    const codex = malformedSource(1);
    const claude = malformedSource(11, {
      fingerprint: { ...codex.fingerprint, provider: "claude", resolvedHomePath: "/demo/claude" },
    });

    expect(usageSourceMessages([codex, claude])).toEqual([
      "12 malformed or inconsistent usage record(s) were skipped; usage may be incomplete.",
    ]);
  });
});

describe("token formatting", () => {
  it("uses the app language's decimal separator and keeps English unchanged", () => {
    expect([1_500, 1_250_000, 12_300, 999_999].map((n) => formatTokens(n))).toEqual([
      "1.50K",
      "1.25M",
      "12.3K",
      "1M",
    ]);
    expect([1_500, 1_250_000, 12_300, 999_999].map((n) => formatTokens(n, "de"))).toEqual([
      "1,50K",
      "1,25M",
      "12,3K",
      "1M",
    ]);
  });

  it("rounds halfway values up in every unit", () => {
    expect(
      [2_665, 2_675, 10_350, 100_500, 10_350_000, 999_500, -10_350].map((n) => formatTokens(n)),
    ).toEqual(["2.67K", "2.68K", "10.4K", "101K", "10.4M", "1M", "-10.4K"]);
  });
});

describe("hourly usage formatting", () => {
  it("uses the current system zone when no zone is supplied", () => {
    try {
      vi.stubEnv("TZ", "UTC");
      expect(formatHourShort("2026-08-11T12:37:00.000Z")).toBe("12 PM");
      vi.stubEnv("TZ", "America/New_York");
      expect(formatHourShort("2026-08-11T12:37:00.000Z")).toBe("8 AM");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("enumerates 24 fixed buckets across a rolling window", () => {
    const hours = enumerateHourStarts("2026-08-10T12:37:00.000Z", "2026-08-11T12:37:00.000Z");

    expect(hours).toHaveLength(24);
    expect(hours[0]).toBe("2026-08-10T12:37:00.000Z");
    expect(hours[23]).toBe("2026-08-11T11:37:00.000Z");
  });

  it("formats rolling instants in the requested time zone", () => {
    expect(formatHourShort("2026-08-11T00:37:00.000Z", "UTC")).toBe("12 AM");
    expect(formatHourShort("2026-08-11T12:37:00.000Z", "UTC")).toBe("12 PM");
    expect(formatDateTimeShort("2026-08-11T17:37:00.000Z", "UTC")).toBe("11/08/2026, 17:00");
  });

  it.each([
    [true, "2 PM", "12 AM", "11/08/2026, 2 pm"],
    [false, "14:00", "00:00", "11/08/2026, 14:00"],
  ])("formats hourly usage labels with hour12=%s", (hour12, afternoon, midnight, dateTime) => {
    const instant = "2026-08-11T14:37:00.000Z";

    expect(formatHourShort(instant, "UTC", hour12)).toBe(afternoon);
    expect(formatHourShort("2026-08-11T00:37:00.000Z", "UTC", hour12)).toBe(midnight);
    expect(formatDateTimeShort(instant, "UTC", hour12)).toBe(dateTime);
    expect(formatRelativeHourShort(instant, instant, "UTC", hour12)).toBe(`${afternoon} today`);
    expect(formatRelativeHourShort(instant, "2026-08-12T15:37:00.000Z", "UTC", hour12)).toBe(
      `${afternoon} yesterday`,
    );
    expect(formatRelativeHourShort(instant, "2026-08-14T15:37:00.000Z", "UTC", hour12)).toBe(
      dateTime,
    );
  });

  it("makes hourly tooltip dates relative to the window in its requested time zone", () => {
    const windowEnd = "2026-08-11T14:37:00.000Z";

    expect(formatRelativeHourShort("2026-08-10T17:37:00.000Z", windowEnd, "UTC")).toBe(
      "5 PM yesterday",
    );
    expect(formatRelativeHourShort("2026-08-11T14:37:00.000Z", windowEnd, "UTC")).toBe(
      "2 PM today",
    );
    expect(
      formatRelativeHourShort(
        "2026-08-11T01:37:00.000Z",
        "2026-08-11T10:37:00.000Z",
        "America/Los_Angeles",
      ),
    ).toBe("6 PM yesterday");
  });

  it("uses ISO day keys when Intl formats Canadian dates month first", () => {
    const DateTimeFormat = Intl.DateTimeFormat;
    using _legacyFormat = vi
      .spyOn(Intl, "DateTimeFormat")
      .mockImplementation(function (locale, options) {
        return new DateTimeFormat(locale === "en-CA" ? "en-US" : locale, options);
      });

    const now = new Date(2026, 7, 11, 12, 37);
    expect(makeWindow(2, now)).toMatchObject({
      sinceDay: "2026-08-10",
      untilDay: "2026-08-11",
    });
    expect(makeWindow(1, now, "hour")).toMatchObject({
      sinceDay: "2026-08-10",
      untilDay: "2026-08-11",
    });
    expect(
      formatRelativeHourShort(
        "2026-08-11T00:00:00Z",
        "2026-08-11T08:00:00Z",
        "America/Los_Angeles",
      ),
    ).toBe("5 PM yesterday");
  });

  it("builds an exact minute-aligned 24-hour request", () => {
    const window = makeWindow(1, new Date("2026-08-11T12:37:42.123Z"), "hour");

    expect(window.resolution).toBe("hour");
    expect(window.sinceTime).toBe("2026-08-10T12:37:00.000Z");
    expect(window.untilTime).toBe("2026-08-11T12:37:00.000Z");
  });
});
