"use client";

import { useState, useTransition } from "react";
import { Plus, Trash01 } from "@untitledui/icons";
import { saveCheckInSettingsAction } from "@/app/(app)/check-in-actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import type { CheckInSettingsView } from "@/server/services/check-in-service";
import { cx } from "@/utils/cx";

const field = "h-10 w-full rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";

/**
 * Check-in settings for a project (M08.02). Timing is the workspace's (Ankit, 8 Dec 2026); the PM chooses
 * on or off, who is left out, and the questions.
 */
export const CheckInSettingsForm = ({ projectId, view, preview = false }: { projectId: string; view: CheckInSettingsView; preview?: boolean }) => {
    const [enabled, setEnabled] = useState(view.enabled);
    const [excluded, setExcluded] = useState<string[]>(view.excluded);
    const [own, setOwn] = useState(view.ownQuestions);
    const [questions, setQuestions] = useState(view.questions.map((q) => ({ ...q })));
    const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const [pending, start] = useTransition();
    const members = view.team.filter((m) => m.role === "member");
    const pms = view.team.filter((m) => m.role === "pm");

    const save = () =>
        start(async () => {
            setMsg(null);
            if (own && questions.some((q) => !q.text.trim())) return setMsg({ tone: "error", text: "Write each question, or remove it." });
            if (preview) return setMsg({ tone: "error", text: "This is a preview. Nothing is saved." });
            const r = await saveCheckInSettingsAction(projectId, {
                enabled,
                excluded,
                questions: own ? questions.map((q) => ({ ...q, text: q.text.trim() })) : null,
            }).catch(() => ({ ok: false as const, message: "We couldn't reach Hourswise. Try again." }));
            setMsg(r.ok ? { tone: "success", text: r.message ?? "Saved." } : { tone: "error", text: r.message });
        });

    return (
        <section id="check-ins" className="hw-rise scroll-mt-24 rounded-xl border border-secondary p-5">
            <h2 className="font-display text-md font-semibold text-primary">Daily check-ins</h2>
            <p className="mb-4 text-sm text-tertiary">{view.timing} Timing is set for the whole workspace in Settings.</p>
            {msg && (
                <div className="mb-3">
                    <FormAlert tone={msg.tone}>{msg.text}</FormAlert>
                </div>
            )}
            <label className="flex items-center justify-between gap-4 text-sm">
                <span>
                    <span className="block font-medium text-secondary">Check-ins on this project</span>
                    <span className="text-tertiary">Each person gets one check-in a day covering all their projects.</span>
                </span>
                <input
                    type="checkbox"
                    role="switch"
                    checked={enabled}
                    disabled={!view.canEdit}
                    onChange={(e) => setEnabled(e.target.checked)}
                    className="size-5 accent-[var(--color-brand-600)]"
                    aria-label="Check-ins on this project"
                />
            </label>

            {enabled && (
                <div className="mt-5 flex flex-col gap-5">
                    <fieldset className="flex flex-col gap-2 text-sm">
                        <legend className="mb-1 font-medium text-secondary">Who gets them</legend>
                        {members.length === 0 ? (
                            <p className="text-tertiary">No Team Members on this project yet.</p>
                        ) : (
                            members.map((m) => (
                                <label key={m.userId} className="flex items-center gap-2 text-secondary">
                                    <input
                                        type="checkbox"
                                        disabled={!view.canEdit}
                                        checked={!excluded.includes(m.userId)}
                                        onChange={(e) => setExcluded((x) => (e.target.checked ? x.filter((u) => u !== m.userId) : [...x, m.userId]))}
                                        className="size-4 accent-[var(--color-brand-600)]"
                                    />
                                    {m.name}
                                </label>
                            ))
                        )}
                        {pms.length > 0 && (
                            <p className="text-xs text-quaternary">PMs get check-ins only where they own tasks: {pms.map((p) => p.name).join(", ")}.</p>
                        )}
                    </fieldset>

                    <fieldset className="flex flex-col gap-2 text-sm">
                        <legend className="mb-1 font-medium text-secondary">Questions</legend>
                        <div className="flex gap-2">
                            {[false, true].map((o) => (
                                <button
                                    key={String(o)}
                                    type="button"
                                    disabled={!view.canEdit}
                                    aria-pressed={own === o}
                                    onClick={() => {
                                        setOwn(o);
                                        if (!o) setQuestions(view.workspaceQuestions.map((q) => ({ ...q })));
                                    }}
                                    className={cx(
                                        "rounded-full px-3 py-1 text-sm ring-1 transition",
                                        own === o
                                            ? "bg-brand-primary font-semibold text-brand-secondary ring-brand-200"
                                            : "text-secondary ring-secondary hover:bg-primary_hover",
                                    )}
                                >
                                    {o ? "Own questions for this project" : "Workspace questions"}
                                </button>
                            ))}
                        </div>
                        <ol className="flex flex-col gap-2">
                            {questions.map((q, i) => (
                                <li key={q.id} className="flex items-center gap-2">
                                    <span className="w-5 text-tertiary">{i + 1}.</span>
                                    <input
                                        className={field}
                                        value={q.text}
                                        maxLength={200}
                                        disabled={!own || !view.canEdit}
                                        aria-label={`Question ${i + 1}`}
                                        onChange={(e) => setQuestions((list) => list.map((x) => (x.id === q.id ? { ...x, text: e.target.value } : x)))}
                                    />
                                    {own && !q.blocker ? (
                                        <button
                                            type="button"
                                            aria-label={`Remove question ${i + 1}`}
                                            onClick={() => setQuestions((list) => list.filter((x) => x.id !== q.id))}
                                            className="rounded-md p-1.5 text-quaternary transition hover:bg-primary_hover hover:text-secondary"
                                        >
                                            <Trash01 className="size-4" />
                                        </button>
                                    ) : (
                                        <span className="w-7" title={q.blocker ? "The blocker question can't be removed" : undefined} />
                                    )}
                                </li>
                            ))}
                        </ol>
                        {own && questions.length < 5 && (
                            <button
                                type="button"
                                onClick={() =>
                                    setQuestions((list) => [...list.slice(0, -1), { id: `q${Date.now()}`, text: "", blocker: false }, ...list.slice(-1)])
                                }
                                className="inline-flex w-fit items-center gap-1 text-sm font-semibold text-brand-secondary"
                            >
                                <Plus className="size-4" /> Add a question
                            </button>
                        )}
                        <p className="text-xs text-quaternary">At most 5. The blocker question stays: it turns answers into blockers.</p>
                    </fieldset>
                </div>
            )}
            {view.canEdit && (
                <div className="mt-4 flex justify-end">
                    <Button size="sm" color="secondary" isLoading={pending} onClick={save}>
                        Save check-in settings
                    </Button>
                </div>
            )}
        </section>
    );
};
