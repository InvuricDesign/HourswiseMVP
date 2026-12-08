"use client";

import { useState, useTransition } from "react";
import { CheckCircle, Download01, Flag01 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { respondHandoverPortalAction } from "@/app/(portal)/portal/actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { area, longDate } from "@/components/hourswise/portal/portal-kit";
import type { PortalClosure } from "@/server/ports";

/** The closure as the client sees it (Spec D M17): the final record, client facing exceptions and a handover to accept. */
export const PortalClosureCard = ({ projectId, closure, readOnly = false }: { projectId: string; closure: PortalClosure; readOnly?: boolean }) => {
    const router = useRouter();
    const [busy, start] = useTransition();
    const [question, setQuestion] = useState("");
    const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const answer = (response: "accepted" | "question") =>
        start(async () => {
            if (readOnly) return setNotice({ tone: "success", text: "Preview only: nothing is sent." });
            const r = await respondHandoverPortalAction(projectId, response, response === "question" ? question : null).catch(() => ({
                ok: false as const,
                message: "We couldn't reach Hourswise. Try again.",
            }));
            setNotice({ tone: r.ok ? "success" : "error", text: r.message });
            if (r.ok) router.refresh();
        });
    const h = closure.handover;
    if (!closure.closedAt && !closure.summary && !h) return null;
    return (
        <section className="flex flex-col gap-4 rounded-xl border border-secondary p-5" aria-label="Project closure">
            <div className="flex flex-wrap items-center gap-2">
                <Flag01 className="size-5 text-fg-brand-primary" />
                <h2 className="flex-1 font-display text-md font-semibold text-primary">
                    {closure.closedAt ? `Closed ${longDate(closure.closedAt)}` : "Wrapping up"}
                </h2>
                {closure.acceptance === "accepted" && (
                    <span className="flex items-center gap-1 text-sm font-semibold text-success-primary">
                        <CheckCircle className="size-4" /> Accepted
                    </span>
                )}
            </div>
            {notice && <FormAlert tone={notice.tone}>{notice.text}</FormAlert>}
            {closure.summary && <p className="text-sm whitespace-pre-line text-secondary">{closure.summary}</p>}
            {closure.exceptions.length > 0 && (
                <div className="flex flex-col gap-2">
                    <h3 className="text-sm font-semibold text-secondary">Agreed exceptions</h3>
                    <ul className="flex flex-col gap-2">
                        {closure.exceptions.map((e, i) => (
                            <li key={i} className="text-sm text-secondary">
                                <span className="font-semibold text-primary">{e.title}</span>: {e.reason}
                                <span className="block text-xs text-tertiary">Impact: {e.impact}</span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
            {h && (
                <div className="flex flex-col gap-3 rounded-lg bg-secondary p-4">
                    <h3 className="text-sm font-semibold text-primary">Handover to you</h3>
                    {h.notes && <p className="text-sm whitespace-pre-line text-secondary">{h.notes}</p>}
                    <Button
                        className="w-fit"
                        size="sm"
                        color="secondary"
                        iconLeading={Download01}
                        href={readOnly ? "#" : `/portal/projects/${projectId}/handover`}
                    >
                        Download the handover pack
                    </Button>
                    {h.status === "accepted" ? (
                        <p className="text-sm font-semibold text-success-primary">You accepted the handover.</p>
                    ) : (
                        <>
                            {h.status === "question" && h.question && <p className="text-sm text-tertiary">You asked: {h.question}</p>}
                            <textarea
                                className={area}
                                rows={2}
                                placeholder="A question for the PM"
                                value={question}
                                onChange={(e) => setQuestion(e.target.value)}
                                aria-label="Question"
                            />
                            <span className="flex flex-wrap gap-2">
                                <Button size="sm" isDisabled={busy} onClick={() => answer("accepted")}>
                                    Accept the handover
                                </Button>
                                <Button size="sm" color="secondary" isDisabled={busy || !question.trim()} onClick={() => answer("question")}>
                                    Ask for clarification
                                </Button>
                            </span>
                        </>
                    )}
                </div>
            )}
        </section>
    );
};
