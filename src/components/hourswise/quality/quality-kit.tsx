"use client";

import type { ReactNode } from "react";
import { Pill } from "@/components/hourswise/people/people-kit";
import { DEFECT_STATUS_LABELS, type DefectStatus, type EvidenceState, SEVERITY_LABELS, type Severity } from "@/server/domain/quality";
import { cx } from "@/utils/cx";

export const field =
    "h-10 w-full rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
export const area =
    "w-full rounded-lg bg-primary px-3 py-2 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
export const select =
    "h-9 rounded-lg bg-primary px-3 text-sm text-secondary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
export const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again." };
export const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

export const SeverityPill = ({ severity }: { severity: Severity }) => (
    <Pill tone={severity === "critical" || severity === "high" ? "warning" : "neutral"}>{SEVERITY_LABELS[severity]}</Pill>
);

export const DefectStatusPill = ({ status }: { status: DefectStatus }) => (
    <Pill
        tone={
            status === "new"
                ? "brand"
                : status === "verified" || status === "closed"
                  ? "success"
                  : status === "wont_fix" || status === "declined"
                    ? "muted"
                    : "neutral"
        }
    >
        {DEFECT_STATUS_LABELS[status]}
    </Pill>
);

const EVIDENCE_WORDS: Record<EvidenceState, string> = {
    not_needed: "No evidence needed",
    waiting: "Waiting for evidence",
    submitted: "Evidence to verify",
    verified: "Evidence verified",
};
export const EvidencePill = ({ state }: { state: EvidenceState }) => (
    <Pill tone={state === "verified" ? "success" : state === "waiting" ? "warning" : state === "submitted" ? "brand" : "muted"}>{EVIDENCE_WORDS[state]}</Pill>
);

export const Label = ({ children, hint }: { children: ReactNode; hint?: string }) => (
    <span className="flex flex-col gap-0.5">
        <span className="text-sm font-medium text-secondary">{children}</span>
        {hint && <span className="text-xs text-quaternary">{hint}</span>}
    </span>
);

/** Tabs inside a section, as links so each tab has its own address. */
export const SectionTabs = ({ tabs, active }: { tabs: { id: string; label: string; href: string; count?: number }[]; active: string }) => (
    <nav className="flex gap-1 rounded-lg bg-secondary p-1 ring-1 ring-secondary ring-inset" aria-label="Quality tabs">
        {tabs.map((t) => (
            <a
                key={t.id}
                href={t.href}
                aria-current={t.id === active ? "page" : undefined}
                className={cx(
                    "rounded-md px-3 py-1.5 text-sm font-semibold transition",
                    t.id === active ? "bg-primary text-secondary shadow-xs ring-1 ring-secondary" : "text-quaternary hover:text-secondary",
                )}
            >
                {t.label}
                {t.count ? <span className="ml-1.5 text-xs text-quaternary">{t.count}</span> : null}
            </a>
        ))}
    </nav>
);

export const Card = ({ children, className }: { children: ReactNode; className?: string }) => (
    <section className={cx("hw-rise rounded-xl border border-secondary bg-primary p-5", className)}>{children}</section>
);
