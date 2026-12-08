"use client";

import { useState, useTransition } from "react";
import { FileHeart02, Plus } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { copyTemplateAction, createReportAction } from "@/app/(app)/report-actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { Pill, Sheet } from "@/components/hourswise/people/people-kit";
import { GhostReportCard, PreviewEmptyState } from "@/components/hourswise/previews";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { InsightsPanel } from "@/components/hourswise/reports/insights-panel";
import { longDay } from "@/components/hourswise/reports/report-body";
import { type ReportTemplate, type TemplateSection, sectionTitle } from "@/server/domain/reports";
import type { ReportRecord } from "@/server/ports";
import type { ProjectInsights } from "@/server/services/pattern-service";

const field = "h-10 w-full rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again." };

export type ReportsData = {
    reports: ReportRecord[];
    templates: ReportTemplate[];
    canManage: boolean;
    periods: Record<string, { start: string; end: string }>;
};

export const reportState = (r: Pick<ReportRecord, "status" | "verifiedAt" | "audience">) =>
    r.status === "shared" ? (r.verifiedAt ? "Shared" : "Shared, not verified") : r.verifiedAt ? "Verified draft" : "Draft";

/** Reports for one project (M15.01): drafts and shared, newest first, and New report. */
export const ReportsScreen = ({
    projectId,
    projectName,
    archived,
    data,
    preview = false,
    tab = "reports",
    insights = null,
}: {
    projectId: string;
    projectName: string;
    archived: boolean;
    data: ReportsData;
    preview?: boolean;
    tab?: "reports" | "insights";
    /** M15.05, for PMs, Admins and Leadership; null hides the Insights tab. */
    insights?: ProjectInsights | null;
}) => {
    const [creating, setCreating] = useState(false);
    const can = data.canManage && !archived;
    const href = (id: string) => (preview ? "/dev/shell?section=report" : `/projects/${projectId}/reports/${id}`);
    return (
        <>
            <ProjectHeader
                projectId={projectId}
                projectName={projectName}
                active="reports"
                assistant={!preview}
                archived={archived}
                actions={
                    can ? (
                        <Button size="sm" iconLeading={Plus} onClick={() => setCreating(true)}>
                            New report
                        </Button>
                    ) : undefined
                }
            />
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-8 pb-16 lg:px-8">
                <div className="flex hw-rise flex-wrap items-end justify-between gap-3">
                    <div>
                        <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">Reports</h1>
                        <p className="text-md text-tertiary">Built from live project data, checked by you, then shared.</p>
                    </div>
                    {insights && (
                        <nav className="flex gap-1 rounded-lg bg-secondary p-1 ring-1 ring-secondary ring-inset" aria-label="Reports tabs">
                            {(["reports", "insights"] as const).map((t) => (
                                <a
                                    key={t}
                                    href={
                                        preview
                                            ? `/dev/shell?section=${t === "reports" ? "project-reports" : "project-insights"}`
                                            : `/projects/${projectId}/reports?tab=${t}`
                                    }
                                    aria-current={t === tab ? "page" : undefined}
                                    className={
                                        t === tab
                                            ? "rounded-md bg-primary px-3 py-1.5 text-sm font-semibold text-secondary shadow-xs ring-1 ring-secondary"
                                            : "rounded-md px-3 py-1.5 text-sm font-semibold text-quaternary transition hover:text-secondary"
                                    }
                                >
                                    {t === "reports" ? "Reports" : "Insights"}
                                </a>
                            ))}
                        </nav>
                    )}
                </div>
                {tab === "insights" && insights ? (
                    <InsightsPanel
                        result={insights}
                        preview={preview}
                        drafts={can ? data.reports.filter((r) => r.status === "draft").map((r) => ({ id: r.id, title: r.title, audience: r.audience })) : []}
                    />
                ) : data.reports.length === 0 ? (
                    <PreviewEmptyState
                        icon={FileHeart02}
                        title="No reports yet"
                        description="Pick a template and a period. Hourswise fills every section from the project, you check it, then share it in one step."
                        actions={
                            can ? (
                                <Button iconLeading={Plus} onClick={() => setCreating(true)}>
                                    Create the first report
                                </Button>
                            ) : undefined
                        }
                        preview={
                            <div className="grid gap-4 sm:grid-cols-2">
                                <GhostReportCard />
                                <GhostReportCard />
                            </div>
                        }
                    />
                ) : (
                    <ul
                        className="flex hw-rise flex-col divide-y divide-secondary rounded-xl border border-secondary bg-primary"
                        aria-label="Reports"
                        style={{ animationDelay: "60ms" }}
                    >
                        {data.reports.map((r) => (
                            <li key={r.id}>
                                <a href={href(r.id)} className="flex flex-wrap items-center gap-3 px-5 py-4 transition hover:bg-primary_hover">
                                    <span className="min-w-0 flex-1">
                                        <span className="block text-sm font-semibold text-primary">
                                            {r.title}
                                            {r.version > 1 ? ` (version ${r.version})` : ""}
                                        </span>
                                        <span className="block text-xs text-tertiary">
                                            {longDay(r.periodStart)} to {longDay(r.periodEnd)}
                                            {r.sharedAt
                                                ? ` · shared ${longDay(r.sharedAt)} with ${r.recipients.length} ${r.recipients.length === 1 ? "person" : "people"}`
                                                : ""}
                                        </span>
                                    </span>
                                    <Pill tone="muted">{r.audience === "client" ? "Client" : "Internal"}</Pill>
                                    <Pill tone={r.status === "shared" ? "success" : r.verifiedAt ? "brand" : "neutral"}>{reportState(r)}</Pill>
                                </a>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
            {creating && <NewReportSheet projectId={projectId} data={data} preview={preview} onClose={() => setCreating(false)} />}
        </>
    );
};

const NewReportSheet = ({ projectId, data, preview, onClose }: { projectId: string; data: ReportsData; preview: boolean; onClose: () => void }) => {
    const router = useRouter();
    const [busy, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const [templateId, setTemplateId] = useState(data.templates[0]?.id ?? "");
    const [period, setPeriod] = useState(data.periods[data.templates[0]?.id ?? ""] ?? { start: "", end: "" });
    const t = data.templates.find((x) => x.id === templateId);
    const [copy, setCopy] = useState<{ name: string; sections: TemplateSection[] } | null>(null);
    const saveCopy = () =>
        start(async () => {
            if (!copy || !t) return;
            if (preview) return setCopy(null);
            const r = await copyTemplateAction(projectId, t.id, { name: copy.name, sections: copy.sections, intro: t.intro }).catch(() => unreachable);
            if (!r.ok) return setError(r.message);
            setCopy(null);
            if (r.id) setTemplateId(r.id);
            router.refresh();
        });
    const create = () =>
        start(async () => {
            if (preview) return onClose();
            const r = await createReportAction(projectId, { templateId, ...period }).catch(() => unreachable);
            if (!r.ok) return setError(r.message);
            router.push(`/projects/${projectId}/reports/${r.id}`);
        });
    return (
        <Sheet
            open
            onClose={onClose}
            title="New report"
            description="Hourswise fills each section from the project's data. Nothing is shared until you say so."
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button isLoading={busy} onClick={create} isDisabled={!templateId}>
                        Generate report
                    </Button>
                </>
            }
        >
            {error && <FormAlert tone="error">{error}</FormAlert>}
            <fieldset className="flex flex-col gap-2" aria-label="Template">
                {data.templates.map((x) => (
                    <label
                        key={x.id}
                        className="flex cursor-pointer items-start gap-3 rounded-lg p-3 ring-1 ring-secondary transition ring-inset hover:bg-primary_hover has-checked:ring-2 has-checked:ring-brand"
                    >
                        <input
                            type="radio"
                            name="template"
                            className="mt-1"
                            checked={templateId === x.id}
                            onChange={() => (setTemplateId(x.id), setPeriod(data.periods[x.id] ?? period))}
                        />
                        <span>
                            <span className="block text-sm font-semibold text-primary">
                                {x.name}
                                {x.projectId ? " (this project)" : ""}
                            </span>
                            <span className="block text-xs text-tertiary">
                                {x.audience === "client"
                                    ? "For the client: client visible data only, checked before sharing"
                                    : "Internal: everything you can see"}
                            </span>
                        </span>
                    </label>
                ))}
            </fieldset>
            <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1.5 text-sm font-medium text-secondary">
                    From
                    <input type="date" className={field} value={period.start} onChange={(e) => setPeriod({ ...period, start: e.target.value })} />
                </label>
                <label className="flex flex-col gap-1.5 text-sm font-medium text-secondary">
                    To
                    <input type="date" className={field} value={period.end} onChange={(e) => setPeriod({ ...period, end: e.target.value })} />
                </label>
            </div>
            {t && <p className="text-xs text-quaternary">The period starts after the last shared {t.name}, if there is one.</p>}
            {t && !copy && (
                <button
                    type="button"
                    className="w-fit text-sm font-semibold text-brand-secondary hover:underline"
                    onClick={() => setCopy({ name: `${t.name} (${t.projectId ? "edited" : "this project"})`, sections: t.sections })}
                >
                    Save a copy of this template for this project
                </button>
            )}
            {t && copy && (
                <div className="flex flex-col gap-2 rounded-lg bg-secondary p-4">
                    <label className="flex flex-col gap-1.5 text-sm font-medium text-secondary">
                        Name of the copy
                        <input className={field} value={copy.name} onChange={(e) => setCopy({ ...copy, name: e.target.value })} />
                    </label>
                    {copy.sections.map((sec) => (
                        <label key={sec.key} className="flex items-center gap-2 text-sm text-secondary">
                            <input
                                type="checkbox"
                                checked={sec.on}
                                onChange={(e) =>
                                    setCopy({ ...copy, sections: copy.sections.map((x) => (x.key === sec.key ? { ...x, on: e.target.checked } : x)) })
                                }
                            />
                            {sectionTitle(sec.key, t.audience)}
                        </label>
                    ))}
                    <span className="flex gap-2">
                        <Button size="sm" isLoading={busy} onClick={saveCopy}>
                            Save copy
                        </Button>
                        <Button size="sm" color="secondary" onClick={() => setCopy(null)}>
                            Cancel
                        </Button>
                    </span>
                </div>
            )}
        </Sheet>
    );
};
