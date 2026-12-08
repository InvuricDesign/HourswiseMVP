"use client";

import type { ReactNode } from "react";
import { AssistantButton } from "@/components/hourswise/projects/assistant-panel";
import { TopBarTools } from "@/components/hourswise/top-bar-tools";
import { cx } from "@/utils/cx";

/**
 * Top bar and tabs shared by every page inside a project.
 * New project areas (check-ins, risks, reports) add a tab here.
 */
export const ProjectHeader = ({
    projectId,
    projectName,
    active,
    actions,
    assistant = true,
    archived = false,
}: {
    /** Archived projects are read only (M05.10); every project page says so. */
    archived?: boolean;
    projectId: string;
    projectName: string;
    active: "overview" | "plan" | "progress" | "documents" | "risks" | "changes" | "quality" | "reports" | "closure" | "team" | "communication" | "settings";
    actions?: ReactNode;
    /** Ask about this project (M05.07); off in the design gallery. */
    assistant?: boolean;
}) => {
    const tabs = [
        { id: "overview", label: "Overview", href: `/projects/${projectId}` },
        { id: "plan", label: "Plan", href: `/projects/${projectId}/plan` },
        { id: "progress", label: "Progress", href: `/projects/${projectId}/progress` },
        { id: "documents", label: "Documents", href: `/projects/${projectId}/documents` },
        { id: "risks", label: "Risks", href: `/projects/${projectId}/risks` },
        { id: "changes", label: "Changes", href: `/projects/${projectId}/changes` },
        { id: "quality", label: "Quality", href: `/projects/${projectId}/quality` },
        { id: "reports", label: "Reports", href: `/projects/${projectId}/reports` },
        { id: "closure", label: "Closure", href: `/projects/${projectId}/closure` },
        { id: "team", label: "Team", href: `/projects/${projectId}/team` },
        { id: "communication", label: "Communication", href: `/projects/${projectId}/communication` },
    ] as const;

    return (
        <div className="border-b border-secondary">
            <header className="flex h-14 items-center justify-between gap-4 px-4 lg:px-8">
                <nav className="flex min-w-0 items-center gap-2 text-sm" aria-label="Breadcrumb">
                    <a href="/projects" className="font-medium text-tertiary transition hover:text-secondary">
                        Projects
                    </a>
                    <span className="text-quaternary">/</span>
                    <span className="truncate font-medium text-secondary">{projectName}</span>
                </nav>
                <div className="flex shrink-0 items-center gap-2">
                    {actions}
                    {assistant && <AssistantButton projectId={projectId} projectName={projectName} />}
                    <TopBarTools />
                </div>
            </header>
            <nav className="-mb-px flex gap-6 overflow-x-auto px-4 lg:px-8" aria-label="Project sections">
                {tabs.map((t) => (
                    <a
                        key={t.id}
                        href={t.href}
                        aria-current={t.id === active ? "page" : undefined}
                        className={cx(
                            "shrink-0 border-b-2 pb-3 text-sm font-semibold whitespace-nowrap transition",
                            t.id === active
                                ? "border-brand-solid text-brand-secondary"
                                : "border-transparent text-quaternary hover:border-secondary hover:text-tertiary",
                        )}
                    >
                        {t.label}
                    </a>
                ))}
            </nav>
            {archived && (
                <p className="border-t border-secondary bg-secondary px-4 py-2 text-sm text-tertiary lg:px-8">
                    <span className="font-semibold text-secondary">Read only.</span> This project is archived or closed. An archived project can be restored in
                    Project settings; an Admin can reopen a closed one from Closure.
                </p>
            )}
        </div>
    );
};
