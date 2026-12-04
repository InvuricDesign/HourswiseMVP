/** Date helpers shared by the plan screen and the server plan domain (UTC whole days). */
const DAY_MS = 86_400_000;

export const toDay = (iso: string) => Math.floor(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY_MS);
export const fromDay = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);
export const addDays = (iso: string, days: number) => fromDay(toDay(iso) + days);
/** 0 = Monday ... 6 = Sunday. 1970-01-01 was a Thursday (3). */
export const weekdayOf = (day: number) => (((day + 3) % 7) + 7) % 7;
