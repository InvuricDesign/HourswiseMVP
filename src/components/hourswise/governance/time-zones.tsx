import { type WindowDay, clockText } from "@/server/domain/governance";
import { cx } from "@/utils/cx";

export type WindowView = {
    teamZone: string | null;
    clientZone: string | null;
    viewerZone: string | null;
    hours: { start: string; end: string };
    days: WindowDay[];
};

const DAY = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" });
const clamp = (m: number) => Math.max(0, Math.min(1440, m));
const pct = (m: number) => `${(clamp(m) / 1440) * 100}%`;
const span = (r: [number, number]) => ({ left: pct(r[0]), width: `${((clamp(r[1]) - clamp(r[0])) / 1440) * 100}%` });

/** The overlap of this week's working days, in plain words (for the overview header). */
export function overlapText(w: WindowView): string {
    const o = w.days.find((d) => d.overlap)?.overlap;
    return o ? `${clockText(o[0])} to ${clockText(o[1])} your time` : "No shared working hours";
}

/**
 * Communication Window (M13.07): a day strip per working day with the team's and the client's working hours in the
 * viewer's time zone, the overlap highlighted. The client side uses the workspace's hours in the client's zone.
 */
export const TimeZonesPanel = ({ view }: { view: WindowView }) => {
    const shared = view.days.find((d) => d.overlap)?.overlap ?? null;
    return (
        <section className="flex hw-rise flex-col gap-3 rounded-xl border border-secondary p-5" aria-labelledby="time-zones">
            <div>
                <h2 id="time-zones" className="font-display text-md font-semibold text-primary">
                    Time zones
                </h2>
                <p className="text-sm text-tertiary">
                    Team {view.teamZone ?? "UTC"}, client {view.clientZone ?? "UTC"}, shown in {view.viewerZone ?? "UTC"}.{" "}
                    {shared ? (
                        <span className="font-medium text-primary">
                            Both working: {clockText(shared[0])} to {clockText(shared[1])} your time.
                        </span>
                    ) : (
                        <span className="font-medium text-warning-primary">The working hours don't overlap. Plan calls early or late.</span>
                    )}
                </p>
            </div>
            <div className="flex flex-col gap-2" role="table" aria-label="Working hours this week">
                <div className="ml-12 flex justify-between text-xs text-quaternary" aria-hidden>
                    <span>00:00</span>
                    <span>06:00</span>
                    <span>12:00</span>
                    <span>18:00</span>
                    <span>24:00</span>
                </div>
                {view.days.map((d) => (
                    <div key={d.day} className="flex items-center gap-2" role="row" data-window-day>
                        <span className="w-10 text-xs font-medium text-tertiary" role="rowheader">
                            {DAY(d.day)}
                        </span>
                        <div className="relative h-7 flex-1 overflow-hidden rounded-md bg-secondary" role="cell">
                            {d.team && (
                                <span
                                    className="absolute top-0 h-3 rounded-sm bg-brand-solid/50"
                                    style={span(d.team)}
                                    title={`Team ${clockText(d.team[0])} to ${clockText(d.team[1])}`}
                                />
                            )}
                            {d.client && (
                                <span
                                    className="absolute bottom-0 h-3 rounded-sm bg-utility-blue-400"
                                    style={span(d.client)}
                                    title={`Client ${clockText(d.client[0])} to ${clockText(d.client[1])}`}
                                />
                            )}
                            {d.overlap && (
                                <span
                                    className={cx("absolute inset-y-0 rounded-sm ring-2 ring-brand ring-inset")}
                                    style={span(d.overlap)}
                                    title={`Overlap ${clockText(d.overlap[0])} to ${clockText(d.overlap[1])}`}
                                    data-overlap
                                />
                            )}
                        </div>
                    </div>
                ))}
                <div className="ml-12 flex flex-wrap gap-4 text-xs text-tertiary">
                    <span className="flex items-center gap-1.5">
                        <span className="h-2.5 w-4 rounded-sm bg-brand-solid/50" /> Team
                    </span>
                    <span className="flex items-center gap-1.5">
                        <span className="h-2.5 w-4 rounded-sm bg-utility-blue-400" /> Client
                    </span>
                    <span className="flex items-center gap-1.5">
                        <span className="h-2.5 w-4 rounded-sm ring-2 ring-brand ring-inset" /> Both working
                    </span>
                </div>
            </div>
        </section>
    );
};
