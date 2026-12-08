"use client";

import { useState, useTransition } from "react";
import { Lightbulb02 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { addInsightToReportAction } from "@/app/(app)/report-actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { Pill } from "@/components/hourswise/people/people-kit";
import { GhostTable, PreviewEmptyState } from "@/components/hourswise/previews";
import { MIN_COMPLETED_TASKS, MIN_WEEKS } from "@/server/domain/patterns";
import type { ProjectInsights } from "@/server/services/pattern-service";

const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again." };

/**
 * Insights (M15.05): patterns from the project's history with the data behind each one. Add to report puts one
 * into a chosen draft report; nothing is added on its own.
 */
export const InsightsPanel = ({
    result,
    drafts = [],
    preview = false,
}: {
    result: ProjectInsights;
    /** Draft reports of the project the PM can add to; none for Leadership's read only view. */
    drafts?: { id: string; title: string; audience: "client" | "internal" }[];
    preview?: boolean;
}) => {
    if (!result.ready)
        return (
            <PreviewEmptyState
                icon={Lightbulb02}
                title="Not enough history yet"
                description={`Insights need at least ${MIN_WEEKS} weeks since the plan's baseline and ${MIN_COMPLETED_TASKS} completed tasks. ${result.missing.join(" ")}`}
                preview={<GhostTable rows={5} />}
            />
        );
    return (
        <div className="flex flex-col gap-4">
            <p className="text-sm text-tertiary">
                Calculated from this project&apos;s history, at project and phase level. No insight is about an individual person.
                {result.worded ? " Headlines are worded by AI; the calculated version is one click away." : ""}
            </p>
            {result.insights.map((i, n) => (
                <InsightCard key={i.key} insight={i} drafts={drafts} delay={n} preview={preview} />
            ))}
        </div>
    );
};

const InsightCard = ({
    insight: i,
    drafts,
    delay,
    preview,
}: {
    insight: Extract<ProjectInsights, { ready: true }>["insights"][number];
    drafts: { id: string; title: string; audience: "client" | "internal" }[];
    delay: number;
    preview: boolean;
}) => {
    const router = useRouter();
    const [busy, start] = useTransition();
    const [open, setOpen] = useState(false);
    const [calc, setCalc] = useState(false);
    const [to, setTo] = useState(drafts[0]?.id ?? "");
    const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const add = () =>
        start(async () => {
            if (preview) return setMsg({ tone: "success", text: "Preview only: nothing is saved." });
            const r = await addInsightToReportAction(to, i.key).catch(() => unreachable);
            setMsg(r.ok ? { tone: "success", text: r.message ?? "Added." } : { tone: "error", text: r.message });
            if (r.ok) router.refresh();
        });
    return (
        <section
            className="flex hw-rise flex-col gap-3 rounded-xl border border-secondary bg-primary p-5"
            style={{ animationDelay: `${delay * 60}ms` }}
            aria-label={i.title}
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-md font-semibold text-primary">{i.title}</h2>
                {i.level === "warning" && <Pill tone="warning">Worth a look</Pill>}
            </div>
            <p className="text-md text-secondary">{calc && i.calculated ? i.calculated : i.headline}</p>
            {i.calculated && (
                <button type="button" onClick={() => setCalc(!calc)} className="w-fit text-xs font-semibold text-tertiary hover:text-secondary">
                    {calc ? "Show the AI wording" : "Show the calculated wording"}
                </button>
            )}
            <p className="text-xs text-quaternary">{i.basis}</p>
            {i.evidence.length > 0 && (
                <>
                    <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => setOpen(!open)}
                        className="w-fit text-sm font-semibold text-brand-secondary hover:underline"
                    >
                        {open ? "Hide the data" : `Show the data (${i.evidence.length})`}
                    </button>
                    {open && (
                        <ul className="flex flex-col gap-1 text-sm" aria-label={`Data behind ${i.title}`}>
                            {i.evidence.map((e, k) => (
                                <li key={k}>
                                    {e.href ? (
                                        <a href={preview ? "#" : e.href} className="text-secondary hover:text-brand-secondary hover:underline">
                                            {e.text}
                                        </a>
                                    ) : (
                                        <span className="text-secondary">{e.text}</span>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                </>
            )}
            {msg && <FormAlert tone={msg.tone}>{msg.text}</FormAlert>}
            {drafts.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 border-t border-secondary pt-3">
                    <select
                        aria-label={`Report to add ${i.title} to`}
                        className="h-9 rounded-lg bg-primary px-3 text-sm text-secondary shadow-xs ring-1 ring-primary ring-inset"
                        value={to}
                        onChange={(e) => setTo(e.target.value)}
                    >
                        {drafts.map((d) => (
                            <option key={d.id} value={d.id}>
                                {d.title} ({d.audience === "client" ? "client" : "internal"})
                            </option>
                        ))}
                    </select>
                    <Button size="sm" color="secondary" isLoading={busy} onClick={add}>
                        Add to report
                    </Button>
                </div>
            )}
        </section>
    );
};

/** Leadership's view (M15.05): the same insights across every project, the ones worth a look first. */
export const InsightsAcross = ({
    rows,
    preview = false,
}: {
    rows: { project: { id: string; name: string }; result: ProjectInsights }[];
    preview?: boolean;
}) => {
    const [open, setOpen] = useState<string | null>(null);
    const ready = rows.filter((r) => r.result.ready);
    const waiting = rows.filter((r) => !r.result.ready);
    const warnings = (r: (typeof rows)[number]) => (r.result.ready ? r.result.insights.filter((i) => i.level === "warning") : []);
    if (!rows.length)
        return (
            <PreviewEmptyState
                icon={Lightbulb02}
                title="No projects yet"
                description="Insights appear once projects have a few weeks of history."
                preview={<GhostTable rows={4} />}
            />
        );
    return (
        <div className="flex flex-col gap-3">
            {[...ready]
                .sort((a, b) => warnings(b).length - warnings(a).length)
                .map((r) => (
                    <section key={r.project.id} className="rounded-xl border border-secondary bg-primary" aria-label={r.project.name}>
                        <button
                            type="button"
                            aria-expanded={open === r.project.id}
                            onClick={() => setOpen(open === r.project.id ? null : r.project.id)}
                            className="flex w-full flex-col gap-1 px-5 py-4 text-left transition hover:bg-primary_hover"
                        >
                            <span className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold text-primary">{r.project.name}</span>
                                {warnings(r).length > 0 && <Pill tone="warning">{warnings(r).length} worth a look</Pill>}
                            </span>
                            {warnings(r)
                                .slice(0, 2)
                                .map((i) => (
                                    <span key={i.key} className="text-sm text-tertiary">
                                        {i.title}: {i.headline}
                                    </span>
                                ))}
                        </button>
                        {open === r.project.id && (
                            <div className="border-t border-secondary p-5">
                                <InsightsPanel result={r.result} preview={preview} />
                            </div>
                        )}
                    </section>
                ))}
            {waiting.length > 0 && (
                <p className="text-sm text-tertiary">
                    Not enough history yet: {waiting.map((w) => w.project.name).join(", ")}. Insights need {MIN_WEEKS} weeks since the baseline and{" "}
                    {MIN_COMPLETED_TASKS} completed tasks.
                </p>
            )}
        </div>
    );
};
