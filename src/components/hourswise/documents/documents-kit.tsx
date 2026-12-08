"use client";

import type { ReactNode } from "react";
import { cx } from "@/utils/cx";
import type { DocType, Gap, ProjectSummary, ReadState, Requirement } from "@/server/domain/documents";

/** Shared types and small pieces for the Documents screens (Spec B, M06). */

export type DocRow = {
    id: string;
    title: string;
    docType: DocType;
    visibility: "internal" | "client" | "restricted";
    fromClient: boolean;
    version: number;
    versionId: string;
    fileName: string;
    sizeBytes: number;
    uploadedByName: string | null;
    updatedAt: string;
    readState: ReadState;
    readReason: string | null;
    mine: boolean;
};

export type DocumentsData = {
    projectId: string;
    projectName: string;
    isPm: boolean;
    canUpload: boolean;
    canWork: boolean;
    /** Archived projects are read only (M05.10). */
    archived?: boolean;
    ai: { available: boolean; note?: string };
    documents: DocRow[];
    deleted: { id: string; title: string; deletedAt: string }[];
    uploaders: "pms_and_members" | "pms_only";
    uploadersOverridden: boolean;
    summary: ProjectSummary;
    readChoices: { id: string; title: string; docType: DocType; state: ReadState; preselected: boolean }[];
    gaps: Gap[];
    requirements: Requirement[];
    planItems: { id: string; title: string; type: string }[];
    /** Client users who can receive questions in the portal (Spec D M14.03). */
    clients?: { userId: string; name: string }[];
    /** Design gallery: nothing is saved. */
    preview?: boolean;
};

export const READ_LABELS: Record<ReadState, { label: string; tone: string }> = {
    read: { label: "Read by AI", tone: "bg-brand-primary text-brand-secondary ring-brand" },
    outdated: { label: "Outdated", tone: "bg-warning-primary text-warning-primary ring-warning_subtle" },
    not_read: { label: "Not read", tone: "bg-secondary text-tertiary ring-secondary" },
    unreadable: { label: "Can't be read", tone: "bg-secondary text-tertiary ring-secondary" },
    not_project: { label: "Not a project document", tone: "bg-secondary text-tertiary ring-secondary" },
};

export const Chip = ({ className, children }: { className?: string; children: ReactNode }) => (
    <span className={cx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset", className)}>{children}</span>
);

export const dayLabel = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

export const SectionCard = ({ title, action, children, className }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) => (
    <section className={cx("rounded-xl border border-secondary bg-primary p-5", className)}>
        {(title || action) && (
            <div className="mb-4 flex flex-wrap items-center gap-3">
                {title && <h2 className="min-w-0 flex-1 font-display text-md font-semibold text-primary">{title}</h2>}
                {action}
            </div>
        )}
        {children}
    </section>
);

/** Shown on buttons whose action arrives with a later module (decision of 9 Dec 2026: show, marked as coming). */
export const ComingNote = ({ children }: { children: ReactNode }) => <span className="text-xs text-quaternary">{children}</span>;

export const isRedirect = (e: unknown) => Boolean(e && typeof e === "object" && "digest" in e && String((e as { digest?: string }).digest).startsWith("NEXT_REDIRECT"));
