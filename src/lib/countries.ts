import { currentZoneName } from "@/lib/time-zones";

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/**
 * Countries and their usual working week (Spec A, M01.08). Data, not AI: instant, free, never fails.
 * Names come from the browser's own country list (Intl), so no names are hard coded.
 */

export const COUNTRY_CODES = (
    "AD AE AF AG AI AL AM AO AR AS AT AU AW AZ BA BB BD BE BF BG BH BI BJ BM BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CL CM CN CO CR CU CV CY CZ " +
    "DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM FO FR GA GB GD GE GH GI GL GM GN GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IQ IR IS IT JE JM " +
    "JO JP KE KG KH KI KM KN KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG MH MK ML MM MN MO MR MT MU MV MW MX MY MZ NA NE NG NI NL NO " +
    "NP NR NZ OM PA PE PG PH PK PL PR PS PT PW PY QA RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ TD TG TH TJ TL TM TN TO TR TT " +
    "TV TW TZ UA UG US UY UZ VA VC VE VG VN VU WS XK YE ZA ZM ZW"
).split(" ");

const COUNTRY_SET: ReadonlySet<string> = new Set(COUNTRY_CODES);

export const isCountryCode = (code: unknown): code is string => typeof code === "string" && COUNTRY_SET.has(code);

let names: Intl.DisplayNames | null = null;
export function countryName(code: string): string {
    try {
        names ??= new Intl.DisplayNames(["en"], { type: "region" });
        return names.of(code) ?? code;
    } catch {
        return code;
    }
}

/** Countries sorted by name, for pickers. */
export function countryOptions(): { code: string; name: string }[] {
    return COUNTRY_CODES.map((code) => ({ code, name: countryName(code) })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Working weeks that differ from Monday to Friday, in the order the week runs. */
const WEEKS: Record<string, Weekday[]> = {
    // Sunday to Thursday
    BD: ["sun", "mon", "tue", "wed", "thu"],
    BH: ["sun", "mon", "tue", "wed", "thu"],
    DZ: ["sun", "mon", "tue", "wed", "thu"],
    EG: ["sun", "mon", "tue", "wed", "thu"],
    IL: ["sun", "mon", "tue", "wed", "thu"],
    IQ: ["sun", "mon", "tue", "wed", "thu"],
    JO: ["sun", "mon", "tue", "wed", "thu"],
    KW: ["sun", "mon", "tue", "wed", "thu"],
    LY: ["sun", "mon", "tue", "wed", "thu"],
    MV: ["sun", "mon", "tue", "wed", "thu"],
    OM: ["sun", "mon", "tue", "wed", "thu"],
    PS: ["sun", "mon", "tue", "wed", "thu"],
    QA: ["sun", "mon", "tue", "wed", "thu"],
    SA: ["sun", "mon", "tue", "wed", "thu"],
    SD: ["sun", "mon", "tue", "wed", "thu"],
    SY: ["sun", "mon", "tue", "wed", "thu"],
    YE: ["sun", "mon", "tue", "wed", "thu"],
    // Saturday to Wednesday
    AF: ["sat", "sun", "mon", "tue", "wed"],
    IR: ["sat", "sun", "mon", "tue", "wed"],
    // Sunday to Friday
    NP: ["sun", "mon", "tue", "wed", "thu", "fri"],
    // Monday to Thursday and Saturday
    BN: ["mon", "tue", "wed", "thu", "sat"],
};

const MON_TO_FRI: Weekday[] = ["mon", "tue", "wed", "thu", "fri"];

/** The country's usual working days in the order the week runs there. */
export function workingWeekFor(country: string | null | undefined): Weekday[] {
    return [...(country && WEEKS[country] ? WEEKS[country] : MON_TO_FRI)];
}

/** Defaults for step 2 of company setup: working days, hours, check-in time, report day (last working day). */
export function workspaceDefaultsFor(country: string | null | undefined) {
    const week = workingWeekFor(country);
    const days = new Set(week);
    return {
        workingDays: WEEKDAYS.filter((d) => days.has(d)),
        workingHours: { start: "09:00", end: "18:00" },
        checkInTime: "10:00",
        reportDay: week[week.length - 1],
    };
}

/** A best guess at the country from the browser's time zone, so the picker starts on the right one. */
const ZONE_COUNTRY: Record<string, string> = {
    "Asia/Kolkata": "IN",
    "Asia/Calcutta": "IN",
    "Asia/Dubai": "AE",
    "Asia/Riyadh": "SA",
    "Asia/Qatar": "QA",
    "Asia/Kuwait": "KW",
    "Asia/Bahrain": "BH",
    "Asia/Muscat": "OM",
    "Asia/Jerusalem": "IL",
    "Asia/Tel_Aviv": "IL",
    "Africa/Cairo": "EG",
    "Asia/Amman": "JO",
    "Asia/Karachi": "PK",
    "Asia/Dhaka": "BD",
    "Asia/Kathmandu": "NP",
    "Asia/Colombo": "LK",
    "Asia/Singapore": "SG",
    "Asia/Kuala_Lumpur": "MY",
    "Asia/Jakarta": "ID",
    "Asia/Manila": "PH",
    "Asia/Bangkok": "TH",
    "Asia/Ho_Chi_Minh": "VN",
    "Asia/Hong_Kong": "HK",
    "Asia/Shanghai": "CN",
    "Asia/Tokyo": "JP",
    "Asia/Seoul": "KR",
    "Asia/Tehran": "IR",
    "Asia/Kabul": "AF",
    "Australia/Sydney": "AU",
    "Australia/Melbourne": "AU",
    "Australia/Brisbane": "AU",
    "Australia/Perth": "AU",
    "Australia/Adelaide": "AU",
    "Pacific/Auckland": "NZ",
    "Europe/London": "GB",
    "Europe/Dublin": "IE",
    "Europe/Paris": "FR",
    "Europe/Berlin": "DE",
    "Europe/Amsterdam": "NL",
    "Europe/Brussels": "BE",
    "Europe/Madrid": "ES",
    "Europe/Rome": "IT",
    "Europe/Zurich": "CH",
    "Europe/Stockholm": "SE",
    "Europe/Oslo": "NO",
    "Europe/Copenhagen": "DK",
    "Europe/Helsinki": "FI",
    "Europe/Warsaw": "PL",
    "Europe/Lisbon": "PT",
    "Europe/Istanbul": "TR",
    "Africa/Johannesburg": "ZA",
    "Africa/Lagos": "NG",
    "Africa/Nairobi": "KE",
    "America/New_York": "US",
    "America/Chicago": "US",
    "America/Denver": "US",
    "America/Phoenix": "US",
    "America/Los_Angeles": "US",
    "America/Anchorage": "US",
    "Pacific/Honolulu": "US",
    "America/Toronto": "CA",
    "America/Vancouver": "CA",
    "America/Mexico_City": "MX",
    "America/Sao_Paulo": "BR",
    "America/Argentina/Buenos_Aires": "AR",
    "America/Bogota": "CO",
    "America/Santiago": "CL",
    "America/Lima": "PE",
};

export const countryFromTimezone = (zone: string | null | undefined): string | null => (zone ? (ZONE_COUNTRY[currentZoneName(zone)] ?? null) : null);

/** "Invuric's", but "Invuric Technologies'" for names ending in s. */
export const possessive = (name: string) => (/s$/i.test(name.trim()) ? `${name}'` : `${name}'s`);
