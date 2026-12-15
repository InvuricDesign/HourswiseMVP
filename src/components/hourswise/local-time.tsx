"use client";

import { useSyncExternalStore } from "react";
import { DAY_TIME, formatMoment } from "@/lib/dates";

const never = () => () => {};

/** False while the server renders the page (and while the browser takes it over), true after: for anything that depends on the viewer's clock or zone. */
export const useInBrowser = () =>
    useSyncExternalStore(
        never,
        () => true,
        () => false,
    );

/**
 * A moment shown in the viewer's own time zone. The server doesn't know that zone, so the first paint shows nothing and
 * the browser fills it in at once; server and browser never disagree, so React has nothing to correct.
 */
export const LocalTime = ({ iso, options = DAY_TIME, className }: { iso: string | Date; options?: Intl.DateTimeFormatOptions; className?: string }) => {
    const inBrowser = useInBrowser();
    const value = iso instanceof Date ? iso.toISOString() : iso;
    return (
        <time dateTime={value} className={className}>
            {inBrowser ? formatMoment(value, options) : ""}
        </time>
    );
};
