"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { dismissRiskAction, keepRiskAction, scanRisksAction } from "@/app/(app)/change-actions";
import { Button } from "@/components/base/buttons/button";
import { AiButton } from "@/components/hourswise/changes/change-dialogs";
import { FormAlert } from "@/components/hourswise/forms";
import { Pill, Sheet } from "@/components/hourswise/people/people-kit";
import { AIUnavailableNotice } from "@/components/hourswise/states";
import type { ScanView } from "@/server/services/risk-scan-service";

const LEVEL = { low: "Low", medium: "Medium", high: "High" } as const;
const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again." };

/**
 * Scan for risks (M10.05), on request only. Suggestions cite the facts they rest on; Keep adds one to the
 * register as Open with its ratings to confirm, Dismiss hides it while those facts read the same.
 */
export const RiskScanDialog = ({
    open,
    onClose,
    projectId,
    aiAvailable,
    latest,
    preview = false,
    onAddByHand,
}: {
    open: boolean;
    onClose: () => void;
    projectId: string;
    aiAvailable: boolean;
    latest: ScanView | null;
    preview?: boolean;
    onAddByHand: () => void;
}) => {
    const router = useRouter();
    const [view, setView] = useState<ScanView | null>(latest);
    const [problem, setProblem] = useState<{ text: string; ai: boolean } | null>(null);
    const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const [dismissing, setDismissing] = useState<string | null>(null);
    const [reason, setReason] = useState("");
    const [pending, start] = useTransition();
    const scan = () =>
        start(async () => {
            setNotice(null);
            setProblem(null);
            if (preview) return;
            const r = await scanRisksAction(projectId).catch(() => unreachable);
            if (r.ok) setView(r.view);
            else setProblem({ text: r.message, ai: "code" in r && r.code !== "not_enough" && r.code !== "not_pm" });
        });
    useEffect(() => {
        if (open && !latest && aiAvailable && !preview) scan();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);
    const act = (key: string, fn: () => Promise<{ ok: boolean; message?: string }>) =>
        start(async () => {
            if (preview) return setNotice({ tone: "error", text: "This is a preview. Nothing is saved." });
            const r = await fn().catch(() => unreachable);
            setNotice({ tone: r.ok ? "success" : "error", text: r.message ?? "Done." });
            if (r.ok) {
                setView((v) => (v ? { ...v, suggestions: v.suggestions.filter((s) => s.key !== key) } : v));
                setDismissing(null);
                setReason("");
                router.refresh();
            }
        });
    return (
        <Sheet
            open={open}
            onClose={onClose}
            title="Scan for risks"
            description="Hourswise looks across the plan, progress, blockers, gaps, changes, client actions and the project summary, and suggests what could go wrong. You decide what goes in the register."
            width="max-w-2xl"
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        Close
                    </Button>
                    {aiAvailable && (
                        <AiButton busy={pending} onClick={scan}>
                            {view ? "Scan again" : "Scan"}
                        </AiButton>
                    )}
                </>
            }
        >
            {!aiAvailable && (
                <AIUnavailableNotice
                    message="AI is unavailable right now. The register works fully by hand."
                    manualAction={
                        <Button size="sm" color="secondary" onClick={onAddByHand}>
                            Add a risk
                        </Button>
                    }
                />
            )}
            {notice && <FormAlert tone={notice.tone}>{notice.text}</FormAlert>}
            {problem &&
                (problem.ai ? (
                    <AIUnavailableNotice
                        message={problem.text}
                        onRetry={scan}
                        manualAction={
                            <Button size="sm" color="secondary" onClick={onAddByHand}>
                                Add a risk
                            </Button>
                        }
                    />
                ) : (
                    <FormAlert tone="info">{problem.text}</FormAlert>
                ))}
            {pending && !view && (
                <div className="flex flex-col gap-3" aria-busy>
                    <p className="text-sm text-tertiary">Looking across the project</p>
                    {[0, 1, 2].map((n) => (
                        <div key={n} className="h-20 animate-pulse rounded-xl bg-secondary" />
                    ))}
                </div>
            )}
            {view && (
                <>
                    <p className="text-xs text-tertiary">
                        {view.reused ? "Nothing changed since the last scan, so it is shown again. " : ""}Scanned{" "}
                        {new Date(view.scannedAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}.
                    </p>
                    {view.suggestions.length === 0 && (
                        <p className="text-sm text-tertiary">No new risks to suggest. Everything the facts point to is in the register or was dismissed.</p>
                    )}
                    {view.suggestions.map((s) => (
                        <article key={s.key} className="flex flex-col gap-2 rounded-xl p-4 ring-1 ring-secondary ring-inset" data-suggestion={s.title}>
                            <div className="flex flex-wrap items-start justify-between gap-2">
                                <h3 className="font-display text-md font-semibold text-primary">{s.title}</h3>
                                <span className="flex gap-1.5">
                                    <Pill>Likelihood {LEVEL[s.likelihood]}</Pill>
                                    <Pill>Impact {LEVEL[s.impact]}</Pill>
                                </span>
                            </div>
                            <p className="text-sm text-secondary">{s.reason}</p>
                            <ul className="flex flex-col gap-1 border-l-2 border-secondary pl-3">
                                {s.evidence.map((f) => (
                                    <li key={f.id} className="text-xs text-tertiary">
                                        {f.link && !preview ? (
                                            <a href={f.link} className="hover:underline">
                                                {f.text}
                                            </a>
                                        ) : (
                                            f.text
                                        )}
                                    </li>
                                ))}
                            </ul>
                            {dismissing === s.key ? (
                                <div className="flex flex-wrap items-center gap-2">
                                    <input
                                        className="h-9 min-w-56 flex-1 rounded-lg bg-primary px-3 text-sm shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand"
                                        placeholder="Why (optional)"
                                        aria-label="Why dismiss"
                                        maxLength={1000}
                                        value={reason}
                                        onChange={(e) => setReason(e.target.value)}
                                    />
                                    <Button
                                        size="sm"
                                        color="secondary"
                                        isLoading={pending}
                                        onClick={() => act(s.key, () => dismissRiskAction(projectId, s.key, reason || null))}
                                    >
                                        Dismiss
                                    </Button>
                                    <Button size="sm" color="tertiary" onClick={() => setDismissing(null)}>
                                        Cancel
                                    </Button>
                                </div>
                            ) : (
                                <div className="flex gap-2">
                                    <Button size="sm" isLoading={pending} onClick={() => act(s.key, () => keepRiskAction(projectId, s.key))}>
                                        Keep
                                    </Button>
                                    <Button size="sm" color="secondary" onClick={() => setDismissing(s.key)}>
                                        Dismiss
                                    </Button>
                                </div>
                            )}
                        </article>
                    ))}
                </>
            )}
        </Sheet>
    );
};
