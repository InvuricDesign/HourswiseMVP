/**
 * Time zones for pickers. Browsers still use some old names (Chrome reports Asia/Calcutta for India),
 * so names are brought to their current form before they are shown, matched or saved.
 */
const CURRENT: Record<string, string> = {
    "Asia/Calcutta": "Asia/Kolkata",
    "Asia/Saigon": "Asia/Ho_Chi_Minh",
    "Asia/Katmandu": "Asia/Kathmandu",
    "Asia/Rangoon": "Asia/Yangon",
    "Europe/Kiev": "Europe/Kyiv",
    "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
    "Atlantic/Faeroe": "Atlantic/Faroe",
    "Pacific/Truk": "Pacific/Chuuk",
    "Pacific/Ponape": "Pacific/Pohnpei",
};

export const currentZoneName = (zone: string) => CURRENT[zone] ?? zone;

/** The browser's own time zone, in its current name. */
export const detectTimeZone = () => {
    try {
        return currentZoneName(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
    } catch {
        return "UTC";
    }
};

/** Every time zone the browser knows, current names, sorted, always including the ones passed in. */
export function timeZoneList(...include: (string | null | undefined)[]): string[] {
    const known = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : ["UTC"];
    const set = new Set(known.map(currentZoneName));
    for (const z of include) if (z) set.add(currentZoneName(z));
    return [...set].sort();
}

/** Minutes ahead of UTC for a zone on a given day ("Asia/Kolkata" gives 330). */
function utcOffsetMinutes(zone: string, at: Date = new Date()): number | null {
    try {
        const part = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "shortOffset" })
            .formatToParts(at)
            .find((p) => p.type === "timeZoneName")?.value;
        if (!part) return null;
        const m = /GMT(?:([+-])(\d{1,2})(?::(\d{2}))?)?/.exec(part);
        if (!m) return null;
        if (!m[1]) return 0;
        return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0));
    } catch {
        return null;
    }
}

const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const toClock = (mins: number) => {
    const m = ((mins % 1440) + 1440) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/**
 * Shared working hours when both sides work the same hours in their own zone (M05.01: client
 * time zone shows the overlap). Returned in the project's time zone; null when either zone is unknown.
 */
export function workingOverlap(
    projectZone: string,
    clientZone: string,
    hours: { start: string; end: string },
    at: Date = new Date(),
): { minutes: number; from: string; to: string } | null {
    const a = utcOffsetMinutes(projectZone, at);
    const b = utcOffsetMinutes(clientZone, at);
    if (a === null || b === null) return null;
    const start = toMinutes(hours.start);
    const end = toMinutes(hours.end);
    // The client's day, expressed in project time.
    const shift = a - b;
    const from = Math.max(start, start + shift);
    const to = Math.min(end, end + shift);
    if (to <= from) return { minutes: 0, from: "", to: "" };
    return { minutes: to - from, from: toClock(from), to: toClock(to) };
}

/** Today's date (YYYY-MM-DD) in a time zone; the server's UTC date when the zone is unknown. */
export function todayIn(timeZone: string | null, at: number = Date.now()): string {
    try {
        if (timeZone) return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));
    } catch {
        // An unknown zone falls back to UTC.
    }
    return new Date(at).toISOString().slice(0, 10);
}
