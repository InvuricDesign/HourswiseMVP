"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle, ClockRewind, Eye, LayersThree01, List, Plus, Route, Rows01, Stars02, XClose } from "@untitledui/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { updateProgressAction } from "@/app/(app)/execution-actions";
import {
    type PlanActionResult,
    addDependencyAction,
    addPhasesAction,
    addPlanItemAction,
    approvePlanAction,
    decideDraftAction,
    deletePlanItemAction,
    discardDraftAction,
    draftPlanAction,
    finishReviewAction,
    keepAllDraftAction,
    markAssumptionAction,
    movePlanItemAction,
    removeDependencyAction,
    reviewCountsAction,
    setLagAction,
    shiftDependentsAction,
    updatePlanItemAction,
    versionBarsAction,
} from "@/app/(app)/projects/[id]/plan/actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { type AddingRow, Gantt, type GanttItem, type Zoom } from "@/components/hourswise/plan/gantt";
import { ItemPanel } from "@/components/hourswise/plan/item-panel";
import { ListView } from "@/components/hourswise/plan/list-view";
import {
    ApproveDialog,
    DecisionDialog,
    DeletePhaseDialog,
    type DraftChoice,
    DraftDialog,
    FinishReviewDialog,
    type PendingDecision,
} from "@/components/hourswise/plan/plan-dialogs";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { AIUnavailableNotice } from "@/components/hourswise/states";
import { ReassignDialog } from "@/components/hourswise/workload/reassign-dialog";
import { aiOffMessage } from "@/lib/ai-messages";
import type { PlanItem } from "@/server/domain/plan";
import type { PlanView } from "@/server/services/plan-service";
import { cx } from "@/utils/cx";

export type PlanScreenData = Omit<PlanView, "baseline"> & {
    baseline: {
        version: number;
        approvedAt: string;
        approvedByName: string | null;
        kind: string;
        bars: Record<string, { startDate: string; endDate: string }>;
    } | null;
    versions: { version: number; approvedAt: string }[];
    clientPeople: { userId: string; name: string }[];
    hasDocuments: boolean;
    archived?: boolean;
    /** The viewer: an item's owner updates its progress even without plan edit permission (M08.01). */
    me?: string;
    /** Stale-Task Flag (Spec C M08.06): item id to its label. */
    stale?: Record<string, string>;
    /** Spec D M16.02: evidence for Done, per item that needs or has it. */
    evidence?: Record<string, import("@/server/domain/quality").EvidenceState>;
    /** Project members with this week's load, for Reassign (Spec C M09.03). */
    assignees?: import("@/server/services/capacity-service").Assignee[];
};

const fmt = (iso: string | null) =>
    iso ? new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "Not set";
const AI_STEPS = [
    "Reading the project summary",
    "Picking phases and milestones",
    "Estimating effort and order",
    "Linking what depends on what",
    "Checking dates against the start",
];
const QUICK_PHASES = ["Kickoff", "Discovery", "Design", "Build", "Testing", "Launch", "Handover"];
const NETWORK = "We couldn't reach Hourswise. Check your connection and try again. Nothing you typed is lost.";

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
        <div className="flex hw-rise flex-col gap-5 rounded-xl border border-secondary p-6">
            <div>
                <h2 className="font-display text-lg font-semibold text-primary">What are the phases of this project?</h2>
                <p className="mt-1 text-sm text-tertiary">Add them in the order they happen. Then type the work inside each one, pressing Enter after each.</p>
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
                            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-tertiary">
                                {n + 1}
                            </span>
                            <span className="min-w-0 flex-1 truncate font-medium text-primary">{p}</span>
                            <button
                                type="button"
                                aria-label={`Move ${p} up`}
                                disabled={n === 0}
                                onClick={() => move(n, -1)}
                                className="rounded p-1 text-fg-quaternary transition hover:bg-primary_hover disabled:opacity-30"
                            >
                                <ArrowUp className="size-4" />
                            </button>
                            <button
                                type="button"
                                aria-label={`Move ${p} down`}
                                disabled={n === phases.length - 1}
                                onClick={() => move(n, 1)}
                                className="rounded p-1 text-fg-quaternary transition hover:bg-primary_hover disabled:opacity-30"
                            >
                                <ArrowDown className="size-4" />
                            </button>
                            <button
                                type="button"
                                aria-label={`Remove ${p}`}
                                onClick={() => setPhases((x) => x.filter((y) => y !== p))}
                                className="rounded p-1 text-fg-quaternary transition hover:bg-primary_hover"
                            >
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

