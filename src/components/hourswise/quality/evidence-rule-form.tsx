"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setEvidenceRuleAction } from "@/app/(app)/quality-actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { unreachable } from "@/components/hourswise/quality/quality-kit";
import { EVIDENCE_RULE_LABELS, type EvidenceRule } from "@/server/domain/quality";

const HINTS: Record<EvidenceRule, string> = {
    off: "Anyone who may update an item can mark it Done.",
    deliverables: "Deliverables wait for a file, link, test run or demo before Done. Tasks don't.",
    all: "Every task and deliverable waits for evidence before Done.",
};

/** Project setting (M16.02): evidence needed for Done. Default Deliverables only. */
export const EvidenceRuleForm = ({ projectId, initial, preview = false }: { projectId: string; initial: EvidenceRule; preview?: boolean }) => {
    const router = useRouter();
    const [rule, setRule] = useState(initial);
    const [busy, start] = useTransition();
    const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    return (
        <section className="flex hw-rise flex-col gap-3 rounded-xl border border-secondary p-5">
            <div>
                <h2 className="font-display text-md font-semibold text-primary">Evidence for Done</h2>
                <p className="text-sm text-tertiary">Proof that work is finished before it counts as Done. The PM verifies it or sends it back.</p>
            </div>
            {msg && <FormAlert tone={msg.tone}>{msg.text}</FormAlert>}
            <fieldset className="flex flex-col gap-2" aria-label="Evidence needed for Done">
                {(Object.keys(EVIDENCE_RULE_LABELS) as EvidenceRule[]).map((r) => (
                    <label key={r} className="flex items-start gap-2 text-sm">
                        <input type="radio" name="evidence-rule" className="mt-1" checked={rule === r} onChange={() => setRule(r)} />
                        <span>
                            <span className="font-semibold text-secondary">{EVIDENCE_RULE_LABELS[r]}</span>
                            <span className="block text-tertiary">{HINTS[r]}</span>
                        </span>
                    </label>
                ))}
            </fieldset>
            <Button
                className="w-fit"
                size="sm"
                isLoading={busy}
                isDisabled={rule === initial}
                onClick={() =>
                    start(async () => {
                        if (preview) return setMsg({ tone: "success", text: "Preview only: nothing was saved." });
                        const r = await setEvidenceRuleAction(projectId, rule).catch(() => unreachable);
                        setMsg(r.ok ? { tone: "success", text: r.message ?? "Saved." } : { tone: "error", text: r.message });
                        if (r.ok) router.refresh();
                    })
                }
            >
                Save
            </Button>
        </section>
    );
};
