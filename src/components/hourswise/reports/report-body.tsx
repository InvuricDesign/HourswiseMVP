import type { Line, ReportSection } from "@/server/domain/reports";
import { cx } from "@/utils/cx";

const TONE: Record<NonNullable<Line["tone"]>, string> = { good: "text-success-primary", warning: "text-warning-primary", error: "text-error-primary" };
export const asOf = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const longDay = (iso: string) =>
    new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

/** Planned against done, as two thin bars on one scale (0 to 100%). */
export const ProgressBars = ({ planned, actual }: { planned: number | null; actual: number | null }) =>
    planned === null && actual === null ? null : (
        <div className="flex flex-col gap-2" role="img" aria-label={`Planned by today ${planned ?? "unknown"}%, done ${actual ?? "unknown"}%`}>
            {[
                { label: "Planned by today", value: planned, bar: "bg-quaternary" },
                { label: "Done", value: actual, bar: "bg-brand-solid" },
            ].map((b) =>
                b.value === null ? null : (
                    <div key={b.label} className="flex items-center gap-3 text-xs text-tertiary">
                        <span className="w-28 shrink-0">{b.label}</span>
                        <span className="h-2 flex-1 overflow-hidden rounded-full bg-secondary">
                            <span className={cx("block h-full rounded-full", b.bar)} style={{ width: `${Math.max(0, Math.min(100, b.value))}%` }} />
                        </span>
                        <span className="w-10 text-right font-semibold text-secondary">{b.value}%</span>
                    </div>
                ),
            )}
        </div>
    );

export const SectionLines = ({ lines }: { lines: Line[] }) => (
    <ul className="flex flex-col gap-1.5 text-sm">
        {lines.map((l, i) => (
            <li key={i} className="flex flex-wrap items-baseline gap-x-2">
                <span className={cx("text-secondary", l.tone && TONE[l.tone], l.tone && "font-medium")}>{l.text}</span>
                {l.note && <span className="text-xs text-quaternary">{l.note}</span>}
            </li>
        ))}
    </ul>
);

/** A report as people read it: in the editor's preview, shared in Hourswise and in the client portal. */
export const ReportBody = ({ intro, summary, sections }: { intro: string | null; summary: string | null; sections: ReportSection[] }) => (
    <div className="flex flex-col gap-5">
        {intro && <p className="text-sm whitespace-pre-wrap text-tertiary">{intro}</p>}
        {summary && <p className="text-md whitespace-pre-wrap text-primary">{summary}</p>}
        {sections.map((s) => (
            <section key={s.key} className="flex flex-col gap-3 border-t border-secondary pt-4" aria-label={s.title}>
                <h3 className="font-display text-md font-semibold text-primary">{s.title}</h3>
                {s.narrative && <p className="text-sm whitespace-pre-wrap text-secondary">{s.narrative}</p>}
                {s.chart && <ProgressBars planned={s.chart.planned} actual={s.chart.actual} />}
                <SectionLines lines={s.lines} />
                <span className="text-xs text-quaternary" suppressHydrationWarning>
                    As of {asOf(s.asOf)}
                </span>
            </section>
        ))}
    </div>
);