const Toggle = ({ on, onChange, icon: Icon, label }: { on: boolean; onChange: (v: boolean) => void; icon: typeof Eye; label: string }) => (
    <button
        type="button"
        aria-pressed={on}
        onClick={() => onChange(!on)}
        className={cx(
            "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold ring-1 transition ring-inset",
            on ? "bg-brand-primary text-brand-secondary ring-brand-200" : "text-tertiary ring-secondary hover:bg-primary_hover hover:text-secondary",
        )}
    >
        <Icon className="size-4" /> {label}
    </button>
);

/* -------------------------------- Screen ----------------------------------- */

export const PlanScreen = ({
    data,
    isAdmin = false,
    preview = false,
    initialItem = null,
    initialView = "gantt",
}: {
    data: PlanScreenData;
    isAdmin?: boolean;
    preview?: boolean;
    initialItem?: string | null;
    initialView?: "gantt" | "list";
}) => {
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    const [view, setView] = useState<"gantt" | "list">(initialView);
    const [zoom, setZoom] = useState<Zoom>("week");
    const [clientView, setClientView] = useState(false);
    const [showCritical, setShowCritical] = useState(false);
    const [underlay, setUnderlay] = useState<{ version: number; bars: Record<string, { startDate: string; endDate: string }> } | null>(null);
    const [selectedId, setSelectedId] = useState<string | null>(initialItem);
    const [reassigning, setReassigning] = useState<string[] | null>(null);
    const [notice, setNotice] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
    const [decision, setDecision] = useState<PendingDecision | null>(null);
    const [draftOpen, setDraftOpen] = useState(false);
    const [ai, setAi] = useState<{ state: "idle" | "running" | "failed"; message?: string; code?: string; last?: DraftChoice & { typical?: boolean } }>({
        state: "idle",
    });
    const [aiStep, setAiStep] = useState(0);
    const [approveOpen, setApproveOpen] = useState(false);
    const [deletePhase, setDeletePhase] = useState<{ id: string; title: string; count: number } | null>(null);
    const [finish, setFinish] = useState<{ kept: number; discarded: number; replaced: number } | null>(null);
    const [pickingPhases, setPickingPhases] = useState(false);
    const [adding, setAdding] = useState<AddingRow>(null);

    const { project, draft } = data;
    const readOnly = !data.canEdit || clientView;
    const items = useMemo(() => (clientView ? data.items.filter((i) => i.clientVisible && i.review === null) : data.items), [data.items, clientView]);
    const ids = useMemo(() => new Set(items.map((i) => i.id)), [items]);
    const dependencies = useMemo(() => data.dependencies.filter((d) => ids.has(d.predecessorId) && ids.has(d.successorId)), [data.dependencies, ids]);
    const planItems = data.items.filter((i) => i.review === null);
    const work = planItems.filter((i) => i.type !== "phase");
    const critical = useMemo(() => new Set(data.critical), [data.critical]);
    const flagged = useMemo(() => new Set(data.flagged), [data.flagged]);
    const byId = useMemo(() => new Map(data.items.map((i) => [i.id, i])), [data.items]);
    const ownerName = useMemo(() => new Map(data.owners.map((o) => [o.userId, o.name])), [data.owners]);
    const selected = selectedId ? (byId.get(selectedId) ?? null) : null;
    const decisions = draft?.decisions ?? {};
    const wrong = useMemo(
        () =>
            new Set(
                Object.entries(draft?.assumptionStates ?? {})
                    .filter(([, s]) => s === "wrong")
                    .map(([n]) => Number(n)),
            ),
        [draft],
    );
    const baselineBars = underlay?.bars ?? data.baseline?.bars ?? null;

    const ganttItems = useMemo<GanttItem[]>(
        () =>
            items.map((i) => ({
                id: i.id,
                parentId: i.parentId,
                type: i.type,
                title: i.title,
                ownerLabel: i.ownerId ? (ownerName.get(i.ownerId) ?? "Owner") : i.ownerRole ? `Unassigned (${i.ownerRole})` : null,
                startDate: i.startDate,
                endDate: i.endDate,
                sortOrder: i.sortOrder,
                basis: i.basis,
                review: i.review,
                status: i.status,
                clientVisible: i.clientVisible,
            })),
        [items, ownerName],
    );

    useEffect(() => {
        if (!notice || notice.tone === "error") return;
        const t = setTimeout(() => setNotice(null), 7000);
        return () => clearTimeout(t);
    }, [notice]);
    useEffect(() => {
        if (ai.state !== "running") return;
        setAiStep(0);
        const t = setInterval(() => setAiStep((s) => Math.min(s + 1, AI_STEPS.length - 1)), 9000);
        return () => clearInterval(t);
    }, [ai.state]);

    /**
     * Runs a plan action. A change to the agreed plan comes back as needsDecision: the dialog opens
     * and the same action runs again with the PM's choice. Errors keep what was typed.
     */
    const act = useCallback(
        (fn: (decision?: unknown) => Promise<PlanActionResult>, onOk?: (r: Extract<PlanActionResult, { ok: true }>) => void) => {
            if (preview) return setNotice({ tone: "info", text: "This is a preview. Nothing is saved." });
            startTransition(async () => {
                try {
                    const r = await fn();
                    if (r.ok) {
                        setFieldErrors({});
                        if (r.message) setNotice({ tone: r.flagged ? "info" : "success", text: r.message });
                        onOk?.(r);
                    } else if ("needsDecision" in r) {
                        setDecision({
                            ...r.needsDecision,
                            retry: async (d) => {
                                try {
                                    const again = await fn(d);
                                    if (again.ok) {
                                        setNotice({ tone: "success", text: again.message ?? "Saved." });
                                        onOk?.(again);
                                        router.refresh();
                                        return null;
                                    }
                                    if ("changeRequest" in again) {
                                        router.push(`/projects/${data.project.id}/changes/${again.changeRequest.id}?raised=1`);
                                        return null;
                                    }
                                    return "message" in again ? again.message : "Choose how to handle the change.";
                                } catch {
                                    return NETWORK;
                                }
                            },
                        });
                    } else if ("changeRequest" in r) {
                        router.push(`/projects/${data.project.id}/changes/${r.changeRequest.id}?raised=1`);
                    } else {
                        setFieldErrors(r.fieldErrors ?? {});
                        if (r.code === "has_items") {
                            const phase = selected;
                            if (phase) setDeletePhase({ id: phase.id, title: phase.title, count: data.items.filter((i) => i.parentId === phase.id).length });
                        } else setNotice({ tone: "error", text: r.message });
                    }
                    router.refresh();
                } catch {
                    setNotice({ tone: "error", text: NETWORK });
                }
            });
        },
        [preview, router, selected, data.items, data.project.id],
    );

    const draftPlan = (choice: DraftChoice & { typical?: boolean }) => {
        if (preview) return setNotice({ tone: "info", text: "This is a preview. Nothing is saved." });
        setDraftOpen(false);
        setAi({ state: "running", last: choice });
        setNotice(null);
        startTransition(async () => {
            try {
                const r = await draftPlanAction(project.id, choice, Boolean(choice.typical));
                if (r.ok) {
                    setAi({ state: "idle" });
                    setNotice({ tone: "success", text: r.message ?? "Plan drafted." });
                } else
                    setAi({
                        state: "failed",
                        message: "message" in r ? r.message : "AI couldn't draft the plan.",
                        code: "code" in r ? r.code : undefined,
                        last: choice,
                    });
                router.refresh();
            } catch {
                setAi({ state: "failed", message: NETWORK, last: choice });
            }
        });
    };

    const save = (id: string, patch: Partial<PlanItem>) => {
        // Progress goes through its own route (M08.01): owner, PM or Admin; Blocked needs a reason, so it opens the item.
        if (patch.status !== undefined) {
            const { status, ...rest } = patch;
            if (status === "blocked") return setSelectedId(id);
            if (preview) return setNotice({ tone: "info", text: "This is a preview. Nothing is saved." });
            startTransition(async () => {
                const r = await updateProgressAction(id, { status, source: data.canApprove ? "pm" : "task" }).catch(() => ({
                    ok: false as const,
                    message: "We couldn't reach Hourswise. Try again.",
                }));
                if (!r.ok) setNotice({ tone: "error", text: r.message });
                else router.refresh();
            });
            if (Object.keys(rest).length === 0) return;
            patch = rest;
        }
        act((d) => updatePlanItemAction(project.id, id, patch, d ?? null));
    };
    const quickAdd = (parentId: string, type: "task" | "milestone" | "deliverable", title: string) => {
        const last = data.items
            .filter((i) => i.parentId === parentId)
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .at(-1);
        act((d) => addPlanItemAction(project.id, { type, parentId, title, afterId: last?.id ?? null }, d ?? null));
    };
    const deleteSelected = () => {
        if (!selected) return;
        const kids = data.items.filter((i) => i.parentId === selected.id).length;
        if (selected.type === "phase" && kids) return setDeletePhase({ id: selected.id, title: selected.title, count: kids });
        act(
            (d) => deletePlanItemAction(project.id, selected.id, null, d ?? null),
            () => setSelectedId(null),
        );
    };
    const showItems = (itemIds: string[]) => {
        setApproveOpen(false);
        setView("list");
        if (itemIds[0]) setSelectedId(itemIds[0]);
    };
    const chooseVersion = (v: string) => {
        const n = Number(v);
        if (!n || n === data.baseline?.version) return setUnderlay(null);
        startTransition(async () => {
            const bars = await versionBarsAction(project.id, n);
            if (bars) setUnderlay({ version: n, bars });
        });
    };

    const hasPlan = planItems.length > 0;
    const showEmpty = data.items.length === 0 && ai.state !== "running" && !pickingPhases;
    const pendingCount = draft?.pending ?? 0;

    const headerActions = (
        <>
            {data.items.length > 0 && (
                <div className="hidden items-center rounded-lg bg-secondary p-0.5 ring-1 ring-secondary md:flex" role="group" aria-label="View">
                    {(
                        [
                            ["gantt", "Gantt", Rows01],
                            ["list", "List", List],
                        ] as const
                    ).map(([v, label, Icon]) => (
                        <button
                            key={v}
                            type="button"
                            onClick={() => setView(v)}
                            aria-pressed={view === v}
                            className={cx(
                                "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition",
                                view === v ? "bg-primary text-primary shadow-xs" : "text-tertiary hover:text-secondary",
                            )}
                        >
                            <Icon className="size-3.5" /> {label}
                        </button>
                    ))}
                </div>
            )}
            {data.canEdit && !draft && ai.state !== "running" && data.aiAvailable && hasPlan && (
                <Button size="sm" color="secondary" iconLeading={Stars02} onClick={() => setDraftOpen(true)}>
                    Draft with AI
                </Button>
            )}
            {data.canApprove && !data.baseline && work.length > 0 && (
                <Button size="sm" iconLeading={CheckCircle} onClick={() => setApproveOpen(true)}>
                    Approve plan
                </Button>
            )}
            {data.baseline && (
                <Link
                    href={`/projects/${project.id}/plan/baselines`}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-secondary ring-1 ring-primary transition ring-inset hover:bg-primary_hover"
                >
                    <ClockRewind className="size-4" /> Baselines
                </Link>
            )}
        </>
    );

    return (
        <>
            <ProjectHeader
                projectId={project.id}
                projectName={project.name}
                active="plan"
                actions={headerActions}
                assistant={!preview}
                archived={data.archived}
            />

            <div className="flex min-h-0 flex-1">
                <div className="flex min-w-0 flex-1 flex-col gap-4 px-4 pt-6 pb-10 lg:px-8">
                    {/* Status line */}
                    <div className="flex hw-rise flex-wrap items-center gap-x-5 gap-y-2">
                        <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">Plan</h1>
                        {data.baseline ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-success-primary px-2.5 py-0.5 text-xs font-medium text-success-primary">
                                <CheckCircle className="size-3.5" /> Baseline v{data.baseline.version}, {fmt(data.baseline.approvedAt.slice(0, 10))}
                                {data.baseline.approvedByName ? ` by ${data.baseline.approvedByName}` : ""}
                            </span>
                        ) : (
                            work.length > 0 && (
                                <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary ring-1 ring-secondary">
                                    Not approved yet
                                </span>
                            )
                        )}
                        {draft && (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-primary px-2.5 py-0.5 text-xs font-medium text-brand-secondary">
                                <Stars02 className="size-3.5" /> AI draft to review
                            </span>
                        )}
                        {work.length > 0 && (
                            <span className="text-sm text-tertiary">
                                {fmt(data.span.start)} to {fmt(data.span.end)}
                                {project.endDate && data.span.end && data.span.end > project.endDate && (
                                    <span className="ml-2 font-medium text-warning-primary">Ends after the project end date ({fmt(project.endDate)})</span>
                                )}
                            </span>
                        )}
                        {pending && ai.state !== "running" && (
                            <span className="inline-flex items-center gap-1.5 text-sm text-tertiary" role="status" aria-live="polite" data-saving>
                                <span className="size-3 animate-spin rounded-full border-[1.5px] border-secondary border-t-fg-brand-primary" /> Saving
                            </span>
                        )}
                        {!data.canEdit && <span className="text-sm text-tertiary">You can view this plan. The project's PM edits it.</span>}
                    </div>

                    {notice && <FormAlert tone={notice.tone}>{notice.text}</FormAlert>}

                    {/* Flagged: dependents start too early (M07.02) */}
                    {data.flagged.length > 0 && data.canEdit && !clientView && (
                        <FormAlert
                            tone="info"
                            title={`${data.flagged.length} item${data.flagged.length > 1 ? "s start" : " starts"} before the work ${data.flagged.length > 1 ? "they wait" : "it waits"} on is finished`}
                            action={
                                <Button
                                    size="sm"
                                    color="secondary"
                                    isLoading={pending}
                                    onClick={() => act((d) => shiftDependentsAction(project.id, null, d ?? null))}
                                >
                                    Shift dependents
                                </Button>
                            }
                        >
                            They're marked with a warning sign. Shift dependents moves them, and what waits on them, later by the same working days. Nothing
                            moves until you choose.
                        </FormAlert>
                    )}

                    {/* AI draft review (M07.05.S2) */}
                    {draft && ai.state !== "running" && !clientView && (
                        <div className="flex hw-rise flex-col gap-4 rounded-xl bg-brand-primary/40 p-5 ring-1 ring-brand-200 ring-inset" data-draft-review>
                            <div className="flex flex-wrap items-start gap-4">
                                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg hw-gradient text-white shadow-sm">
                                    <Stars02 className="size-5" />
                                </span>
                                <div className="min-w-0 flex-1">
                                    <p className="font-display text-md font-semibold text-primary">Review the AI draft</p>
                                    <p className="mt-0.5 text-sm text-secondary">
                                        {pendingCount} suggested item{pendingCount === 1 ? "" : "s"}, shown dashed
                                        {hasPlan && draft.mode === "add" ? " beside your plan" : ""}. Keep, edit or remove each one, or a whole phase.
                                        {draft.mode === "replace" && " Finishing replaces your current plan with what you keep."}
                                    </p>
                                    {draft.warnings.map((w) => (
                                        <p key={w} className="mt-1 flex items-center gap-1.5 text-sm font-medium text-warning-primary">
                                            <AlertTriangle className="size-4" /> {w}
                                        </p>
                                    ))}
                                    {draft.partial.length > 0 && (
                                        <p className="mt-1 text-sm text-warning-primary">
                                            <span className="font-semibold">Partial draft.</span> {draft.partial.join(" ")}
                                        </p>
                                    )}
                                </div>
                                {data.canEdit && (
                                    <div className="flex shrink-0 flex-wrap gap-2">
                                        <Button size="sm" color="tertiary" onClick={() => act(() => discardDraftAction(project.id))}>
                                            Discard draft
                                        </Button>
                                        <Button size="sm" color="secondary" onClick={() => act(() => keepAllDraftAction(project.id))}>
                                            Keep all
                                        </Button>
                                        <Button
                                            size="sm"
                                            iconLeading={CheckCircle}
                                            onClick={() => startTransition(async () => setFinish(await reviewCountsAction(project.id)))}
                                        >
                                            Finish review
                                        </Button>
                                    </div>
                                )}
                            </div>
                            {draft.assumptions.length > 0 && (
                                <div className="border-t border-brand-200/70 pt-3 sm:pl-14">
                                    <p className="text-xs font-semibold tracking-wide text-brand-secondary uppercase">What AI assumed</p>
                                    <ul className="mt-2 flex flex-col gap-1.5">
                                        {draft.assumptions.map((a, n) => {
                                            const state = draft.assumptionStates[String(n)];
                                            const depending = data.items.filter((i) => i.review === "pending" && i.assumptionRefs.includes(n)).length;
                                            return (
                                                <li key={a} className="flex flex-wrap items-center gap-2 text-sm text-secondary">
                                                    <span
                                                        className={cx(
                                                            "size-1.5 shrink-0 rounded-full",
                                                            state === "wrong"
                                                                ? "bg-error-solid"
                                                                : state === "accepted"
                                                                  ? "bg-success-solid"
                                                                  : "bg-warning-solid",
                                                        )}
                                                    />
                                                    <span className={cx("min-w-0 flex-1", state === "wrong" && "line-through")}>{a}</span>
                                                    {state === "wrong" && depending > 0 && (
                                                        <span className="text-xs font-medium text-error-primary">
                                                            {depending} item{depending > 1 ? "s depend" : " depends"} on this. Check them.
                                                        </span>
                                                    )}
                                                    {data.canEdit &&
                                                        (["accepted", "wrong"] as const).map((s) => (
                                                            <button
                                                                key={s}
                                                                type="button"
                                                                aria-pressed={state === s}
                                                                onClick={() => act(() => markAssumptionAction(project.id, n, state === s ? null : s))}
                                                                className={cx(
                                                                    "rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset",
                                                                    state === s
                                                                        ? s === "accepted"
                                                                            ? "ring-success-200 bg-success-primary text-success-primary"
                                                                            : "ring-error-200 bg-error-primary text-error-primary"
                                                                        : "text-tertiary ring-secondary hover:bg-primary_hover",
                                                                )}
                                                            >
                                                                {s === "accepted" ? "Accept" : "Wrong"}
                                                            </button>
                                                        ))}
                                                </li>
                                            );
                                        })}
                                    </ul>
                                </div>
                            )}
                        </div>
                    )}

                    {ai.state === "running" && (
                        <div className="flex hw-rise items-center gap-5 rounded-xl border border-secondary p-5" role="status" aria-live="polite">
                            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl hw-gradient text-white shadow-md">
                                <Stars02 className="size-5 animate-pulse" />
                            </span>
                            <div className="flex-1">
                                <p className="font-display text-md font-semibold text-primary">Drafting your plan</p>
                                <p className="text-sm text-tertiary">
                                    {AI_STEPS[aiStep]}. Most plans take under a minute and a half. Your current plan is untouched.
                                </p>
                                <div className="mt-3 h-1 overflow-hidden rounded-full bg-secondary">
                                    <span
                                        className="block h-full rounded-full hw-gradient transition-all duration-1000"
                                        style={{ width: `${((aiStep + 1) / (AI_STEPS.length + 1)) * 100}%` }}
                                    />
                                </div>
                            </div>
                        </div>
                    )}
                    {ai.state === "failed" &&
                        ai.message &&
                        (ai.code === "not_project" ? (
                            <FormAlert
                                tone="info"
                                title="These documents don't describe a project"
                                action={
                                    <div className="flex gap-2">
                                        <Button size="sm" color="secondary" onClick={() => (setAi({ state: "idle" }), !hasPlan && setPickingPhases(true))}>
                                            Plan manually
                                        </Button>
                                        <Button
                                            size="sm"
                                            iconLeading={Stars02}
                                            onClick={() =>
                                                draftPlan({
                                                    ...(ai.last ?? {
                                                        documentIds: null,
                                                        startDate: project.startDate ?? new Date().toISOString().slice(0, 10),
                                                        detail: "tasks",
                                                        mode: "add",
                                                    }),
                                                    documentIds: null,
                                                    typical: true,
                                                })
                                            }
                                        >
                                            Start from a typical plan
                                        </Button>
                                    </div>
                                }
                            >
                                No plan was drafted. Start from a typical plan for this kind of project, or plan manually.
                            </FormAlert>
                        ) : (
                            <AIUnavailableNotice
                                title="AI couldn't draft the plan"
                                message={ai.message}
                                onRetry={data.aiAvailable && ai.last ? () => draftPlan(ai.last!) : undefined}
                                manualAction={
                                    <Button size="sm" color="secondary" onClick={() => (setAi({ state: "idle" }), !hasPlan && setPickingPhases(true))}>
                                        Plan manually
                                    </Button>
                                }
                            />
                        ))}

                    {/* Empty plan: two ways in */}
                    {showEmpty && (
                        <div className="grid hw-rise grid-cols-1 gap-5 lg:grid-cols-2" data-plan-empty>
                            <div className="flex flex-col gap-5 rounded-xl border border-secondary p-6">
                                <span
                                    className={cx(
                                        "flex size-11 items-center justify-center rounded-xl shadow-sm",
                                        data.aiAvailable ? "hw-gradient text-white" : "bg-secondary text-fg-quaternary",
                                    )}
                                >
                                    <Stars02 className="size-5" />
                                </span>
                                <div>
                                    <h2 className="font-display text-lg font-semibold text-primary">Draft the plan with AI</h2>
                                    <p className="mt-1 text-sm text-tertiary">
                                        {!data.aiAvailable
                                            ? aiOffMessage(data.aiOffReason, isAdmin)
                                            : data.sources.some((s) => s.outcome === "read")
                                              ? "From what Hourswise already understood in your documents. You keep, edit or remove each item before it joins the plan."
                                              : "No documents have been read yet, so AI suggests a typical plan to start from. Every item is marked Suggested."}
                                    </p>
                                </div>
                                {data.aiAvailable && data.canEdit && (
                                    <div className="mt-auto">
                                        <Button
                                            size="md"
                                            iconLeading={Stars02}
                                            onClick={() => setDraftOpen(true)}
                                            className="border-0 hw-gradient ring-0 hover:opacity-95"
                                        >
                                            Draft a plan
                                        </Button>
                                    </div>
                                )}
                            </div>
                            <div className="flex flex-col gap-5 rounded-xl border border-secondary p-6">
                                <span className="flex size-11 items-center justify-center rounded-xl bg-secondary text-fg-tertiary ring-1 ring-secondary ring-inset">
                                    <LayersThree01 className="size-5" />
                                </span>
                                <div>
                                    <h2 className="font-display text-lg font-semibold text-primary">Plan it yourself</h2>
                                    <p className="mt-1 text-sm text-tertiary">
                                        Pick the phases, then type the work inside each, pressing Enter after each item. A complete plan, no AI needed.
                                    </p>
                                </div>
                                {data.canEdit && (
                                    <div className="mt-auto">
                                        <Button size="md" color="secondary" iconLeading={Plus} onClick={() => setPickingPhases(true)}>
                                            Start with phases
                                        </Button>
                                    </div>
                                )}
                                {!data.canEdit && <p className="mt-auto text-sm text-tertiary">The project's PM builds the plan. It will appear here.</p>}
                            </div>
                        </div>
                    )}
                    {pickingPhases && data.items.length === 0 && (
                        <PhasePicker
                            busy={pending}
                            onCancel={() => setPickingPhases(false)}
                            onCreate={(titles) =>
                                act(
                                    () => addPhasesAction(project.id, titles),
                                    () => (setPickingPhases(false), setAdding(null)),
                                )
                            }
                        />
                    )}

                    {/* The plan */}
                    {data.items.length > 0 && (
                        <>
                            <div className="flex flex-wrap items-center gap-2">
                                {view === "gantt" && (
                                    <div className="flex items-center rounded-lg bg-secondary p-0.5 ring-1 ring-secondary" role="group" aria-label="Zoom">
                                        {(["day", "week", "month"] as Zoom[]).map((z) => (
                                            <button
                                                key={z}
                                                type="button"
                                                onClick={() => setZoom(z)}
                                                aria-pressed={zoom === z}
                                                className={cx(
                                                    "rounded-md px-2.5 py-1 text-xs font-semibold capitalize transition",
                                                    zoom === z ? "bg-primary text-primary shadow-xs" : "text-tertiary hover:text-secondary",
                                                )}
                                            >
                                                {z}
                                            </button>
                                        ))}
                                    </div>
                                )}
                                <Toggle on={clientView} onChange={(v) => (setClientView(v), setSelectedId(null))} icon={Eye} label="Client view" />
                                {view === "gantt" && (
                                    <Toggle
                                        on={showCritical}
                                        onChange={setShowCritical}
                                        icon={Route}
                                        label={`Critical path${critical.size ? ` (${critical.size})` : ""}`}
                                    />
                                )}
                                {view === "gantt" && data.versions.length > 1 && (
                                    <label className="flex items-center gap-1.5 text-xs font-semibold text-tertiary">
                                        Show under the plan
                                        <select
                                            aria-label="Baseline version shown under the plan"
                                            value={underlay?.version ?? data.baseline?.version ?? ""}
                                            onChange={(e) => chooseVersion(e.target.value)}
                                            className="h-8 rounded-lg bg-primary px-2 text-xs text-secondary ring-1 ring-secondary outline-none ring-inset"
                                        >
                                            {data.versions.map((v) => (
                                                <option key={v.version} value={v.version}>
                                                    Baseline v{v.version}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                )}
                                {clientView && (
                                    <span className="text-sm text-tertiary">
                                        Showing only what client users see: phases, milestones, deliverables and anything marked client visible.
                                    </span>
                                )}
                            </div>
                            {view === "gantt" ? (
                                <Gantt
                                    items={ganttItems}
                                    dependencies={dependencies}
                                    phaseSpans={data.phaseSpans}
                                    critical={critical}
                                    showCritical={showCritical}
                                    flagged={clientView ? new Set() : flagged}
                                    workingDays={data.workingDays}
                                    holidays={data.holidays}
                                    projectStart={project.startDate}
                                    projectEnd={project.endDate}
                                    zoom={zoom}
                                    baselineBars={clientView ? null : baselineBars}
                                    baselineLabel={`Baseline v${underlay?.version ?? data.baseline?.version ?? 1}`}
                                    selectedId={selectedId}
                                    readOnly={readOnly}
                                    decisions={decisions}
                                    onDecide={data.canEdit && draft ? (itemIds, d) => act(() => decideDraftAction(project.id, itemIds, d)) : undefined}
                                    onSelect={setSelectedId}
                                    onChangeDates={(id, startDate, endDate) => save(id, { startDate, endDate })}
                                    onLink={(pred, succ) => act(() => addDependencyAction(project.id, pred, succ))}
                                    onMove={(id, parentId, index) => act(() => movePlanItemAction(project.id, id, parentId, index))}
                                    onQuickAdd={quickAdd}
                                    onAddPhase={(title) => act((d) => addPlanItemAction(project.id, { type: "phase", parentId: null, title }, d ?? null))}
                                    adding={adding}
                                    onAddingChange={setAdding}
                                />
                            ) : (
                                <ListView
                                    items={items}
                                    owners={data.owners}
                                    flagged={clientView ? new Set() : flagged}
                                    selectedId={selectedId}
                                    readOnly={readOnly}
                                    decisions={decisions}
                                    onSelect={setSelectedId}
                                    onSave={save}
                                    onReassign={data.assignees?.length ? setReassigning : undefined}
                                />
                            )}
                            <p className="text-xs text-quaternary">
                                {data.baseline && view === "gantt" && !clientView ? "The thin grey line under each bar is the baseline. " : ""}
                                {!readOnly && view === "gantt"
                                    ? "Drag bars to change dates, the dot at a bar's end onto another bar to link them, and a row's handle to reorder. Focus a bar and use the arrow keys; Alt and Up or Down moves a row."
                                    : ""}
                            </p>
                        </>
                    )}
                </div>

                {selected && (
                    <div className="fixed inset-0 z-40 flex justify-end bg-black/20 lg:static lg:z-auto lg:bg-transparent">
                        <ItemPanel
                            key={selected.id}
                            projectId={project.id}
                            item={selected}
                            allItems={data.items}
                            dependencies={data.dependencies}
                            owners={data.owners}
                            requirements={data.requirements}
                            workingDays={data.workingDays}
                            holidays={data.holidays}
                            projectStart={project.startDate}
                            projectEnd={project.endDate}
                            isCritical={critical.has(selected.id)}
                            flagged={flagged.has(selected.id)}
                            slack={data.slack[selected.id]}
                            readOnly={readOnly}
                            canUpdateProgress={
                                !data.archived && !preview && selected.review === null && (data.canApprove || (!!data.me && selected.ownerId === data.me))
                            }
                            stale={data.stale?.[selected.id] ?? null}
                            evidence={data.evidence?.[selected.id] ?? null}
                            canNudge={!data.archived && !preview && data.canApprove}
                            onReassign={data.assignees?.length ? () => setReassigning([selected.id]) : undefined}
                            fieldErrors={fieldErrors}
                            onClose={() => (setSelectedId(null), setFieldErrors({}))}
                            onSave={(patch) => save(selected.id, patch)}
                            onDelete={deleteSelected}
                            onAddDependency={(pred, lag) => act(() => addDependencyAction(project.id, pred, selected.id, lag))}
                            onSetLag={(pred, lag) => act(() => setLagAction(project.id, pred, selected.id, lag))}
                            onRemoveDependency={(pred) => act(() => removeDependencyAction(project.id, pred, selected.id))}
                            onShift={() => act((d) => shiftDependentsAction(project.id, null, d ?? null))}
                        />
                    </div>
                )}
            </div>
            {reassigning && (
                <ReassignDialog
                    open
                    projectId={project.id}
                    items={data.items.filter((i) => reassigning.includes(i.id)).map((i) => ({ id: i.id, title: i.title, ownerId: i.ownerId }))}
                    assignees={data.assignees ?? []}
                    preview={preview}
                    onClose={() => setReassigning(null)}
                    onDone={(m) => (setReassigning(null), setNotice({ tone: "success", text: m }))}
                />
            )}

            <DecisionDialog pending={decision} clientPeople={data.clientPeople} projectKind={project.kind} onClose={() => setDecision(null)} />
            <DraftDialog
                open={draftOpen}
                sources={data.sources}
                projectStart={project.startDate}
                hasPlan={hasPlan}
                busy={false}
                onClose={() => setDraftOpen(false)}
                onDraft={draftPlan}
            />
            <ApproveDialog
                open={approveOpen}
                mustFix={data.check.mustFix}
                outstanding={data.check.outstanding}
                itemCount={work.length}
                span={`${fmt(data.span.start)} to ${fmt(data.span.end)}`}
                busy={pending}
                onClose={() => setApproveOpen(false)}
                onShow={showItems}
                onApprove={() =>
                    act(
                        () => approvePlanAction(project.id),
                        (r) => (setApproveOpen(false), router.push(`/projects/${project.id}?approved=${r.version ?? 1}`)),
                    )
                }
            />
            <DeletePhaseDialog
                phase={deletePhase}
                others={data.items
                    .filter((i) => i.type === "phase" && i.id !== deletePhase?.id && i.review === null)
                    .map((i) => ({ id: i.id, title: i.title }))}
                onClose={() => setDeletePhase(null)}
                onChoose={(choice) => {
                    const id = deletePhase!.id;
                    setDeletePhase(null);
                    act(
                        (d) => deletePlanItemAction(project.id, id, choice, d ?? null),
                        () => setSelectedId(null),
                    );
                }}
            />
            <FinishReviewDialog
                counts={finish}
                busy={pending}
                onClose={() => setFinish(null)}
                onFinish={() =>
                    act(
                        (d) => finishReviewAction(project.id, d ?? null),
                        () => setFinish(null),
                    )
                }
            />
        </>
    );
};
