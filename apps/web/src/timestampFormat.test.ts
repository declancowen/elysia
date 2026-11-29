import { formatHourShort } from "@elysiatools/shared/usageFormat";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  formatChatTimestampTooltip,
  formatDateTimeTimestamp,
  formatDayAwareTimestamp,
  formatElapsedDurationLabel,
  formatExpiresInLabel,
  formatRelativeTime,
  formatRelativeTimeLabel,
  formatShortTimestamp,
  formatTimestamp,
  formatUpcomingTimestamp,
  msUntilRelativeTimeChange,
  relativeTimeElapsedMs,
} from "./timestampFormat";

describe("formatShortTimestamp", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it.each([
    ["en-GB", "15:44", "15:00"],
    ["en-US", "3:44 PM", "3 PM"],
  ])("honors %s and the explicit hour-cycle settings", async (locale, localTime, localHour) => {
    vi.stubGlobal("window", { desktopBridge: { getSystemLocale: () => locale } });
    vi.resetModules();
    const { formatShortTimestamp: format, resolveHour12 } = await import("./timestampFormat");
    const date = new Date(2026, 3, 7, 15, 44).toISOString();
    // ICU can separate the day period with a narrow no-break space.
    expect(format(date, "locale").replace(/[  ]/g, " ")).toBe(localTime);
    expect(format(date, "12-hour").replace(/[  ]/g, " ")).toMatch(/^3:44 [ap]m$/i);
    expect(format(date, "24-hour")).toBe("15:44");
    expect(formatHourShort(date, undefined, resolveHour12("locale"))).toBe(localHour);
    expect(formatHourShort(date, undefined, resolveHour12("12-hour"))).toBe("3 PM");
    expect(formatHourShort(date, undefined, resolveHour12("24-hour"))).toBe("15:00");
  });
});

describe("resolveWeekStartsOn", () => {
  it("follows the locale the desktop host reports", async () => {
    vi.stubGlobal("window", { desktopBridge: { getSystemLocale: () => "en-GB" } });
    vi.resetModules();
    const { weekStartsOn } = await import("./timestampFormat");
    expect(weekStartsOn).toBe(1);
    vi.unstubAllGlobals();
    vi.resetModules();
  });
});

describe("formatChatTimestampTooltip", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it.each(["de-DE", "it-IT"])("keeps the dd/mm/yyyy date label in a %s runtime", async (locale) => {
    const DateTimeFormat = Intl.DateTimeFormat;
    vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function (locales, options) {
      return new DateTimeFormat(locales ?? locale, options);
    });
    vi.resetModules();
    const { formatChatTimestampTooltip: format } = await import("./timestampFormat");
    const date = new Date(2026, 5, 4, 14, 4).toISOString();

    expect(format(date, "24-hour")).toBe("14:04, 04/06/2026");
  });
});

describe("formatExpiresInLabel", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-07T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns Expired when the instant is in the past", () => {
    expect(formatExpiresInLabel("2026-04-07T11:59:00.000Z")).toBe("Expired");
  });

  it("uses sub-minute second count", () => {
    expect(formatExpiresInLabel("2026-04-07T12:00:45.000Z")).toBe("Expires in 45s");
  });

  it("uses minutes and seconds under one hour", () => {
    expect(formatExpiresInLabel("2026-04-07T12:04:12.000Z")).toBe("Expires in 4m 12s");
    expect(formatExpiresInLabel("2026-04-07T12:15:00.000Z")).toBe("Expires in 15m");
  });

  it("uses hours with minute and second remainder", () => {
    expect(formatExpiresInLabel("2026-04-07T14:02:03.000Z")).toBe("Expires in 2h 2m 3s");
    expect(formatExpiresInLabel("2026-04-07T18:00:00.000Z")).toBe("Expires in 6h");
  });
});

