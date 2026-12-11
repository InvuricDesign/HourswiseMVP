"use client";

import { useState } from "react";
import { LineChartUp01 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { Button } from "@/components/base/buttons/button";
import { GhostTable, PreviewEmptyState } from "@/components/hourswise/previews";
import type { VarianceView } from "@/server/services/capacity-service";
import { cx } from "@/utils/cx";

const fmt = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });
// Validated pair (dataviz validator, light surface): brand 600 for actual, orange 500 for planned; planned is also dashed.
const ACTUAL = "var(--color-brand-600)";
const PLANNED = "var(--color-utility-orange-500)";

/** Variance against the baseline (M08.07): planned and actual complete over time, slips, and the forecast end. */
export const VarianceScreen = ({ projectId, v, preview = false }: { projectId: string; v: VarianceView; preview?: boolean }) => {
    const router = useRouter();
    if (v.version === null)
        return (
            <PreviewEmptyState
                icon={LineChartUp01}
                title="No baseline to compare with yet"
                description="Once the plan is approved, this shows how actual progress compares with it, which dates slipped and where the end is heading."
                actions={<Button href={preview ? "#" : `/projects/${projectId}/plan`}>Open the plan</Button>}
                preview={<GhostTable rows={4} />}
            />
        );
    const late = v.daysLate ?? 0;
    return (
        <div className="flex flex-col gap-5">
            <div className="flex hw-rise flex-wrap items-center gap-3">
                <label className="flex items-center gap-1.5 text-sm text-tertiary">
                    Compared with
                    <select
                        aria-label="Baseline version"
                        value={v.version}
                        onChange={(e) => !preview && router.push(`/projects/${projectId}/progress?tab=variance&version=${e.target.value}`)}
                        className="h-9 rounded-lg bg-primary px-3 text-sm text-secondary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand"
                    >
                        {v.versions.map((n, i) => (
                            <option key={n} value={n}>
                                Baseline v{n}
                                {i === 0 ? " (latest)" : ""}
                            </option>
                        ))}
                    </select>
                </label>
            </div>

            <div className="grid hw-rise gap-4 sm:grid-cols-3" style={{ animationDelay: "60ms" }}>
                <Stat label="Baseline end" value={v.baselineEnd ? fmt(v.baselineEnd) : "Not set"} />
                <Stat label="Forecast end" value={v.forecastEnd ? fmt(v.forecastEnd) : "Not set"} hint="The current end of the critical path" />
                <Stat
                    label="Difference"
                    value={
                        v.daysLate === null
                            ? "Not known"
                            : late === 0
                              ? "On time"
                              : late > 0
                                ? `${late} working day${late === 1 ? "" : "s"} late`
                                : `${-late} working day${late === -1 ? "" : "s"} early`
                    }
                    tone={late > 0 ? "bad" : "neutral"}
                />
            </div>

            <section className="hw-rise rounded-xl border border-secondary p-5" aria-label="Planned and actual complete" style={{ animationDelay: "120ms" }}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                    <h2 className="font-display text-md font-semibold text-primary">Planned and actual complete</h2>
                    <ul className="flex gap-4 text-xs text-tertiary" aria-label="Legend">
                        <li className="flex items-center gap-1.5">
                            <svg width="18" height="4" aria-hidden>
                                <line x1="0" y1="2" x2="18" y2="2" stroke={PLANNED} strokeWidth="2" strokeDasharray="4 3" />
                            </svg>
                            Planned
                        </li>
                        <li className="flex items-center gap-1.5">
                            <svg width="18" height="4" aria-hidden>
                                <line x1="0" y1="2" x2="18" y2="2" stroke={ACTUAL} strokeWidth="2" />
                            </svg>
                            Actual
                        </li>
                    </ul>
                </div>
                {v.series.length < 2 ? (
                    <p className="text-sm text-tertiary">The chart starts once the baseline's first day has passed.</p>
                ) : (
                    <Chart series={v.series} />
                )}
                <p className="mt-2 text-xs text-quaternary">
                    Weighted by effort, or 4 hours per working day without one. Past days use the progress log as it stood that day.
                </p>
            </section>

            <section className="hw-rise rounded-xl border border-secondary" aria-label="Slips" style={{ animationDelay: "180ms" }}>
                <h2 className="border-b border-secondary px-5 py-3 font-display text-md font-semibold text-primary">Slips against the baseline</h2>
                {v.slips.length === 0 ? (
                    <p className="px-5 py-4 text-sm text-tertiary">No milestone or deliverable is later than in the baseline.</p>
                ) : (
                    <table className="w-full text-sm">
                        <thead className="bg-secondary/40 text-xs text-tertiary">
                            <tr>
                                <th scope="col" className="px-5 py-2 text-left font-medium">
                                    Item
                                </th>
                                <th scope="col" className="px-3 py-2 text-left font-medium">
                                    Owner
                                </th>
                                <th scope="col" className="px-3 py-2 text-left font-medium">
                                    Baseline
                                </th>
                                <th scope="col" className="px-3 py-2 text-left font-medium">
                                    Now
                                </th>
                                <th scope="col" className="px-5 py-2 text-right font-medium">
                                    Late
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {v.slips.map((s) => (
                                <tr key={s.id} className="border-t border-secondary">
                                    <td className="px-5 py-2">
                                        <a
                                            href={preview ? "#" : `/projects/${projectId}/plan?item=${s.id}`}
                                            className="font-medium text-primary hover:underline"
                                        >
                                            {s.title}
                                        </a>
                                        <span className="ml-2 text-xs text-tertiary capitalize">{s.type}</span>
                                    </td>
                                    <td className="px-3 py-2 text-secondary">{s.ownerName ?? "No owner"}</td>
                                    <td className="px-3 py-2 text-secondary tabular-nums">{fmt(s.baselineDate)}</td>
                                    <td className="px-3 py-2 text-secondary tabular-nums">{fmt(s.currentDate)}</td>
                                    <td className="px-5 py-2 text-right font-medium text-error-primary tabular-nums">
                                        {s.daysLate} working day{s.daysLate === 1 ? "" : "s"}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </section>
        </div>
    );
};

const Stat = ({ label, value, hint, tone = "neutral" }: { label: string; value: string; hint?: string; tone?: "bad" | "neutral" }) => (
    <div className="rounded-xl border border-secondary p-5">
        <p className="text-sm text-tertiary">{label}</p>
        <p className={cx("mt-1 font-display text-xl font-semibold", tone === "bad" ? "text-error-primary" : "text-primary")}>{value}</p>
        {hint && <p className="text-xs text-quaternary">{hint}</p>}
    </div>
);

/** Two lines on one 0 to 100% axis, with a crosshair and tooltip on hover. */
const Chart = ({ series }: { series: VarianceView["series"] }) => {
    const [hover, setHover] = useState<number | null>(null);
    const W = 720;
    const H = 240;
    const pad = { l: 40, r: 96, t: 12, b: 28 };
    const x = (i: number) => pad.l + (i / (series.length - 1)) * (W - pad.l - pad.r);
    const y = (v: number) => pad.t + (1 - v / 100) * (H - pad.t - pad.b);
    const path = (key: "planned" | "actual") => series.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p[key] ?? 0).toFixed(1)}`).join(" ");
    const last = series[series.length - 1];
    const ticks = [0, 25, 50, 75, 100];
    const labels = [0, Math.floor((series.length - 1) / 2), series.length - 1];
    const sep = Math.abs(y(last.planned) - y(last.actual ?? 0)) < 14;
    const onMove = (e: React.MouseEvent<SVGRectElement>) => {
        const box = e.currentTarget.getBoundingClientRect();
        const px = ((e.clientX - box.left) / box.width) * (W - pad.l - pad.r);
        setHover(Math.max(0, Math.min(series.length - 1, Math.round((px / (W - pad.l - pad.r)) * (series.length - 1)))));
    };
    const h = hover !== null ? series[hover] : null;
    return (
        <div className="relative">
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Planned ${last.planned}%, actual ${last.actual}% complete today`}>
                {ticks.map((t) => (
                    <g key={t}>
                        <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="stroke-[var(--color-border-secondary)]" strokeWidth="1" />
                        <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="fill-[var(--color-text-quaternary)] text-[11px]">
                            {t}%
                        </text>
                    </g>
                ))}
                {labels.map((i) => (
                    <text
                        key={i}
                        x={x(i)}
                        y={H - 8}
                        textAnchor={i === 0 ? "start" : i === series.length - 1 ? "end" : "middle"}
                        className="fill-[var(--color-text-quaternary)] text-[11px]"
                    >
                        {fmt(series[i].day)}
                    </text>
                ))}
                <path d={path("planned")} fill="none" stroke={PLANNED} strokeWidth="2" strokeDasharray="6 4" strokeLinejoin="round" />
                <path d={path("actual")} fill="none" stroke={ACTUAL} strokeWidth="2" strokeLinejoin="round" />
                <text
                    x={x(series.length - 1) + 8}
                    y={y(last.planned) + (sep && last.planned >= (last.actual ?? 0) ? -4 : 4)}
                    className="fill-[var(--color-text-secondary)] text-[11px]"
                >
                    Planned {last.planned}%
                </text>
                <text
                    x={x(series.length - 1) + 8}
                    y={y(last.actual ?? 0) + (sep && last.planned >= (last.actual ?? 0) ? 12 : 4)}
                    className="fill-[var(--color-text-secondary)] text-[11px] font-semibold"
                >
                    Actual {last.actual}%
                </text>
                {h && hover !== null && (
                    <g>
                        <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} className="stroke-[var(--color-border-primary)]" strokeWidth="1" />
                        <circle cx={x(hover)} cy={y(h.planned)} r="4" fill={PLANNED} className="stroke-[var(--color-bg-primary)]" strokeWidth="2" />
                        <circle cx={x(hover)} cy={y(h.actual ?? 0)} r="4" fill={ACTUAL} className="stroke-[var(--color-bg-primary)]" strokeWidth="2" />
                    </g>
                )}
                <rect
                    x={pad.l}
                    y={pad.t}
                    width={W - pad.l - pad.r}
                    height={H - pad.t - pad.b}
                    fill="transparent"
                    onMouseMove={onMove}
                    onMouseLeave={() => setHover(null)}
                />
            </svg>
            {h && hover !== null && (
                <div
                    className="pointer-events-none absolute top-2 rounded-lg bg-primary px-3 py-2 text-xs shadow-lg ring-1 ring-secondary"
                    style={{ left: `${(x(hover) / W) * 100}%`, transform: hover > series.length / 2 ? "translateX(calc(-100% - 8px))" : "translateX(8px)" }}
                >
                    <p className="font-semibold text-primary">{fmt(h.day)}</p>
                    <p className="text-secondary">Planned {h.planned}%</p>
                    <p className="text-secondary">Actual {h.actual}%</p>
                </div>
            )}
        </div>
    );
};
