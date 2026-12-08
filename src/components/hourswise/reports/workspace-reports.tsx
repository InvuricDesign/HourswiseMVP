"use client";

import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, FileHeart02 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { saveTemplateAction } from "@/app/(app)/report-actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { Pill } from "@/components/hourswise/people/people-kit";
import { GhostReportCard, PreviewEmptyState } from "@/components/hourswise/previews";
import { longDay } from "@/components/hourswise/reports/report-body";
import { reportState } from "@/components/hourswise/reports/reports-screen";
import { type Audience, type ReportTemplate, type TemplateSection, sectionTitle } from "@/server/domain/reports";
import type { ReportRecord } from "@/server/ports";
import { cx } from "@/utils/cx";

const field = "h-10 w-full rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again." };

/** Workspace Reports (M15.02.S1): reports across projects, and the workspace templates (Admins edit them). */
export const WorkspaceReports = ({
    reports,
    templates,
    isAdmin,
    tab,
    preview = false,
    insights,
}: {
    reports: (ReportRecord & { projectName: string })[];
    templates: ReportTemplate[];
    isAdmin: boolean;
    tab: "reports" | "templates" | "insights";
    preview?: boolean;
    /** Spec D M15.05: leadership insights across projects. */
    insights?: React.ReactNode;
}) => {
    const href = (t: string) => (preview ? `/dev/shell?section=reports${t === "reports" ? "" : `-${t}`}` : `/reports?tab=${t}`);
    const tabs = [{ id: "reports", label: "Reports" }, ...(insights ? [{ id: "insights", label: "Insights" }] : []), { id: "templates", label: "Templates" }];
    return (
        <div className="flex flex-col gap-6">
            <div className="flex hw-rise flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">Reports</h1>
                    <p className="text-md text-tertiary">Reports across your projects, and the templates every PM starts from.</p>
                </div>
                <nav className="flex gap-1 rounded-lg bg-secondary p-1 ring-1 ring-secondary ring-inset" aria-label="Reports tabs">
                    {tabs.map((t) => (
                        <a
                            key={t.id}
                            href={href(t.id)}
                            aria-current={t.id === tab ? "page" : undefined}
                            className={cx(
                                "rounded-md px-3 py-1.5 text-sm font-semibold transition",
                                t.id === tab ? "bg-primary text-secondary shadow-xs ring-1 ring-secondary" : "text-quaternary hover:text-secondary",
                            )}
                        >
                            {t.label}
                        </a>
                    ))}
                </nav>
            </div>
            {tab === "reports" &&
                (reports.length === 0 ? (
                    <PreviewEmptyState
                        icon={FileHeart02}
                        title="No reports yet"
                        description="PMs create reports from a project's Reports tab. Every report across your projects lists here."
                        preview={
                            <div className="grid gap-4 sm:grid-cols-2">
                                <GhostReportCard />
                                <GhostReportCard />
                            </div>
                        }
                    />
                ) : (
                    <ul className="flex flex-col divide-y divide-secondary rounded-xl border border-secondary bg-primary" aria-label="Reports across projects">
                        {reports.map((r) => (
                            <li key={r.id}>
                                <a
                                    href={preview ? "#" : `/projects/${r.projectId}/reports/${r.id}`}
                                    className="flex flex-wrap items-center gap-3 px-5 py-4 transition hover:bg-primary_hover"
                                >
                                    <span className="min-w-0 flex-1">
                                        <span className="block text-sm font-semibold text-primary">
                                            {r.projectName}: {r.title}
                                        </span>
                                        <span className="block text-xs text-tertiary">
                                            {longDay(r.periodStart)} to {longDay(r.periodEnd)}
                                        </span>
                                    </span>
                                    <Pill tone={r.status === "shared" ? "success" : "neutral"}>{reportState(r)}</Pill>
                                </a>
                            </li>
                        ))}
                    </ul>
                ))}
            {tab === "insights" && insights}
            {tab === "templates" && (
                <div className="flex flex-col gap-4">
                    {!isAdmin && <FormAlert tone="info">Admins change these templates. On a project, a PM can save a copy for that project.</FormAlert>}
                    {templates.map((t) => (
                        <TemplateCard key={t.id} t={t} canEdit={isAdmin} preview={preview} />
                    ))}
                </div>
            )}
        </div>
    );
};