describe("formatDayAwareTimestamp", () => {
  // Instants are built with the local-time Date constructor so the
  // calendar-day boundaries hold in any test timezone or locale.
  const iso = (y: number, monthIndex: number, d: number, h: number, mi: number) =>
    new Date(y, monthIndex, d, h, mi).toISOString();
  const now = new Date(2026, 7, 14, 12, 0).getTime();
  const time = (isoDate: string) => formatShortTimestamp(isoDate, "12-hour");

  it("shows time only for today", () => {
    const messageAt = iso(2026, 7, 14, 9, 30);
    expect(formatDayAwareTimestamp(messageAt, "12-hour", now)).toBe(time(messageAt));
  });

  it("labels the previous calendar day as yesterday even when under 24h old", () => {
    const messageAt = iso(2026, 7, 13, 23, 30);
    const justPastMidnight = new Date(2026, 7, 14, 0, 30).getTime();
    expect(formatDayAwareTimestamp(messageAt, "12-hour", justPastMidnight)).toBe(
      `yesterday at ${time(messageAt)}`,
    );
  });

  it("prefixes older same-year messages with the numeric date", () => {
    const messageAt = iso(2026, 7, 12, 12, 34);
    const datePart = "12/08/2026";
    expect(formatDayAwareTimestamp(messageAt, "12-hour", now)).toBe(
      `${datePart} ${time(messageAt)}`,
    );
  });

  it("includes the year once the calendar year differs", () => {
    const messageAt = iso(2025, 11, 31, 18, 0);
    const datePart = "31/12/2025";
    expect(formatDayAwareTimestamp(messageAt, "12-hour", now)).toBe(
      `${datePart} ${time(messageAt)}`,
    );
  });

  it("uses the host locale for time while retaining dd/mm/yyyy dates", async () => {
    vi.stubGlobal("window", {
      desktopBridge: { getSystemLocale: () => "en-GB" },
    });
    vi.resetModules();

    const { formatDayAwareTimestamp: formatWithHostLocale } = await import("./timestampFormat");
    const messageAt = iso(2026, 7, 12, 15, 44);

    expect(formatWithHostLocale(messageAt, "locale", now)).toBe("12/08/2026 15:44");

    vi.unstubAllGlobals();
  });

  it("returns an empty string for invalid input", () => {
    expect(formatDayAwareTimestamp("not-a-date", "12-hour", now)).toBe("");
  });
});

describe("formatUpcomingTimestamp", () => {
  const now = new Date(2026, 7, 14, 12, 0).getTime();

  it.each([
    [14, ""],
    [15, "tomorrow at "],
    [13, "yesterday at "],
  ])("keeps the reset day visible for day %i", (day, prefix) => {
    const resetAt = new Date(2026, 7, day, 14, 30).toISOString();
    expect(formatUpcomingTimestamp(resetAt, "12-hour", now)).toBe(
      `${prefix}${formatShortTimestamp(resetAt, "12-hour")}`,
    );
  });

  it("preserves the date of an older reset in the transcript", () => {
    const resetAt = new Date(2026, 7, 12, 14, 30).toISOString();
    expect(formatUpcomingTimestamp(resetAt, "12-hour", now)).toBe(
      formatDayAwareTimestamp(resetAt, "12-hour", now),
    );
  });
});

describe("invalid timestamp inputs", () => {
  it("returns an empty timestamp instead of throwing", () => {
    expect(formatTimestamp("not-a-date", "12-hour")).toBe("");
  });

  it("returns an empty short timestamp instead of throwing", () => {
    expect(formatShortTimestamp("not-a-date", "12-hour")).toBe("");
  });

  it("returns an empty relative time label instead of a NaN label", () => {
    expect(formatRelativeTime("not-a-date")).toBeNull();
    expect(formatRelativeTimeLabel("not-a-date")).toBe("");
  });

  it("has no relative time boundary for an invalid timestamp", () => {
    expect(relativeTimeElapsedMs("not-a-date")).toBeNull();
    expect(msUntilRelativeTimeChange("not-a-date")).toBeNull();
  });

  it("returns an empty elapsed duration instead of a NaN label", () => {
    expect(formatElapsedDurationLabel("not-a-date")).toBe("");
  });

  it("returns an empty expires-in label instead of a NaN label", () => {
    expect(formatExpiresInLabel("not-a-date")).toBe("");
  });
});

