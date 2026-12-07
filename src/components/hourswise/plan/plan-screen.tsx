"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle, Edit05, LayersThree01, Plus, Route, Stars02, XClose } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import {
    type PlanActionResult,
    addDependencyAction,
    addPhasesAction,
    addPlanItemAction,
    approvePlanAction,
    deletePlanItemAction,
    discardDraftAction,
    fixOrderAction,
    generatePlanAction,
    keepDraftAction,
    removeDependencyAction,
    updatePlanItemAction,
} from "@/app/(app)/projects/[id]/plan/actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { type AddingRow, Gantt, type Zoom } from "@/components/hourswise/plan/gantt";
import { ItemPanel, type PanelItem } from "@/components/hourswise/plan/item-panel";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { AIUnavailableNotice } from "@/components/hourswise/states";
import { aiOffMessage } from "@/lib/ai-messages";
import { cx } from "@/utils/cx";

export type PlanScreenData = {
    project: { id: string; name: string; startDate: string | null; endDate: string | null; status: string };
    items: PanelItem[];
    dependencies: { id: string; predecessorId: string; successorId: string }[];
    phaseSpans: Record<string, { startDate: string | null; endDate: string | null }>;
    critical: string[];
    slack: Record<string, number>;
    violations: { predecessorId: string; successorId: string }[];
    span: { start: string | null; end: string | null };
    workingDays: number[];
    holidays: string[];
    approvalProblems: string[];
    baseline: { version: number; approvedAt: string; approvedByName: string | null } | null;
    draft: { assumptions: string[]; createdAt: string } | null;
    changedSinceBaseline: boolean;
    aiAvailable: boolean;
    aiOffReason: string | null;
    hasDocuments: boolean;
    hasScope: boolean;
};

const fmt = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "Not set");

const AI_STEPS = ["Reading the project documents", "Picking out phases and deliverables", "Estimating effort and order", "Linking what depends on what", "Checking the plan fits together"];
const QUICK_PHASES = ["Kickoff", "Discovery", "Design", "Build", "Testing", "Launch", "Handover"];

/* ------------------------------ Phase picker ------------------------------- */

