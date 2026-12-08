"use client";

import { useMemo, useState, useTransition } from "react";
import { CheckCircle, Plus, Trash01 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { SEVERITIES, SEVERITY_LABELS, type Severity, WAITING_ON, WAITING_ON_LABELS, type WaitingOn } from "@/server/domain/risk";
import type { CheckInView } from "@/server/services/check-in-service";
import { cx } from "@/utils/cx";

type Status = "not_started" | "in_progress" | "done" | "blocked";
const QUICK: Status[] = ["not_started", "in_progress", "done", "blocked"];
const LABEL: Record<string, string> = { not_started: "Not started", in_progress: "In progress", done: "Done", blocked: "Blocked", cancelled: "Cancelled" };
const PERCENTS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90];
const field = "h-10 w-full rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
const area =
    "min-h-20 w-full rounded-lg bg-primary px-3 py-2 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
const fmtDay = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });

type Blocker = {
    key: string;
    projectId: string;
    itemId: string;
    title: string;
    waitingOn: WaitingOn;
    waitingOnUser: string;
    waitingOnText: string;
    severity: Severity;
};
type Submit = (answer: unknown) => Promise<{ ok: true; message?: string } | { ok: false; message: string }>;

/**
 * The check-in page (M08.03): one screen, already filled with the person's tasks per project, quick
 * status buttons, the questions, blockers and an optional question for the PM. Nothing typed is lost on failure.
 */
