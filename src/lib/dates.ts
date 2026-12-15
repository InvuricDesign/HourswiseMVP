/**
 * Dates on screen, the same on the server and in the browser (so pages never show one value and then another).
 *
 * Two kinds of value:
 * - A calendar day ("2026-12-08": a due date, a start date): it is the same day everywhere, so it is formatted in UTC.
 * - A moment (a timestamp: "calculated at", "saved at"): it depends on where the viewer is, so it is only formatted
 *   in the browser, with `LocalTime` (components/hourswise/local-time.tsx).
 * Both use one locale: day before month ("8 Dec 2026") and a 12 hour clock ("5:43 pm").
 */
export const DATE_LOCALE = "en-GB";

export const DAY_SHORT: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
export const DAY_MEDIUM: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };
export const DAY_LONG: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric" };
export const TIME: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit", hour12: true };
export const DAY_TIME: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true };

/** A calendar day ("2026-12-08", or the day part of a timestamp) as words. */
export function formatDay(iso: string, options?: Intl.DateTimeFormatOptions): string;
export function formatDay(iso: string | null | undefined, options?: Intl.DateTimeFormatOptions): string | null;
export function formatDay(iso: string | null | undefined, options: Intl.DateTimeFormatOptions = DAY_MEDIUM) {
    if (!iso) return null;
    return new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString(DATE_LOCALE, { ...options, timeZone: "UTC" });
}

/** A moment in the viewer's own time zone. Browser only: on the server, use `LocalTime`. */
export const formatMoment = (iso: string | Date, options: Intl.DateTimeFormatOptions = DAY_TIME, timeZone?: string) =>
    (iso instanceof Date ? iso : new Date(iso)).toLocaleString(DATE_LOCALE, { ...options, ...(timeZone ? { timeZone } : {}) });
