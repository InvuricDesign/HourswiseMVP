"use client";

import type { ReactNode } from "react";
import { LocalTime } from "@/components/hourswise/local-time";
import { Pill } from "@/components/hourswise/people/people-kit";
import { DAY_MEDIUM } from "@/lib/dates";
import { DEFECT_STATUS_LABELS, type DefectStatus, type EvidenceState, SEVERITY_LABELS, type Severity } from "@/server/domain/quality";
import { cx } from "@/utils/cx";

export const field =
    "h-10 w-full rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
export const area =
    "w-full rounded-lg bg-primary px-3 py-2 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
export const select =
    "h-9 rounded-lg bg-primary px-3 text-sm text-secondary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
export const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again." };
/** The day a moment happened, in the viewer's time zone. */
export const day = (iso: string) => <LocalTime iso={iso} options={DAY_MEDIUM} />;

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

export const Card = ({ children, className }: { children: ReactNode; className?: string }) => (
    <section className={cx("hw-rise rounded-xl border border-secondary bg-primary p-5", className)}>{children}</section>
);