const TemplateCard = ({ t, canEdit, preview }: { t: ReportTemplate; canEdit: boolean; preview: boolean }) => {
    const router = useRouter();
    const [busy, start] = useTransition();
    const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const [d, setD] = useState({ name: t.name, audience: t.audience as Audience, intro: t.intro ?? "", showLogo: t.showLogo, sections: t.sections });
    const move = (i: number, by: number) => {
        const s = [...d.sections];
        const [x] = s.splice(i, 1);
        s.splice(i + by, 0, x);
        setD({ ...d, sections: s });
    };
    const save = () =>
        start(async () => {
            if (preview) return setMsg({ tone: "success", text: "Preview only: nothing is saved." });
            const r = await saveTemplateAction({ id: t.id, ...d, intro: d.intro || null }).catch(() => unreachable);
            setMsg(r.ok ? { tone: "success", text: r.message ?? "Saved." } : { tone: "error", text: r.message });
            if (r.ok) router.refresh();
        });
    return (
        <section className="flex hw-rise flex-col gap-4 rounded-xl border border-secondary bg-primary p-5" aria-label={t.name}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-md font-semibold text-primary">{t.name}</h2>
                <Pill tone="muted">{t.audience === "client" ? "For the client" : "Internal"}</Pill>
            </div>
            {msg && <FormAlert tone={msg.tone}>{msg.text}</FormAlert>}
            <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-sm font-medium text-secondary">
                    Name
                    <input className={field} value={d.name} disabled={!canEdit} onChange={(e) => setD({ ...d, name: e.target.value })} />
                </label>
                <fieldset className="flex flex-col gap-1.5 text-sm font-medium text-secondary">
                    Audience
                    <span className="flex gap-4 pt-2 font-normal">
                        {(["client", "internal"] as const).map((a) => (
                            <label key={a} className="flex items-center gap-2">
                                <input
                                    type="radio"
                                    name={`aud-${t.id}`}
                                    checked={d.audience === a}
                                    disabled={!canEdit}
                                    onChange={() => setD({ ...d, audience: a })}
                                />
                                {a === "client" ? "Client" : "Internal"}
                            </label>
                        ))}
                    </span>
                </fieldset>
            </div>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-secondary">
                Intro text
                <textarea
                    className="w-full rounded-lg bg-primary px-3 py-2 text-sm ring-1 ring-primary ring-inset"
                    rows={2}
                    value={d.intro}
                    disabled={!canEdit}
                    onChange={(e) => setD({ ...d, intro: e.target.value })}
                />
            </label>
            <label className="flex items-center gap-2 text-sm text-secondary">
                <input type="checkbox" checked={d.showLogo} disabled={!canEdit} onChange={(e) => setD({ ...d, showLogo: e.target.checked })} />
                Show the workspace logo
            </label>
            <ol className="flex flex-col divide-y divide-secondary rounded-lg ring-1 ring-secondary" aria-label={`Sections of ${t.name}`}>
                {d.sections.map((s: TemplateSection, i) => (
                    <li key={s.key} className="flex items-center gap-3 px-3 py-2 text-sm">
                        <input
                            type="checkbox"
                            aria-label={`Show ${sectionTitle(s.key, d.audience)}`}
                            checked={s.on}
                            disabled={!canEdit}
                            onChange={(e) => setD({ ...d, sections: d.sections.map((x) => (x.key === s.key ? { ...x, on: e.target.checked } : x)) })}
                        />
                        <span className={cx("flex-1", s.on ? "text-secondary" : "text-quaternary")}>{sectionTitle(s.key, d.audience)}</span>
                        {canEdit && (
                            <span className="flex gap-1">
                                <button
                                    type="button"
                                    aria-label="Move up"
                                    disabled={i === 0}
                                    onClick={() => move(i, -1)}
                                    className="rounded p-1 text-quaternary hover:text-secondary disabled:opacity-30"
                                >
                                    <ArrowUp className="size-4" />
                                </button>
                                <button
                                    type="button"
                                    aria-label="Move down"
                                    disabled={i === d.sections.length - 1}
                                    onClick={() => move(i, 1)}
                                    className="rounded p-1 text-quaternary hover:text-secondary disabled:opacity-30"
                                >
                                    <ArrowDown className="size-4" />
                                </button>
                            </span>
                        )}
                    </li>
                ))}
            </ol>
            {canEdit && (
                <Button className="w-fit" size="sm" isLoading={busy} onClick={save}>
                    Save template
                </Button>
            )}
        </section>
    );
};
