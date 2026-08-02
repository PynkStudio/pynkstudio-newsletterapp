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
export declare function getZonedDateParts(date: Date, timeZone: string): ZonedDateParts;
/** `YYYY-MM-DD` in the target zone — the once-per-day guard key. */
export declare function getLocalDateKey(parts: Pick<ZonedDateParts, "year" | "month" | "day">): string;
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
export declare function isWeeklyScheduleDue(input: WeeklyScheduleInput): boolean;
//# sourceMappingURL=schedule.d.ts.map