describe("relative time boundaries", () => {
  const nowMs = Date.parse("2026-04-07T12:00:00.000Z");

  it("waits for the label to change instead of the next second", () => {
    // "just now" turns into "1m ago" at the one-minute mark.
    expect(msUntilRelativeTimeChange("2026-04-07T11:59:40.000Z", nowMs)).toBe(40_000);
    // "2m ago" turns into "3m ago" a minute after the 2m mark.
    expect(msUntilRelativeTimeChange("2026-04-07T11:57:30.000Z", nowMs)).toBe(30_000);
    // "3h ago" holds until the 4h mark.
    expect(msUntilRelativeTimeChange("2026-04-07T08:30:00.000Z", nowMs)).toBe(30 * 60_000);
    // "2d ago" holds until the 3d mark.
    expect(msUntilRelativeTimeChange("2026-04-05T00:00:00.000Z", nowMs)).toBe(12 * 3_600_000);
    // A future timestamp reads "just now" until a minute after it.
    expect(msUntilRelativeTimeChange("2026-04-07T12:00:10.000Z", nowMs)).toBe(70_000);
    // A far-future timestamp stays within setTimeout's range.
    expect(msUntilRelativeTimeChange("2026-06-01T00:00:00.000Z", nowMs)).toBe(86_400_000);
  });

  it("keeps the elapsed snapshot stable while the label is unchanged", () => {
    const at = "2026-04-07T11:57:30.000Z";
    expect(relativeTimeElapsedMs(at, nowMs)).toBe(2 * 60_000);
    expect(relativeTimeElapsedMs(at, nowMs + 29_999)).toBe(2 * 60_000);
    expect(relativeTimeElapsedMs(at, nowMs + 30_000)).toBe(3 * 60_000);
  });
});

describe("formatElapsedDurationLabel", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-07T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns just now when the instant is current or in the future", () => {
    expect(formatElapsedDurationLabel("2026-04-07T12:00:00.000Z")).toBe("just now");
    expect(formatElapsedDurationLabel("2026-04-07T12:01:00.000Z")).toBe("just now");
  });

  it("formats seconds, minutes, hours, and days", () => {
    expect(formatElapsedDurationLabel("2026-04-07T11:59:45.000Z")).toBe("15s");
    expect(formatElapsedDurationLabel("2026-04-07T11:45:00.000Z")).toBe("15m");
    expect(formatElapsedDurationLabel("2026-04-07T06:00:00.000Z")).toBe("6h");
    expect(formatElapsedDurationLabel("2026-04-03T12:00:00.000Z")).toBe("4d");
  });
});

// Node re-resolves the default zone when TZ is assigned, like a renderer after the OS zone changes.
function useTimeZone(timeZone: string): Disposable {
  const previous = process.env.TZ;
  process.env.TZ = timeZone;
  return {
    [Symbol.dispose]: () => {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    },
  };
}

it("writes full timestamps in the system locale", async () => {
  using _zone = useTimeZone("UTC");
  vi.stubGlobal("window", { desktopBridge: { getSystemLocale: () => "de-DE" } });
  vi.resetModules();
  try {
    const { formatFullTimestamp } = await import("./timestampFormat");
    expect(formatFullTimestamp("2026-11-19T18:05:00.000Z", "24-hour")).toBe("19.11.2026, 18:05:00");
  } finally {
    vi.unstubAllGlobals();
  }
});

