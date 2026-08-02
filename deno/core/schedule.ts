/**
 * Local-time scheduling for recurring automations.
 *
 * The dispatcher runs on a short cron in UTC, so "Tuesday 07:00 in Europe/Rome"
 * has to be evaluated against the operator's zone, and a run that already fired
 * today must not fire again when the next tick lands in the same local day.
 */

export type ZonedDateParts = {
  /** ISO weekday, 1 = Monday … 7 = Sunday. 0 when the zone is unknown. */
  weekday: number;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
};

const WEEKDAY_INDEX: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

export function getZonedDateParts(date: Date, timeZone: string): ZonedDateParts {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    hour12: false,
  }).formatToParts(date);

  const getPart = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return {
    weekday: WEEKDAY_INDEX[getPart("weekday")] ?? 0,
    year: Number(getPart("year")),
    month: Number(getPart("month")),
    day: Number(getPart("day")),
    hour: Number(getPart("hour")),
    minute: Number(getPart("minute")),
  };
}

/** `YYYY-MM-DD` in the target zone — the once-per-day guard key. */
export function getLocalDateKey(parts: Pick<ZonedDateParts, "year" | "month" | "day">): string {
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

export type WeeklyScheduleInput = {
  now: Date;
  timeZone: string;
  /** ISO weekday, 1 = Monday. */
  weekday: number;
  hourLocal: number;
  minuteLocal: number;
  /** ISO timestamp of the last successful run, if any. */
  lastSentAt?: string | null;
};

/**
 * True once the local weekday and time-of-day have been reached and nothing was
 * sent yet in the current local day. Deliberately "at or after", not "exactly
 * at": a missed tick still fires later the same day.
 */
export function isWeeklyScheduleDue(input: WeeklyScheduleInput): boolean {
  const nowParts = getZonedDateParts(input.now, input.timeZone);

  if (nowParts.weekday !== input.weekday) return false;
  if (nowParts.hour < input.hourLocal) return false;
  if (nowParts.hour === input.hourLocal && nowParts.minute < input.minuteLocal) return false;

  if (!input.lastSentAt) return true;

  const lastSent = new Date(input.lastSentAt);
  if (Number.isNaN(lastSent.getTime())) return true;

  return (
    getLocalDateKey(getZonedDateParts(lastSent, input.timeZone)) !== getLocalDateKey(nowParts)
  );
}
