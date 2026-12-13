/** Dates as Certs shows them, in UTC or the device's zone, and the Check at instant. */

import { parseClock, parseIsoDate } from "@tools/ui";

export type Zone = "utc" | "local";

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** Minutes east of UTC in the device's zone at an instant. */
export const localOffset = (ms: number): number => -new Date(ms).getTimezoneOffset();

function zoneName(ms: number): string {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZoneName: "short" })
      .formatToParts(new Date(ms))
      .find((p) => p.type === "timeZoneName");
    if (part) return part.value;
  } catch {
    /* fall back to the offset */
  }
  const offset = localOffset(ms);
  return `UTC${offset < 0 ? "-" : "+"}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
}

/** `2027-03-01 12:00:00 UTC`, or the device's wall clock and zone name. */
export function formatInstant(ms: number, zone: Zone): string {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return "—";
  const utc = zone === "utc";
  const year = utc ? date.getUTCFullYear() : date.getFullYear();
  const parts = utc
    ? [
        date.getUTCMonth() + 1,
        date.getUTCDate(),
        date.getUTCHours(),
        date.getUTCMinutes(),
        date.getUTCSeconds(),
      ]
    : [date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds()];
  const [month, day, hour, minute, second] = parts.map((n) => pad(n!));
  return `${pad(year, 4)}-${month}-${day} ${hour}:${minute}:${second} ${utc ? "UTC" : zoneName(ms)}`;
}

/** "84 days", "1 day", "less than a day". */
export function days(ms: number): string {
  const whole = Math.floor(Math.abs(ms) / 86_400_000);
  return whole === 0
    ? "less than a day"
    : `${whole.toLocaleString("en-US")} day${whole === 1 ? "" : "s"}`;
}

export type CheckAt =
  { kind: "now" } | { kind: "at"; ms: number; note?: string } | { kind: "invalid"; reason: string };

/**
 * The instant typed in Check at, in the chosen zone: a date (and a time, midnight without one; a
 * time alone is today's). In local time, a wall-clock time that a clock change repeats or skips
 * resolves to its earlier instant, and says so.
 */
export function resolveCheckAt(
  dateText: string,
  clockText: string,
  zone: Zone,
  now: number,
  offsetAt: (ms: number) => number = localOffset
): CheckAt {
  if (!dateText.trim() && !clockText.trim()) return { kind: "now" };
  const clock = clockText.trim() ? parseClock(clockText) : { minutes: 0, second: 0 };
  if (!clock) return { kind: "invalid", reason: "Check at: the time is not HH:MM" };
  let date = dateText.trim() ? parseIsoDate(dateText) : undefined;
  if (dateText.trim() && !date)
    return { kind: "invalid", reason: "Check at: the date is not YYYY-MM-DD" };
  if (!date) {
    const today = new Date(zone === "utc" ? now : now + offsetAt(now) * 60_000);
    date = {
      year: today.getUTCFullYear(),
      month: today.getUTCMonth() + 1,
      day: today.getUTCDate(),
    };
  }
  const instant = new Date(
    Date.UTC(2000, 0, 1, Math.floor(clock.minutes / 60), clock.minutes % 60, clock.second)
  );
  // Date.UTC would read years 0 to 99 as 1900 to 1999.
  instant.setUTCFullYear(date.year, date.month - 1, date.day);
  const naive = instant.getTime();
  if (zone === "utc") return { kind: "at", ms: naive };
  const offsets = [
    ...new Set([
      offsetAt(naive - 36 * 3_600_000),
      offsetAt(naive),
      offsetAt(naive + 36 * 3_600_000),
    ]),
  ];
  const candidates = offsets.map((offset) => naive - offset * 60_000);
  const valid = candidates.filter((ms, i) => offsetAt(ms) === offsets[i]).sort((a, b) => a - b);
  if (valid.length === 1) return { kind: "at", ms: valid[0]! };
  const earliest = Math.min(...(valid.length ? valid : candidates));
  return {
    kind: "at",
    ms: earliest,
    note: `Check at falls in a clock change: ${valid.length ? "it happens twice" : "the clock skips it"}, and the earlier instant is used`,
  };
}