const PhasePicker = ({ busy, onCreate, onCancel }: { busy: boolean; onCreate: (titles: string[]) => void; onCancel: () => void }) => {
    const [phases, setPhases] = useState<string[]>([]);
    const [typed, setTyped] = useState("");
    const has = (t: string) => phases.some((p) => p.toLowerCase() === t.toLowerCase());
    const add = (t: string) => {
        const v = t.trim();
        if (v && !has(v)) setPhases((p) => [...p, v]);
    };
    const move = (n: number, by: -1 | 1) =>
        setPhases((p) => {
            const next = [...p];
            [next[n], next[n + by]] = [next[n + by], next[n]];
            return next;
        });

    return (
        <div className="hw-rise flex flex-col gap-5 rounded-xl border border-secondary p-6">
            <div>
                <h2 className="font-display text-lg font-semibold text-primary">What are the phases of this project?</h2>
                <p className="mt-1 text-sm text-tertiary">Add them in the order they happen. You'll add tasks and milestones to each next, and you can change everything later.</p>
            </div>

            <div className="flex flex-wrap gap-2">
                {QUICK_PHASES.map((q) => {
                    const on = has(q);
                    return (
                        <button
                            key={q}
                            type="button"
                            aria-pressed={on}
                            onClick={() => (on ? setPhases((p) => p.filter((x) => x.toLowerCase() !== q.toLowerCase())) : add(q))}
                            className={cx(
                                "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium ring-1 transition ring-inset",
                                on ? "bg-brand-primary text-brand-secondary ring-brand-200" : "bg-primary text-secondary ring-primary hover:bg-primary_hover",
                            )}
                        >
                            {on ? <CheckCircle className="size-4" /> : <Plus className="size-4 text-fg-quaternary" />} {q}
                        </button>
                    );
                })}
            </div>

            <form
                className="flex max-w-lg gap-2"
                onSubmit={(e) => {
                    e.preventDefault();
                    add(typed);
                    setTyped("");
                }}
            >
                <input
                    aria-label="Your own phase"
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    placeholder="Your own phase, e.g. Content migration"
                    className="h-10 min-w-0 flex-1 rounded-lg px-3.5 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset placeholder:text-placeholder focus:ring-2 focus:ring-brand"
                />
                <Button type="submit" size="md" color="secondary" isDisabled={!typed.trim()}>
                    Add
                </Button>
            </form>

            {phases.length > 0 && (
                <ol className="flex max-w-lg flex-col divide-y divide-secondary rounded-xl ring-1 ring-secondary">
                    {phases.map((p, n) => (
                        <li key={p} className="flex items-center gap-3 px-3.5 py-2.5 text-sm">
                            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-tertiary">{n + 1}</span>
                            <span className="min-w-0 flex-1 truncate font-medium text-primary">{p}</span>
                            <button type="button" aria-label={`Move ${p} up`} disabled={n === 0} onClick={() => move(n, -1)} className="rounded p-1 text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-tertiary disabled:opacity-30">
                                <ArrowUp className="size-4" />
                            </button>
                            <button type="button" aria-label={`Move ${p} down`} disabled={n === phases.length - 1} onClick={() => move(n, 1)} className="rounded p-1 text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-tertiary disabled:opacity-30">
                                <ArrowDown className="size-4" />
                            </button>
                            <button type="button" aria-label={`Remove ${p}`} onClick={() => setPhases((x) => x.filter((y) => y !== p))} className="rounded p-1 text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-tertiary">
                                <XClose className="size-4" />
                            </button>
                        </li>
                    ))}
                </ol>
            )}

            <div className="flex items-center gap-2">
                <Button size="md" isDisabled={!phases.length} isLoading={busy} showTextWhileLoading onClick={() => onCreate(phases)}>
                    {phases.length ? `Create ${phases.length} phase${phases.length > 1 ? "s" : ""}` : "Create phases"}
                </Button>
                <Button size="md" color="tertiary" onClick={onCancel}>
                    Back
                </Button>
            </div>
        </div>
    );
};

/* -------------------------------- Screen ----------------------------------- */

