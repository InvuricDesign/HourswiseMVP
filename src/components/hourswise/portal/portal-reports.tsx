"use client";

import { useState } from "react";
import { ReportBody, longDay } from "@/components/hourswise/reports/report-body";
import type { PortalReport } from "@/server/ports";

/** Reports the team shared with this client user (Spec D M15.04), newest first; the latest opens by default. */
export const PortalReports = ({ reports }: { reports: PortalReport[] }) => {
    const [open, setOpen] = useState<string | null>(reports[0]?.id ?? null);
    return (
        <section className="flex flex-col gap-3" aria-label="Reports">
            <h2 className="font-display text-md font-semibold text-primary">Reports</h2>
            {reports.map((r) => (
                <article key={r.id} className="rounded-xl border border-secondary bg-primary">
                    <button
                        type="button"
                        aria-expanded={open === r.id}
                        onClick={() => setOpen(open === r.id ? null : r.id)}
                        className="flex w-full flex-wrap items-center justify-between gap-2 px-5 py-4 text-left transition hover:bg-primary_hover"
                    >
                        <span>
                            <span className="block text-sm font-semibold text-primary">
                                {r.title}
                                {r.version > 1 ? ` (version ${r.version})` : ""}
                            </span>
                            <span className="block text-xs text-tertiary">
                                {longDay(r.periodStart)} to {longDay(r.periodEnd)} · shared {longDay(r.sharedAt)}
                            </span>
                        </span>
                        <span className="text-sm font-semibold text-brand-secondary">{open === r.id ? "Hide" : "Read"}</span>
                    </button>
                    {open === r.id && (
                        <div className="border-t border-secondary px-5 py-4">
                            <ReportBody intro={r.intro} summary={r.summary} sections={r.sections} />
                        </div>
                    )}
                </article>
            ))}
        </section>
    );
};