export const CheckInForm = ({ view, submit, preview = false }: { view: CheckInView; submit: Submit; preview?: boolean }) => {
    const router = useRouter();
    const allTasks = useMemo(() => view.projects.flatMap((p) => p.tasks.map((t) => ({ ...t, projectId: p.projectId }))), [view.projects]);
    const [tasks, setTasks] = useState<Record<string, { status: string; percent: number | null }>>(() =>
        Object.fromEntries(allTasks.map((t) => [t.id, { status: t.status, percent: t.percent }])),
    );
    const [answers, setAnswers] = useState<Record<string, Record<string, string>>>(() =>
        Object.fromEntries(view.projects.map((p) => [p.projectId, { ...p.answers }])),
    );
    const [blocked, setBlocked] = useState<Record<string, boolean>>({});
    const [blockers, setBlockers] = useState<Blocker[]>([]);
    const [askOpen, setAskOpen] = useState<Record<string, boolean>>(() => Object.fromEntries(view.projects.map((p) => [p.projectId, !!p.askPm])));
    const [ask, setAsk] = useState<Record<string, string>>(() => Object.fromEntries(view.projects.map((p) => [p.projectId, p.askPm ?? ""])));
    const [error, setError] = useState<string | null>(null);
    const [done, setDone] = useState<string | null>(null);
    const [pending, start] = useTransition();
    const submitted = view.status === "submitted";

    const addBlocker = (projectId: string, itemId = "") => {
        setBlocked((b) => ({ ...b, [projectId]: true }));
        setBlockers((list) => [
            ...list,
            {
                key: `${Date.now()}${list.length}`,
                projectId,
                itemId,
                title: "",
                waitingOn: "teammate",
                waitingOnUser: "",
                waitingOnText: "",
                severity: "medium",
            },
        ]);
    };
    const setTask = (id: string, projectId: string, status: Status, percent: number | null) => {
        setTasks((t) => ({ ...t, [id]: { status, percent } }));
        if (status === "blocked" && !blockers.some((b) => b.itemId === id)) addBlocker(projectId, id);
    };

    const send = (noChange: boolean) =>
        start(async () => {
            setError(null);
            const changed = allTasks
                .filter((t) => !t.reassignedTo && (tasks[t.id].status !== t.status || tasks[t.id].percent !== t.percent))
                .map((t) => ({
                    itemId: t.id,
                    status: tasks[t.id].status,
                    percent: tasks[t.id].status === "in_progress" || tasks[t.id].status === "blocked" ? tasks[t.id].percent : null,
                }));
            const answer = {
                noChange,
                tasks: noChange ? [] : changed,
                answers: noChange ? {} : answers,
                blockers: noChange
                    ? []
                    : blockers
                          .filter((b) => blocked[b.projectId])
                          .map((b) => ({
                              projectId: b.projectId,
                              itemId: b.itemId,
                              title: b.title.trim(),
                              waitingOn: b.waitingOn,
                              waitingOnUser: b.waitingOn === "teammate" && b.waitingOnUser ? b.waitingOnUser : null,
                              waitingOnText: b.waitingOnText.trim() || null,
                              severity: b.severity,
                          })),
                askPm: noChange ? {} : Object.fromEntries(view.projects.filter((p) => askOpen[p.projectId]).map((p) => [p.projectId, ask[p.projectId] ?? ""])),
            };
            for (const b of answer.blockers) {
                if (!b.itemId) return setError("Pick the task for each blocker.");
                if (!b.title) return setError("Say what is blocking each task.");
                if (b.waitingOn === "teammate" && !b.waitingOnUser) return setError("Pick the teammate each blocker waits on.");
            }
            if (preview) return setDone("This is a preview. Nothing is saved.");
            const r = await submit(answer).catch(() => ({ ok: false as const, message: "We couldn't send your check-in. Your answers are saved. Try again." }));
            if (!r.ok) return setError(r.message);
            setBlockers([]);
            setBlocked({});
            setDone(r.message ?? "Thanks. See you tomorrow.");
            router.refresh();
        });

    if (!view.open)
        return (
            <section className="rounded-xl border border-secondary p-6 text-center">
                <h2 className="font-display text-lg font-semibold text-primary">This check-in has closed</h2>
                <p className="mt-1 text-sm text-tertiary">{view.closedMessage}</p>
                <div className="mt-4 flex justify-center">
                    <Button href={view.viaLink ? "/log-in?next=/my-work" : "/my-work"}>{view.viaLink ? "Sign in" : "Go to My work"}</Button>
                </div>
            </section>
        );

    if (done)
        return (
            <section className="hw-rise rounded-xl border border-secondary p-8 text-center" aria-live="polite">
                <CheckCircle className="mx-auto size-10 text-fg-success-primary" />
                <h2 className="mt-3 font-display text-lg font-semibold text-primary">{done}</h2>
                <p className="mt-1 text-sm text-tertiary">You can change your answers until your next check-in arrives.</p>
                <div className="mt-4 flex justify-center">
                    <Button color="secondary" onClick={() => setDone(null)}>
                        Edit answers
                    </Button>
                </div>
            </section>
        );

    return (
        <div className="flex flex-col gap-5">
            {view.status === "missed" && <FormAlert tone="error">This check-in was marked missed. You can still answer it; it will show as late.</FormAlert>}
            {submitted && <FormAlert tone="success">You sent this check-in{view.late ? " (late)" : ""}. Change anything below and save again.</FormAlert>}
            {!submitted && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-secondary px-4 py-3">
                    <p className="text-sm text-secondary">Nothing changed since yesterday?</p>
                    <Button size="sm" color="secondary" isDisabled={pending} onClick={() => send(true)}>
                        No change today
                    </Button>
                </div>
            )}
            {error && <FormAlert>{error}</FormAlert>}

            {view.projects.map((p, n) => (
                <section
                    key={p.projectId}
                    className="hw-rise rounded-xl border border-secondary p-5"
                    style={{ animationDelay: `${n * 60}ms` }}
                    aria-label={p.name}
                >
                    <h2 className="font-display text-md font-semibold text-primary">{p.name}</h2>
                    {p.tasks.length === 0 ? (
                        <p className="mt-1 text-sm text-tertiary">No tasks in progress or due soon on this project.</p>
                    ) : (
                        <ul className="mt-3 flex flex-col divide-y divide-secondary">
                            {p.tasks.map((t) => {
                                const now = tasks[t.id];
                                return (
                                    <li
                                        key={t.id}
                                        className={cx(
                                            "flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between",
                                            t.reassignedTo && "opacity-60",
                                        )}
                                    >
                                        <div className="min-w-0">
                                            <p className="truncate text-sm font-medium text-primary">{t.title}</p>
                                            <p className="text-xs text-tertiary">
                                                {t.reassignedTo ? (
                                                    `Reassigned to ${t.reassignedTo}`
                                                ) : t.overdue ? (
                                                    <span className="font-medium text-error-primary">Overdue, due {fmtDay(t.endDate!)}</span>
                                                ) : t.endDate ? (
                                                    `Due ${fmtDay(t.endDate)}`
                                                ) : (
                                                    "No due date"
                                                )}
                                            </p>
                                        </div>
                                        {!t.reassignedTo && (
                                            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Status of ${t.title}`}>
                                                {QUICK.map((s) => (
                                                    <button
                                                        key={s}
                                                        type="button"
                                                        aria-pressed={now.status === s}
                                                        onClick={() =>
                                                            setTask(t.id, p.projectId, s, s === "in_progress" || s === "blocked" ? now.percent : null)
                                                        }
                                                        className={cx(
                                                            "rounded-full px-2.5 py-1 text-xs font-semibold ring-1 transition",
                                                            now.status === s
                                                                ? s === "done"
                                                                    ? "ring-success-200 bg-success-primary text-success-primary"
                                                                    : s === "blocked"
                                                                      ? "ring-error-200 bg-error-primary text-error-primary"
                                                                      : "bg-brand-primary text-brand-secondary ring-brand-200"
                                                                : "bg-primary text-tertiary ring-secondary hover:bg-primary_hover hover:text-secondary",
                                                        )}
                                                    >
                                                        {LABEL[s]}
                                                    </button>
                                                ))}
                                                {(now.status === "in_progress" || now.status === "blocked") && (
                                                    <select
                                                        aria-label={`Percent complete of ${t.title}`}
                                                        value={now.percent ?? ""}
                                                        onChange={(e) =>
                                                            setTasks((x) => ({
                                                                ...x,
                                                                [t.id]: { ...now, percent: e.target.value === "" ? null : Number(e.target.value) },
                                                            }))
                                                        }
                                                        className="h-7 rounded-lg bg-primary px-2 text-xs text-secondary ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand"
                                                    >
                                                        <option value="">Percent</option>
                                                        {PERCENTS.map((v) => (
                                                            <option key={v} value={v}>
                                                                {v}%
                                                            </option>
                                                        ))}
                                                    </select>
                                                )}
                                            </div>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    )}

                    <div className="mt-4 flex flex-col gap-4">
                        {p.questions.map((q) =>
                            q.blocker ? (
                                <fieldset key={q.id} className="flex flex-col gap-2">
                                    <legend className="mb-1.5 text-sm font-medium text-secondary">{q.text}</legend>
                                    <div className="flex gap-2">
                                        {[false, true].map((yes) => (
                                            <button
                                                key={String(yes)}
                                                type="button"
                                                aria-pressed={!!blocked[p.projectId] === yes}
                                                disabled={yes && p.tasks.filter((t) => !t.reassignedTo).length === 0}
                                                onClick={() =>
                                                    yes
                                                        ? blockers.some((b) => b.projectId === p.projectId)
                                                            ? setBlocked((b) => ({ ...b, [p.projectId]: true }))
                                                            : addBlocker(p.projectId)
                                                        : setBlocked((b) => ({ ...b, [p.projectId]: false }))
                                                }
                                                className={cx(
                                                    "rounded-full px-3 py-1 text-sm ring-1 transition disabled:opacity-50",
                                                    !!blocked[p.projectId] === yes
                                                        ? "bg-brand-primary font-semibold text-brand-secondary ring-brand-200"
                                                        : "text-secondary ring-secondary hover:bg-primary_hover",
                                                )}
                                            >
                                                {yes ? "Yes" : "No"}
                                            </button>
                                        ))}
                                    </div>
                                    {p.blockerCount > 0 && (
                                        <p className="text-xs text-tertiary">
                                            {p.blockerCount} blocker{p.blockerCount > 1 ? "s" : ""} already raised from this check-in. Add only new ones.
                                        </p>
                                    )}
                                    {blocked[p.projectId] &&
                                        blockers
                                            .filter((b) => b.projectId === p.projectId)
                                            .map((b) => (
                                                <BlockerFields
                                                    key={b.key}
                                                    b={b}
                                                    tasks={p.tasks.filter((t) => !t.reassignedTo)}
                                                    teammates={p.teammates}
                                                    set={(patch) => setBlockers((list) => list.map((x) => (x.key === b.key ? { ...x, ...patch } : x)))}
                                                    remove={() => setBlockers((list) => list.filter((x) => x.key !== b.key))}
                                                />
                                            ))}
                                    {blocked[p.projectId] && (
                                        <button
                                            type="button"
                                            onClick={() => addBlocker(p.projectId)}
                                            className="inline-flex w-fit items-center gap-1 text-sm font-semibold text-brand-secondary hover:text-brand-secondary_hover"
                                        >
                                            <Plus className="size-4" /> Another blocker
                                        </button>
                                    )}
                                </fieldset>
                            ) : (
                                <label key={q.id} className="flex flex-col gap-1.5 text-sm">
                                    <span className="font-medium text-secondary">{q.text}</span>
                                    <textarea
                                        className={area}
                                        maxLength={2000}
                                        value={answers[p.projectId]?.[q.id] ?? ""}
                                        onChange={(e) => setAnswers((a) => ({ ...a, [p.projectId]: { ...a[p.projectId], [q.id]: e.target.value } }))}
                                    />
                                </label>
                            ),
                        )}
                        {p.pmReply && (
                            <p className="rounded-lg bg-secondary px-3 py-2 text-sm text-secondary">
                                <span className="font-medium text-primary">Your PM replied: </span>
                                {p.pmReply}
                            </p>
                        )}
                        {askOpen[p.projectId] ? (
                            <label className="flex flex-col gap-1.5 text-sm">
                                <span className="font-medium text-secondary">Ask your PM</span>
                                <textarea
                                    className={area}
                                    maxLength={1000}
                                    value={ask[p.projectId] ?? ""}
                                    onChange={(e) => setAsk((a) => ({ ...a, [p.projectId]: e.target.value }))}
                                    placeholder="Your PM sees this in Needs your attention."
                                />
                            </label>
                        ) : (
                            <button
                                type="button"
                                onClick={() => setAskOpen((a) => ({ ...a, [p.projectId]: true }))}
                                className="inline-flex w-fit items-center gap-1 text-sm font-semibold text-tertiary hover:text-secondary"
                            >
                                <Plus className="size-4" /> Ask your PM a question
                            </button>
                        )}
                    </div>
                </section>
            ))}

            <div className="flex justify-end">
                <Button isLoading={pending} onClick={() => send(false)}>
                    {submitted ? "Save changes" : "Send check-in"}
                </Button>
            </div>
        </div>
    );
};

const BlockerFields = ({
    b,
    tasks,
    teammates,
    set,
    remove,
}: {
    b: Blocker;
    tasks: { id: string; title: string }[];
    teammates: { userId: string; name: string }[];
    set: (p: Partial<Blocker>) => void;
    remove: () => void;
}) => (
    <div className="flex flex-col gap-3 rounded-lg bg-secondary p-3">
        <div className="flex items-start gap-2">
            <label className="flex flex-1 flex-col gap-1 text-sm">
                <span className="font-medium text-secondary">Which task</span>
                <select className={field} value={b.itemId} onChange={(e) => set({ itemId: e.target.value })}>
                    <option value="">Choose a task</option>
                    {tasks.map((t) => (
                        <option key={t.id} value={t.id}>
                            {t.title}
                        </option>
                    ))}
                </select>
            </label>
            <button
                type="button"
                onClick={remove}
                aria-label="Remove this blocker"
                className="mt-7 rounded-md p-1.5 text-quaternary transition hover:bg-primary_hover hover:text-secondary"
            >
                <Trash01 className="size-4" />
            </button>
        </div>
        <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-secondary">What is blocking it</span>
            <input
                className={field}
                maxLength={200}
                value={b.title}
                onChange={(e) => set({ title: e.target.value })}
                placeholder="For example: the client's brand assets haven't arrived"
            />
        </label>
        <fieldset className="flex flex-col gap-1 text-sm">
            <legend className="mb-1 font-medium text-secondary">Waiting on</legend>
            <div className="flex flex-wrap gap-2">
                {WAITING_ON.map((w) => (
                    <button
                        key={w}
                        type="button"
                        aria-pressed={b.waitingOn === w}
                        onClick={() => set({ waitingOn: w })}
                        className={cx(
                            "rounded-full px-3 py-1 text-sm ring-1 transition",
                            b.waitingOn === w
                                ? "bg-brand-primary font-semibold text-brand-secondary ring-brand-200"
                                : "bg-primary text-secondary ring-secondary hover:bg-primary_hover",
                        )}
                    >
                        {WAITING_ON_LABELS[w]}
                    </button>
                ))}
            </div>
        </fieldset>
        {b.waitingOn === "teammate" ? (
            <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium text-secondary">Who</span>
                <select className={field} value={b.waitingOnUser} onChange={(e) => set({ waitingOnUser: e.target.value })}>
                    <option value="">Choose a teammate</option>
                    {teammates.map((m) => (
                        <option key={m.userId} value={m.userId}>
                            {m.name}
                        </option>
                    ))}
                </select>
            </label>
        ) : (
            <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium text-secondary">Details (optional)</span>
                <input className={field} maxLength={200} value={b.waitingOnText} onChange={(e) => set({ waitingOnText: e.target.value })} />
            </label>
        )}
        <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-secondary">How serious</span>
            <select className={field} value={b.severity} onChange={(e) => set({ severity: e.target.value as Severity })}>
                {SEVERITIES.map((s) => (
                    <option key={s} value={s}>
                        {SEVERITY_LABELS[s]}
                    </option>
                ))}
            </select>
        </label>
    </div>
);
