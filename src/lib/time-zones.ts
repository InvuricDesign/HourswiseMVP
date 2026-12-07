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
