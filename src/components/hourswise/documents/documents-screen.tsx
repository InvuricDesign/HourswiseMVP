"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PageTitle } from "@/components/hourswise/page-title";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { cx } from "@/utils/cx";
import type { DocumentsData } from "./documents-kit";
import { FilesTab } from "./files-tab";
import { GapsTab } from "./gaps-tab";
import { RequirementsTab } from "./requirements-tab";
import { SummaryTab } from "./summary-tab";

export type DocumentsTab = "files" | "summary" | "requirements" | "gaps";

/** The project's Documents section (Spec B, M06): Files, Summary, Requirements and Gaps. */
export const DocumentsScreen = ({ data, initialTab, hideHeader }: { data: DocumentsData; initialTab: DocumentsTab; hideHeader?: boolean }) => {
    const router = useRouter();
    const [tab, setTab] = useState<DocumentsTab>(initialTab);
    const go = (t: DocumentsTab) => {
        setTab(t);
        if (!data.preview) window.history.replaceState(null, "", `/projects/${data.projectId}/documents${t === "files" ? "" : `?tab=${t}`}`);
    };
    const openGaps = data.gaps.filter((g) => g.status === "open" || g.status === "suggested").length;
    const tabs: { id: DocumentsTab; label: string; count?: number }[] = [
        { id: "files", label: "Files", count: data.documents.length },
        { id: "summary", label: "Summary" },
        { id: "requirements", label: "Requirements", count: data.requirements.length },
        { id: "gaps", label: "Gaps", count: openGaps },
    ];

    return (
        <>
            {!hideHeader && <ProjectHeader projectId={data.projectId} projectName={data.projectName} active="documents" archived={data.archived} />}
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-8 pb-16 lg:px-8">
                <div className="flex hw-rise flex-col gap-1">
                    <PageTitle>Documents</PageTitle>
                    <p className="text-md text-tertiary">One versioned home for the project's documents, and what Hourswise understood from them.</p>
                </div>
                <div
                    role="tablist"
                    aria-label="Documents sections"
                    className="flex hw-rise gap-1 rounded-xl bg-secondary p-1 ring-1 ring-secondary ring-inset sm:w-max"
                >
                    {tabs.map((t) => (
                        <button
                            key={t.id}
                            role="tab"
                            type="button"
                            aria-selected={tab === t.id}
                            onClick={() => go(t.id)}
                            className={cx(
                                "flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm font-semibold transition",
                                tab === t.id ? "bg-primary text-primary shadow-xs ring-1 ring-secondary" : "text-tertiary hover:text-secondary",
                            )}
                        >
                            {t.label}
                            {t.count !== undefined && t.count > 0 && <span className="text-xs font-medium text-quaternary">{t.count}</span>}
                        </button>
                    ))}
                </div>
                <div key={tab} role="tabpanel">
                    {tab === "files" && <FilesTab data={data} onRead={() => router.refresh()} />}
                    {tab === "summary" && <SummaryTab data={data} onGoFiles={() => go("files")} />}
                    {tab === "requirements" && <RequirementsTab data={data} />}
                    {tab === "gaps" && <GapsTab data={data} />}
                </div>
            </div>
        </>
    );
};
