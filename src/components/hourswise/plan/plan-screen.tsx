"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { AlertTriangle, CheckCircle, Edit05, LayersThree01, Plus, Route, Stars02 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { Gantt, type Zoom } from "@/components/hourswise/plan/gantt";
import { ItemPanel, type PanelItem } from "@/components/hourswise/plan/item-panel";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { AIUnavailableNotice } from "@/components/hourswise/states";
import {
    type PlanActionResult,
    addDependencyAction,
    addPlanItemAction,
    approvePlanAction,
    deletePlanItemAction,
    fixOrderAction,
    generatePlanAction,
    removeDependencyAction,
    updatePlanItemAction,
} from "@/app/(app)/projects/[id]/plan/actions";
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
    approvalProblems: string[];
    baseline: { version: number; approvedAt: string; approvedByName: string | null } | null;
    changedSinceBaseline: boolean;
    aiAvailable: boolean;
    hasDocuments: boolean;
    hasScope: boolean;
};

const fmt = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "Not set");

const AI_STEPS = ["Reading the project documents", "Breaking the work into phases", "Estimating durations and order", "Linking what depends on what"];

export const PlanScreen = ({ data }: { data: PlanScreenData }) => {
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    const [zoom, setZoom] = useState<Zoom>("month");
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [notice, setNotice] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
    const [panelError, setPanelError] = useState<string | null>(null);
    const [aiState, setAiState] = useState<"idle" | "confirm" | "running" | "failed">("idle");
    const [aiNote, setAiNote] = useState("");
    const [aiMessage, setAiMessage] = useState<{ text: string; code?: string } | null>(null);
    const [assumptions, setAssumptions] = useState<string[]>([]);
    const [aiStep, setAiStep] = useState(0);
    const [approveState, setApproveState] = useState<"idle" | "confirm">("idle");
    const [newPhase, setNewPhase] = useState<string | null>(null);

    const { project, items } = data;
    const work = items.filter((i) => i.type !== "phase");
    const critical = useMemo(() => new Set(data.critical), [data.critical]);
    const violations = useMemo(() => new Set(data.violations.map((v) => `${v.predecessorId}:${v.successorId}`)), [data.violations]);
    const selected = items.find((i) => i.id === selectedId) ?? null;
    const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

    useEffect(() => {
        if (!notice || notice.tone === "error") return;
        const t = setTimeout(() => setNotice(null), 6000);
        return () => clearTimeout(t);
    }, [notice]);

    useEffect(() => {
        if (aiState !== "running") return;
        setAiStep(0);
        const t = setInterval(() => setAiStep((s) => Math.min(s + 1, AI_STEPS.length - 1)), 6000);
        return () => clearInterval(t);
    }, [aiState]);

    /** Runs an action, shows its message, refreshes the plan from the server. */
    const run = (fn: () => Promise<PlanActionResult>, onOk?: (r: PlanActionResult) => void) =>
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
        startTransition(async () => {
            try {
                const r = await generatePlanAction(project.id, aiNote);
                if (r.ok) {
                    setAiState("idle");
                    setAssumptions(r.assumptions ?? []);
                    setNotice({ tone: "success", text: r.message ?? "Plan drafted." });
                    setAiNote("");
                } else {
                    setAiState("failed");
                    setAiMessage({ text: r.message, code: r.code });
                }
                router.refresh();
            } catch {
                setAiState("failed");
                setAiMessage({ text: "We couldn't reach Hourswise. Check your connection and try again." });
            }
        });
    };

    const addPhase = (title: string) => run(() => addPlanItemAction(project.id, { type: "phase", title }), () => setNewPhase(null));

    const headerActions = (
        <>
            {items.length > 0 && <div className="hidden items-center rounded-lg bg-secondary p-0.5 ring-1 ring-secondary sm:flex" role="group" aria-label="Zoom">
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
            </div>}
            {work.length > 0 && data.aiAvailable && (
                <Button size="sm" color="secondary" iconLeading={Stars02} onClick={() => setAiState("confirm")}>
                    Redraft with AI
                </Button>
            )}
            {work.length > 0 && (!data.baseline || data.changedSinceBaseline) && (
                <Button size="sm" iconLeading={CheckCircle} onClick={() => setApproveState("confirm")}>
                    {data.baseline ? "Approve changes" : "Approve plan"}
                </Button>
            )}
        </>
    );

    return (
        <>
            <ProjectHeader projectId={project.id} projectName={project.name} active="plan" actions={headerActions} />

            <div className="flex min-h-0 flex-1">
                <div className="flex min-w-0 flex-1 flex-col gap-5 px-4 pt-6 pb-10 lg:px-8">
                    {/* Status line */}
                    <div className="hw-rise flex flex-wrap items-center gap-x-6 gap-y-2">
                        <h1 className="font-display text-[24px] leading-8 font-semibold tracking-[-0.02em] text-primary">Plan</h1>
                        {data.baseline ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-success-primary px-2.5 py-0.5 text-xs font-medium text-success-primary">
                                <CheckCircle className="size-3.5" /> Baseline v{data.baseline.version} approved {fmt(data.baseline.approvedAt.slice(0, 10))}
                                {data.baseline.approvedByName ? ` by ${data.baseline.approvedByName}` : ""}
                            </span>
                        ) : null}
                        {data.baseline && data.changedSinceBaseline ? (
                            <span className="rounded-full bg-warning-primary px-2.5 py-0.5 text-xs font-medium text-warning-primary">Changed since baseline, not approved yet</span>
                        ) : (
                            !data.baseline && work.length > 0 && <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary ring-1 ring-secondary">Draft, not approved yet</span>
                        )}
                        {work.length > 0 && (
                            <span className="text-sm text-tertiary">
                                {fmt(data.span.start)} to {fmt(data.span.end)}
                                {project.endDate && data.span.end && data.span.end > project.endDate && <span className="ml-2 font-medium text-warning-primary">Ends after the project end date ({fmt(project.endDate)})</span>}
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

                    {data.violations.length > 0 && (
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

                    {assumptions.length > 0 && (
                        <div className="rounded-xl bg-brand-primary/40 p-4 ring-1 ring-brand-200 ring-inset">
                            <p className="flex items-center gap-2 text-sm font-semibold text-brand-secondary">
                                <Stars02 className="size-4" /> What AI assumed. Check these before approving.
                            </p>
                            <ul className="mt-2 flex flex-col gap-1">
                                {assumptions.map((a) => (
                                    <li key={a} className="flex gap-2 text-sm text-secondary">
                                        <span className="mt-2 size-1.5 shrink-0 rounded-full bg-warning-solid" /> {a}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {/* AI confirm / running / failed */}
                    {aiState === "confirm" && (
                        <div className="hw-rise flex flex-col gap-4 rounded-xl border border-secondary p-5">
                            <div>
                                <p className="font-display text-md font-semibold text-primary">Draft the plan with AI</p>
                                <p className="text-sm text-tertiary">
                                    AI reads this project's documents and details and drafts phases, tasks, milestones and dependencies.
                                    {work.length > 0 && <span className="font-medium text-warning-primary"> This replaces the current draft ({work.length} items).</span>}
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
                                <p className="text-sm text-tertiary">{AI_STEPS[aiStep]}… This can take a minute or two.</p>
                            </div>
                        </div>
                    )}
                    {aiState === "failed" && aiMessage && (
                        <AIUnavailableNotice
                            title={aiMessage.code === "insufficient" ? "Not enough to plan from yet" : "AI couldn't draft the plan"}
                            message={aiMessage.text}
                            onRetry={aiMessage.code === "insufficient" || aiMessage.code === "ai_unavailable" ? undefined : generate}
                            manualAction={
                                <div className="flex gap-2">
                                    {aiMessage.code === "insufficient" && (
                                        <Button size="sm" color="secondary" href={`/projects/${project.id}#documents`}>
                                            Upload documents
                                        </Button>
                                    )}
                                    <Button
                                        size="sm"
                                        color="secondary"
                                        onClick={() => {
                                            setAiState("idle");
                                            setNewPhase("");
                                        }}
                                    >
                                        Plan manually
                                    </Button>
                                </div>
                            }
                        />
                    )}

                    {/* Approve */}
                    {approveState === "confirm" &&
                        (data.approvalProblems.length ? (
                            <FormAlert tone="error" title="Not ready to approve yet" action={<Button size="sm" color="secondary" onClick={() => setApproveState("idle")}>OK</Button>}>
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

                    {/* Empty plan */}
                    {items.length === 0 && aiState !== "running" ? (
                        <div className="hw-rise grid grid-cols-1 gap-5 lg:grid-cols-2">
                            <div className="flex flex-col gap-5 rounded-xl border border-secondary p-6">
                                <span className={cx("flex size-11 items-center justify-center rounded-xl shadow-sm", data.aiAvailable ? "hw-gradient text-white" : "bg-secondary text-fg-quaternary")}>
                                    <Stars02 className="size-5" />
                                </span>
                                <div>
                                    <h2 className="font-display text-lg font-semibold text-primary">Draft the plan with AI</h2>
                                    <p className="mt-1 text-sm text-tertiary">
                                        {!data.aiAvailable
                                            ? "AI isn't switched on, so build the plan manually."
                                            : data.hasDocuments || data.hasScope
                                              ? "Phases, tasks, milestones and dependencies drafted from this project's documents and scope. You review everything before approving."
                                              : "AI needs the SOW or PRD, or a scope and deliverables, to plan from. Add them on the project's overview first."}
                                    </p>
                                </div>
                                <div className="mt-auto flex gap-2">
                                    {data.aiAvailable && (data.hasDocuments || data.hasScope) ? (
                                        <Button size="md" iconLeading={Stars02} onClick={() => setAiState("confirm")} className="hw-gradient border-0 ring-0 hover:opacity-95">
                                            Draft with AI
                                        </Button>
                                    ) : (
                                        data.aiAvailable && (
                                            <Button size="md" color="secondary" href={`/projects/${project.id}#documents`}>
                                                Add documents
                                            </Button>
                                        )
                                    )}
                                </div>
                            </div>
                            <div className="flex flex-col gap-5 rounded-xl border border-secondary p-6">
                                <span className="flex size-11 items-center justify-center rounded-xl bg-primary text-fg-secondary shadow-xs ring-1 ring-secondary">
                                    <Edit05 className="size-5" />
                                </span>
                                <div>
                                    <h2 className="font-display text-lg font-semibold text-primary">Build it yourself</h2>
                                    <p className="mt-1 text-sm text-tertiary">Start with a phase like Discovery or Design, then add its tasks and milestones. Drag bars on the timeline to set dates.</p>
                                </div>
                                <div className="mt-auto">
                                    <Button size="md" color="secondary" iconLeading={Plus} onClick={() => setNewPhase("")}>
                                        Add first phase
                                    </Button>
                                </div>
                            </div>
                        </div>
                    ) : (
                        items.length > 0 && (
                            <Gantt
                                items={items}
                                dependencies={data.dependencies}
                                phaseSpans={data.phaseSpans}
                                critical={critical}
                                violations={violations}
                                workingDays={data.workingDays}
                                projectStart={project.startDate}
                                projectEnd={project.endDate}
                                zoom={zoom}
                                selectedId={selectedId}
                                onSelect={setSelectedId}
                                onChangeDates={(id, startDate, endDate) => run(() => updatePlanItemAction(project.id, id, { startDate, endDate }))}
                                onQuickAdd={(parentId, type, title) => run(() => addPlanItemAction(project.id, { type, title, parentId }))}
                            />
                        )
                    )}

                    {/* Add phase */}
                    {newPhase !== null ? (
                        <form
                            className="flex items-center gap-2"
                            onSubmit={(e) => {
                                e.preventDefault();
                                if (newPhase.trim()) addPhase(newPhase.trim());
                            }}
                        >
                            <input
                                autoFocus
                                aria-label="Phase name"
                                value={newPhase}
                                onChange={(e) => setNewPhase(e.target.value)}
                                onKeyDown={(e) => e.key === "Escape" && setNewPhase(null)}
                                placeholder="Phase name, e.g. Discovery"
                                className="h-10 w-full max-w-sm rounded-lg px-3.5 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset placeholder:text-placeholder focus:ring-2 focus:ring-brand"
                            />
                            <Button type="submit" size="md" isLoading={pending}>
                                Add phase
                            </Button>
                            <Button type="button" size="md" color="tertiary" onClick={() => setNewPhase(null)}>
                                Cancel
                            </Button>
                        </form>
                    ) : (
                        items.length > 0 && (
                            <Button size="sm" color="link-gray" iconLeading={LayersThree01} onClick={() => setNewPhase("")} className="w-fit">
                                Add phase
                            </Button>
                        )
                    )}

                    {items.length > 0 && (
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
                    )}
                </div>

                {selected && (
                    <div className="fixed inset-y-0 right-0 z-40 w-full max-w-[380px] shadow-xl lg:sticky lg:top-0 lg:h-dvh lg:shadow-none">
                        <ItemPanel
                            item={selected}
                            allItems={items}
                            predecessors={data.dependencies.filter((d) => d.successorId === selected.id).map((d) => byId.get(d.predecessorId)!).filter(Boolean)}
                            successors={data.dependencies.filter((d) => d.predecessorId === selected.id).map((d) => byId.get(d.successorId)!).filter(Boolean)}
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