export const PlanScreen = ({ data, isAdmin = false }: { data: PlanScreenData; isAdmin?: boolean }) => {
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    const [zoom, setZoom] = useState<Zoom>("month");
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [notice, setNotice] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
    const [panelError, setPanelError] = useState<string | null>(null);
    const [aiState, setAiState] = useState<"idle" | "confirm" | "running" | "failed">("idle");
    const [aiNote, setAiNote] = useState("");
    const [aiMessage, setAiMessage] = useState<string | null>(null);
    const [aiStep, setAiStep] = useState(0);
    const [approveState, setApproveState] = useState<"idle" | "confirm">("idle");
    const [pickingPhases, setPickingPhases] = useState(false);
    const [adding, setAdding] = useState<AddingRow>(null);

    const { project, items, draft } = data;
    const work = items.filter((i) => i.type !== "phase");
    const phases = useMemo(() => items.filter((i) => i.type === "phase").sort((a, b) => a.sortOrder - b.sortOrder), [items]);
    const critical = useMemo(() => new Set(data.critical), [data.critical]);
    const violations = useMemo(() => new Set(data.violations.map((v) => `${v.predecessorId}:${v.successorId}`)), [data.violations]);
    const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
    const selected = selectedId ? (byId.get(selectedId) ?? null) : null;
    const suggestedCount = work.filter((i) => i.createdByAi && !i.sourceRequirement).length;
    const grounded = data.hasDocuments || data.hasScope;

    useEffect(() => {
        if (!notice || notice.tone === "error") return;
        const t = setTimeout(() => setNotice(null), 7000);
        return () => clearTimeout(t);
    }, [notice]);

    useEffect(() => {
        if (aiState !== "running") return;
        setAiStep(0);
        const t = setInterval(() => setAiStep((s) => Math.min(s + 1, AI_STEPS.length - 1)), 12000);
        return () => clearInterval(t);
    }, [aiState]);

    /** Runs an action, shows its message, refreshes the plan from the server. */
    const run = <R extends PlanActionResult>(fn: () => Promise<R>, onOk?: (r: R) => void) =>
        startTransition(async () => {
            try {
                const r = await fn();
                if (r.ok) {
                    setPanelError(null);
                    if (r.message) setNotice({ tone: "success", text: r.message });
                    onOk?.(r);
                } else {
                    setPanelError(r.message);
                    setNotice({ tone: "error", text: r.message });
                }
                router.refresh();
            } catch {
                setNotice({ tone: "error", text: "We couldn't reach Hourswise. Check your connection and try again." });
            }
        });

    const generate = () => {
        setAiState("running");
        setAiMessage(null);
        setNotice(null);
        startTransition(async () => {
            try {
                const r = await generatePlanAction(project.id, aiNote);
                if (r.ok) {
                    setAiState("idle");
                    setNotice({ tone: "success", text: r.message ?? "Plan drafted." });
                    setAiNote("");
                } else {
                    setAiState("failed");
                    setAiMessage(r.message);
                }
                router.refresh();
            } catch {
                setAiState("failed");
                setAiMessage("We couldn't reach Hourswise. Check your connection and try again.");
            }
        });
    };

    /** Where "Add task" goes: the selected item's phase, or the last phase. */
    const addTask = () => {
        const sel = selected ? (selected.type === "phase" ? selected.id : selected.parentId) : null;
        const target = sel ?? phases.at(-1)?.id ?? null;
        setAdding(target ?? "phase");
    };

    const headerActions = (
        <>
            {items.length > 0 && (
                <div className="hidden items-center rounded-lg bg-secondary p-0.5 ring-1 ring-secondary sm:flex" role="group" aria-label="Zoom">
                    {(["week", "month", "quarter"] as Zoom[]).map((z) => (
                        <button
                            key={z}
                            onClick={() => setZoom(z)}
                            aria-pressed={zoom === z}
                            className={cx("rounded-md px-2.5 py-1 text-xs font-semibold capitalize transition", zoom === z ? "bg-primary text-primary shadow-xs" : "text-tertiary hover:text-secondary")}
                        >
                            {z}
                        </button>
                    ))}
                </div>
            )}
            {draft ? (
                <>
                    <Button size="sm" color="secondary" onClick={() => run(() => discardDraftAction(project.id))} isDisabled={pending}>
                        Discard draft
                    </Button>
                    <Button size="sm" iconLeading={CheckCircle} onClick={() => run(() => keepDraftAction(project.id))} isDisabled={pending}>
                        Keep draft
                    </Button>
                </>
            ) : (
                work.length > 0 &&
                (!data.baseline || data.changedSinceBaseline) && (
                    <Button size="sm" iconLeading={CheckCircle} onClick={() => setApproveState("confirm")}>
                        {data.baseline ? "Approve changes" : "Approve plan"}
                    </Button>
                )
            )}
        </>
    );

    const showEmpty = items.length === 0 && aiState !== "running" && !pickingPhases;

    return (
        <>
            <ProjectHeader projectId={project.id} projectName={project.name} active="plan" actions={headerActions} />

            <div className="flex min-h-0 flex-1">
                <div className="flex min-w-0 flex-1 flex-col gap-5 px-4 pt-6 pb-10 lg:px-8">
                    {/* Status line */}
                    <div className="hw-rise flex flex-wrap items-center gap-x-6 gap-y-2">
                        <h1 className="font-display text-[24px] leading-8 font-semibold tracking-[-0.02em] text-primary">Plan</h1>
                        {draft ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-primary px-2.5 py-0.5 text-xs font-medium text-brand-secondary">
                                <Stars02 className="size-3.5" /> AI draft, review it
                            </span>
                        ) : data.baseline ? (
                            <>
                                <span className="inline-flex items-center gap-1.5 rounded-full bg-success-primary px-2.5 py-0.5 text-xs font-medium text-success-primary">
                                    <CheckCircle className="size-3.5" /> Baseline v{data.baseline.version} approved {fmt(data.baseline.approvedAt.slice(0, 10))}
                                    {data.baseline.approvedByName ? ` by ${data.baseline.approvedByName}` : ""}
                                </span>
                                {data.changedSinceBaseline && (
                                    <span className="rounded-full bg-warning-primary px-2.5 py-0.5 text-xs font-medium text-warning-primary">Changed since baseline, not approved yet</span>
                                )}
                            </>
                        ) : (
                            work.length > 0 && <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary ring-1 ring-secondary">Not approved yet</span>
                        )}
                        {work.length > 0 && (
                            <span className="text-sm text-tertiary">
                                {fmt(data.span.start)} to {fmt(data.span.end)}
                                {project.endDate && data.span.end && data.span.end > project.endDate && (
                                    <span className="ml-2 font-medium text-warning-primary">Ends after the project end date ({fmt(project.endDate)})</span>
                                )}
                            </span>
                        )}
                        {pending && aiState !== "running" && (
                            <span className="inline-flex items-center gap-1.5 text-sm text-tertiary" role="status" aria-live="polite" data-saving>
                                <span className="size-3 animate-spin rounded-full border-[1.5px] border-secondary border-t-fg-brand-primary" /> Saving
                            </span>
                        )}
                        {critical.size > 0 && (
                            <span className="inline-flex items-center gap-1.5 text-sm text-tertiary">
                                <Route className="size-4 text-fg-error-primary" /> {critical.size} item{critical.size > 1 ? "s" : ""} on the critical path
                            </span>
                        )}
                    </div>

                    {notice && <FormAlert tone={notice.tone}>{notice.text}</FormAlert>}

                    {/* AI draft review */}
                    {draft && aiState !== "running" && (
                        <div className="hw-rise flex flex-col gap-4 rounded-xl bg-brand-primary/50 p-5 ring-1 ring-brand-200 ring-inset">
                            <div className="flex flex-wrap items-start gap-4">
                                <span className="hw-gradient flex size-10 shrink-0 items-center justify-center rounded-lg text-white shadow-sm">
                                    <Stars02 className="size-5" />
                                </span>
                                <div className="min-w-0 flex-1">
                                    <p className="font-display text-md font-semibold text-primary">Review the AI draft</p>
                                    <p className="mt-0.5 text-sm text-secondary">
                                        Edit anything on the chart: drag dates, rename, add or delete items.{" "}
                                        {suggestedCount > 0
                                            ? `${suggestedCount} item${suggestedCount > 1 ? "s are" : " is"} marked Suggested because ${suggestedCount > 1 ? "they aren't" : "it isn't"} in your documents.`
                                            : "Every item comes from your documents."}{" "}
                                        Keep the draft to make it your working plan, or discard it to go back.
                                    </p>
                                </div>
                                <div className="flex shrink-0 gap-2">
                                    <Button size="sm" color="secondary" onClick={() => run(() => discardDraftAction(project.id))} isDisabled={pending}>
                                        Discard
                                    </Button>
                                    <Button size="sm" iconLeading={CheckCircle} onClick={() => run(() => keepDraftAction(project.id))} isDisabled={pending}>
                                        Keep draft
                                    </Button>
                                </div>
                            </div>
                            {draft.assumptions.length > 0 && (
                                <div className="border-t border-brand-200/70 pt-3 sm:pl-14">
                                    <p className="text-xs font-semibold tracking-wide text-brand-secondary uppercase">What AI assumed</p>
                                    <ul className="mt-2 flex flex-col gap-1">
                                        {draft.assumptions.map((a) => (
                                            <li key={a} className="flex gap-2 text-sm text-secondary">
                                                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-warning-solid" /> {a}
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                        </div>
                    )}

                    {data.violations.length > 0 && aiState !== "running" && (
                        <FormAlert
                            tone="info"
                            title={`${data.violations.length} item${data.violations.length > 1 ? "s start" : " starts"} before the work it depends on is finished`}
                            action={
                                <Button size="sm" color="secondary" onClick={() => run(() => fixOrderAction(project.id))} isLoading={pending}>
                                    Move them later
                                </Button>
                            }
                        >
                            Dashed orange arrows show where. Moving them keeps their length and starts them on the next working day.
                        </FormAlert>
                    )}

                    {/* AI confirm, running, failed */}
                    {aiState === "confirm" && (
                        <div className="hw-rise flex flex-col gap-4 rounded-xl border border-secondary p-5">
                            <div>
                                <p className="font-display text-md font-semibold text-primary">Draft the plan with AI</p>
                                <p className="text-sm text-tertiary">
                                    {grounded
                                        ? "AI picks out the phases, deliverables, milestones and dependencies from this project's documents and details, and suggests anything a project like this usually needs."
                                        : "There are no documents or scope yet, so AI will suggest a typical plan for a project like this. Upload the SOW first for a plan based on it."}{" "}
                                    You review the draft before it counts.
                                    {work.length > 0 && <span className="font-medium text-warning-primary"> The draft replaces what's on the chart now; Discard brings it back.</span>}
                                </p>
                            </div>
                            <textarea
                                value={aiNote}
                                onChange={(e) => setAiNote(e.target.value)}
                                rows={2}
                                placeholder="Anything AI should know? e.g. Design and development overlap, client review takes a week (optional)"
                                className="w-full rounded-lg px-3.5 py-2.5 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset placeholder:text-placeholder focus:ring-2 focus:ring-brand"
                            />
                            <div className="flex justify-end gap-2">
                                <Button size="sm" color="secondary" onClick={() => setAiState("idle")}>
                                    Cancel
                                </Button>
                                <Button size="sm" iconLeading={Stars02} onClick={generate} className="hw-gradient border-0 ring-0 hover:opacity-95">
                                    Draft plan
                                </Button>
                            </div>
                        </div>
                    )}
                    {aiState === "running" && (
                        <div className="hw-rise flex items-center gap-5 rounded-xl border border-secondary p-5" role="status" aria-live="polite">
                            <span className="hw-gradient flex size-11 shrink-0 items-center justify-center rounded-xl text-white shadow-md">
                                <Stars02 className="size-5 animate-pulse" />
                            </span>
                            <div className="flex-1">
                                <p className="font-display text-md font-semibold text-primary">Drafting your plan</p>
                                <p className="text-sm text-tertiary">{AI_STEPS[aiStep]}. This usually takes one to three minutes. Keep this page open.</p>
                                <div className="mt-3 h-1 overflow-hidden rounded-full bg-secondary">
                                    <span className="hw-gradient block h-full rounded-full transition-all duration-1000" style={{ width: `${((aiStep + 1) / (AI_STEPS.length + 1)) * 100}%` }} />
                                </div>
                            </div>
                        </div>
                    )}
                    {aiState === "failed" && aiMessage && (
                        <AIUnavailableNotice
                            title="AI couldn't draft the plan"
                            message={aiMessage}
                            onRetry={data.aiAvailable ? generate : undefined}
                            manualAction={
                                <Button
                                    size="sm"
                                    color="secondary"
                                    onClick={() => {
                                        setAiState("idle");
                                        if (items.length === 0) setPickingPhases(true);
                                    }}
                                >
                                    Plan manually
                                </Button>
                            }
                        />
                    )}

                    {/* Approve */}
                    {approveState === "confirm" &&
                        (data.approvalProblems.length ? (
                            <FormAlert
                                tone="error"
                                title="Not ready to approve yet"
                                action={
                                    <Button size="sm" color="secondary" onClick={() => setApproveState("idle")}>
                                        OK
                                    </Button>
                                }
                            >
                                <ul className="mt-1 flex flex-col gap-1">
                                    {data.approvalProblems.map((p) => (
                                        <li key={p}>{p}</li>
                                    ))}
                                </ul>
                            </FormAlert>
                        ) : (
                            <FormAlert
                                tone="info"
                                title={data.baseline ? `Approve these changes as baseline v${data.baseline.version + 1}?` : "Approve this plan as the baseline?"}
                                action={
                                    <div className="flex gap-2">
                                        <Button size="sm" color="secondary" onClick={() => setApproveState("idle")}>
                                            Not yet
                                        </Button>
                                        <Button size="sm" isLoading={pending} onClick={() => run(() => approvePlanAction(project.id), () => setApproveState("idle"))}>
                                            Approve
                                        </Button>
                                    </div>
                                }
                            >
                                The plan is saved as it is now ({work.length} items, {fmt(data.span.start)} to {fmt(data.span.end)}). Progress, delays and changes are compared against it. You can keep editing; changes are measured against this baseline.
                            </FormAlert>
                        ))}

                    {/* Empty plan: two ways in */}
                    {showEmpty && (
                        <div className="hw-rise grid grid-cols-1 gap-5 lg:grid-cols-2">
                            <div className="flex flex-col gap-5 rounded-xl border border-secondary p-6">
                                <span className={cx("flex size-11 items-center justify-center rounded-xl shadow-sm", data.aiAvailable ? "hw-gradient text-white" : "bg-secondary text-fg-quaternary")}>
                                    <Stars02 className="size-5" />
                                </span>
                                <div>
                                    <h2 className="font-display text-lg font-semibold text-primary">Draft the plan with AI</h2>
                                    <p className="mt-1 text-sm text-tertiary">
                                        {!data.aiAvailable
                                            ? aiOffMessage(data.aiOffReason, isAdmin)
                                            : grounded
                                              ? "AI picks out phases, deliverables, milestones and dependencies from this project's documents, and suggests what's missing. You review the draft before it counts."
                                              : "No documents yet, so AI will suggest a typical plan for you to edit. Upload the SOW for a plan based on it."}
                                    </p>
                                </div>
                                {data.aiAvailable && (
                                    <div className="mt-auto flex flex-wrap gap-2">
                                        <Button size="md" iconLeading={Stars02} onClick={() => setAiState("confirm")} className="hw-gradient border-0 ring-0 hover:opacity-95">
                                            {grounded ? "Draft with AI" : "Suggest a plan"}
                                        </Button>
                                        {!data.hasDocuments && (
                                            <Button size="md" color="secondary" href={`/projects/${project.id}#documents`}>
                                                Upload the SOW
                                            </Button>
                                        )}
                                    </div>
                                )}
                            </div>
                            <div className="flex flex-col gap-5 rounded-xl border border-secondary p-6">
                                <span className="flex size-11 items-center justify-center rounded-xl bg-primary text-fg-secondary shadow-xs ring-1 ring-secondary">
                                    <Edit05 className="size-5" />
                                </span>
                                <div>
                                    <h2 className="font-display text-lg font-semibold text-primary">Build it yourself</h2>
                                    <p className="mt-1 text-sm text-tertiary">Pick the phases first, then add tasks and milestones to each. Drag bars on the chart to set dates.</p>
                                </div>
                                <div className="mt-auto">
                                    <Button size="md" color="secondary" iconLeading={LayersThree01} onClick={() => setPickingPhases(true)}>
                                        Choose phases
                                    </Button>
                                </div>
                            </div>
                        </div>
                    )}

                    {pickingPhases && items.length === 0 && (
                        <PhasePicker
                            busy={pending}
                            onCancel={() => setPickingPhases(false)}
                            onCreate={(titles) =>
                                run(
                                    () => addPhasesAction(project.id, titles),
                                    (r) => {
                                        setPickingPhases(false);
                                        if (r.ids?.[0]) setAdding(r.ids[0]);
                                    },
                                )
                            }
                        />
                    )}

                    {/* Chart */}
                    {items.length > 0 && aiState !== "running" && (
                        <div className="flex flex-col gap-3">
                            <div className="flex flex-wrap items-center gap-2">
                                <Button size="sm" color="secondary" iconLeading={LayersThree01} onClick={() => setAdding("phase")}>
                                    Add phase
                                </Button>
                                <Button size="sm" color="secondary" iconLeading={Plus} onClick={addTask}>
                                    Add task
                                </Button>
                                {data.aiAvailable && !draft && (
                                    <Button size="sm" color="tertiary" iconLeading={Stars02} onClick={() => setAiState("confirm")}>
                                        Redraft with AI
                                    </Button>
                                )}
                            </div>
                            <Gantt
                                items={items}
                                dependencies={data.dependencies}
                                phaseSpans={data.phaseSpans}
                                critical={critical}
                                violations={violations}
                                workingDays={data.workingDays}
                                holidays={data.holidays}
                                projectStart={project.startDate}
                                projectEnd={project.endDate}
                                zoom={zoom}
                                selectedId={selectedId}
                                onSelect={setSelectedId}
                                adding={adding}
                                onAddingChange={setAdding}
                                onChangeDates={(id, startDate, endDate) => run(() => updatePlanItemAction(project.id, id, { startDate, endDate }))}
                                onQuickAdd={(parentId, type, title) => run(() => addPlanItemAction(project.id, { type, title, parentId }))}
                                onAddPhase={(title) => run(() => addPlanItemAction(project.id, { type: "phase", title }), (r) => r.ok && r.id && setAdding(r.id))}
                            />
                            <p className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-tertiary">
                                <span className="flex items-center gap-1.5">
                                    <span className="h-2.5 w-5 rounded-sm bg-brand-solid" /> Task
                                </span>
                                <span className="flex items-center gap-1.5">
                                    <span className="h-2.5 w-5 rounded-sm bg-utility-blue-100 ring-1 ring-utility-blue-300" /> Deliverable
                                </span>
                                <span className="flex items-center gap-1.5">
                                    <span className="size-2.5 rotate-45 rounded-[2px] bg-fg-secondary" /> Milestone
                                </span>
                                <span className="flex items-center gap-1.5">
                                    <span className="h-2.5 w-5 rounded-sm bg-error-solid" /> Critical path
                                </span>
                                <span className="flex items-center gap-1.5">
                                    <AlertTriangle className="size-3.5 text-fg-warning-primary" /> Dashed orange: starts too early
                                </span>
                                <span>Drag bars to move, drag edges to resize, or use arrow keys.</span>
                            </p>
                        </div>
                    )}
                </div>

                {selected && (
                    <div className="fixed inset-y-0 right-0 z-40 w-full max-w-[380px] shadow-xl lg:sticky lg:top-0 lg:h-dvh lg:shadow-none">
                        <ItemPanel
                            item={selected}
                            allItems={items}
                            predecessors={data.dependencies.filter((d) => d.successorId === selected.id).flatMap((d) => byId.get(d.predecessorId) ?? [])}
                            successors={data.dependencies.filter((d) => d.predecessorId === selected.id).flatMap((d) => byId.get(d.successorId) ?? [])}
                            isCritical={critical.has(selected.id)}
                            slack={data.slack[selected.id]}
                            busy={pending}
                            error={panelError}
                            onClose={() => {
                                setSelectedId(null);
                                setPanelError(null);
                            }}
                            onSave={(patch) => run(() => updatePlanItemAction(project.id, selected.id, patch))}
                            onDelete={() => run(() => deletePlanItemAction(project.id, selected.id), () => setSelectedId(null))}
                            onAddDependency={(pred) => run(() => addDependencyAction(project.id, pred, selected.id))}
                            onRemoveDependency={(pred) => run(() => removeDependencyAction(project.id, pred, selected.id))}
                        />
                    </div>
                )}
            </div>
        </>
    );
};