it("localizes the day period while honoring the system clock and explicit 24-hour mode", async () => {
  using _zone = useTimeZone("UTC");
  vi.stubGlobal("window", { desktopBridge: { getSystemLocale: () => "en-US" } });
  vi.resetModules();
  try {
    const { formatShortTimestamp } = await import("./timestampFormat");
    const date = "2026-11-19T18:05:00.000Z";
    expect(formatShortTimestamp(date, "locale", "zh")).toBe("下午6:05");
    expect(formatShortTimestamp(date, "24-hour", "zh")).toBe("18:05");
  } finally {
    vi.unstubAllGlobals();
  }
});

describe("timestamps in an explicit time zone", () => {
  // 23:00 UTC on July 1 is 7 PM on July 1 in New York, whatever the host zone.
  const now = Date.parse("2026-07-01T23:00:00.000Z");
  const zone = "America/New_York";

  it("picks relative days from the calendar in that zone", () => {
    expect(formatUpcomingTimestamp("2026-07-02T00:30:00.000Z", "12-hour", now, zone)).not.toMatch(
      /tomorrow/,
    );
    expect(formatUpcomingTimestamp("2026-07-02T05:30:00.000Z", "12-hour", now, zone)).toMatch(
      /^tomorrow at /,
    );
    expect(formatDayAwareTimestamp("2026-07-01T03:30:00.000Z", "12-hour", now, zone)).toMatch(
      /^yesterday at /,
    );
  });
});

describe("timestamps after the system time zone changes", () => {
  // Built fresh with an explicit zone, so expectations follow the host locale but not a stale zone.
  const timeIn = (iso: string, timeZone: string) =>
    new Intl.DateTimeFormat(undefined, {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone,
    }).format(new Date(iso));
  const dayIn = (iso: string, timeZone: string) =>
    new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      timeZone,
    }).format(new Date(iso));

  it("renders the gutter label in the new zone", () => {
    const sameDay = "2026-11-07T04:45:43.877Z";
    const earlierInWeek = "2026-11-04T20:00:00.000Z";
    const now = Date.parse(sameDay);
    using _zone = useTimeZone("America/New_York");
    expect([
      formatDayAwareTimestamp(sameDay, "12-hour", now),
      formatDayAwareTimestamp(earlierInWeek, "12-hour", now),
    ]).toEqual([
      timeIn(sameDay, "America/New_York"),
      `${dayIn(earlierInWeek, "America/New_York")} ${timeIn(earlierInWeek, "America/New_York")}`,
    ]);

    process.env.TZ = "Asia/Bangkok";
    expect([
      formatDayAwareTimestamp(sameDay, "12-hour", now),
      formatDayAwareTimestamp(earlierInWeek, "12-hour", now),
    ]).toEqual([
      timeIn(sameDay, "Asia/Bangkok"),
      `${dayIn(earlierInWeek, "Asia/Bangkok")} ${timeIn(earlierInWeek, "Asia/Bangkok")}`,
    ]);
  });

  it("renders date and time labels in the new zone", () => {
    const iso = "2026-11-07T04:45:00.000Z";
    const dateTimeIn = (timeZone: string) =>
      new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
        hour12: true,
        timeZone,
      }).format(new Date(iso));
    using _zone = useTimeZone("America/New_York");
    expect(formatDateTimeTimestamp(iso, "12-hour")).toBe(dateTimeIn("America/New_York"));

    process.env.TZ = "Asia/Bangkok";
    expect(formatDateTimeTimestamp(iso, "12-hour")).toBe(dateTimeIn("Asia/Bangkok"));
  });

  it("renders the tooltip in the new zone", () => {
    const monthEnd = "2026-10-31T20:00:00.000Z";
    using _zone = useTimeZone("America/New_York");
    expect(formatChatTimestampTooltip(monthEnd, "12-hour")).toBe(
      `${timeIn(monthEnd, "America/New_York")}, 31/10/2026`,
    );

    process.env.TZ = "Asia/Bangkok";
    expect(formatChatTimestampTooltip(monthEnd, "12-hour")).toBe(
      `${timeIn(monthEnd, "Asia/Bangkok")}, 01/11/2026`,
    );
  });
});
