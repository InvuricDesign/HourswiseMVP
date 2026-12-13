"use client";

import { useMemo, useState, useTransition } from "react";
import { AlertOctagon, Paperclip, Plus } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { attachToDefectAction, defectFileLinkAction, moveDefectAction, reportDefectAction, updateDefectAction } from "@/app/(app)/quality-actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { PageTitle } from "@/components/hourswise/page-title";
import { Sheet } from "@/components/hourswise/people/people-kit";
import { GhostTable, PreviewEmptyState } from "@/components/hourswise/previews";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { DemosTab } from "@/components/hourswise/quality/demos-tab";
import { Card, DefectStatusPill, Label, SeverityPill, area, day, field, select, unreachable } from "@/components/hourswise/quality/quality-kit";
import { TestsTab } from "@/components/hourswise/quality/tests-tab";
import { SegmentedLinks } from "@/components/hourswise/segmented-links";
import {
    DEFECT_STATUS_LABELS,
    type DefectStatus,
    SEVERITIES,
    SEVERITY_LABELS,
    type Severity,
    defectCode,
    defectCounts,
    isOpenDefect,
    needsReason,
} from "@/server/domain/quality";
import type { QualityView } from "@/server/services/quality-service";

export type QualityTab = "defects" | "tests" | "demos";
type Defect = QualityView["defects"][number];
type Notice = { tone: "success" | "error"; text: string } | null;

/**
 * Quality (Spec D M16): Defects, Test plans (with evidence and UAT sign off) and Demos for one project.
 * `preview` is the design gallery: nothing is sent.
 */
export const QualityScreen = ({
    projectId,
    projectName,
    archived,
    view,
    tab,
    initialDefect = null,
    preview = false,
}: {
    projectId: string;
    projectName: string;
    archived: boolean;
    view: QualityView;
    tab: QualityTab;
    initialDefect?: string | null;
    preview?: boolean;
}) => {
    const [notice, setNotice] = useState<Notice>(null);
    const [creating, setCreating] = useState<Partial<Defect> | null>(null);
    const [openId, setOpenId] = useState<string | null>(initialDefect);
    const base = preview ? "/dev/shell?section=quality" : `/projects/${projectId}/quality?`;
    const href = (t: QualityTab) => (preview ? `/dev/shell?section=${t === "defects" ? "quality" : `quality-${t}`}` : `${base}tab=${t}`);
    const counts = defectCounts(view.defects);

    return (
        <>
            <ProjectHeader
                projectId={projectId}
                projectName={projectName}
                active="quality"
                assistant={!preview}
                archived={archived}
                actions={
                    view.canWork && tab === "defects" ? (
                        <Button size="sm" iconLeading={Plus} onClick={() => setCreating({ severity: "medium" })}>
                            New defect
                        </Button>
                    ) : undefined
                }
            />
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-8 pb-16 lg:px-8">
                <div className="flex hw-rise flex-wrap items-end justify-between gap-3">
                    <div>
                        <PageTitle>Quality</PageTitle>
                        <p className="text-md text-tertiary">Defects, testing, evidence and the client&apos;s sign off, so done means proven done.</p>
                    </div>
                    <SegmentedLinks
                        label="Quality tabs"
                        active={tab}
                        items={[
                            { id: "defects", label: "Defects", href: href("defects"), count: counts.open },
                            { id: "tests", label: "Test plans", href: href("tests") },
                            { id: "demos", label: "Demos", href: href("demos"), count: view.demos.length },
                        ]}
                    />
                </div>
                {notice && <FormAlert tone={notice.tone}>{notice.text}</FormAlert>}

                {tab === "defects" && <DefectsTab view={view} onNew={() => setCreating({ severity: "medium" })} onOpen={setOpenId} preview={preview} />}
                {tab === "tests" && <TestsTab projectId={projectId} view={view} preview={preview} onNotice={setNotice} />}
                {tab === "demos" && <DemosTab projectId={projectId} view={view} preview={preview} onNotice={setNotice} />}
            </div>

            {creating && (
                <DefectForm
                    projectId={projectId}
                    view={view}
                    initial={creating}
                    preview={preview}
                    onClose={() => setCreating(null)}
                    onDone={(text) => (setCreating(null), setNotice({ tone: "success", text }))}
                />
            )}
            {openId && view.defects.some((d) => d.id === openId) && (
                <DefectSheet
                    projectId={projectId}
                    view={view}
                    defect={view.defects.find((d) => d.id === openId)!}
                    preview={preview}
                    onClose={() => setOpenId(null)}
                    onNotice={setNotice}
                />
            )}
        </>
    );
};

/* ------------------------------ The list ------------------------------ */

const DefectsTab = ({ view, onNew, onOpen, preview }: { view: QualityView; onNew: () => void; onOpen: (id: string) => void; preview: boolean }) => {
    const [filters, setFilters] = useState({ item: "all", owner: "all", severity: "all", state: "open" });
    const counts = defectCounts(view.defects);
    const list = useMemo(
        () =>
            view.defects.filter(
                (d) =>
                    (filters.item === "all" || d.planItemId === filters.item) &&
                    (filters.owner === "all" || d.ownerId === filters.owner || (filters.owner === "none" && !d.ownerId)) &&
                    (filters.severity === "all" || d.severity === filters.severity) &&
                    (filters.state === "all" || (filters.state === "open" ? isOpenDefect(d.status) : d.status === filters.state)),
            ),
        [view.defects, filters],
    );

    if (!view.defects.length)
        return (
            <PreviewEmptyState
                icon={AlertOctagon}
                title="No defects yet"
                description="Anything found in testing lives here with an owner, a severity and a status until it is closed. Clients can report them from demos and sign off."
                actions={
                    view.canWork ? (
                        <Button iconLeading={Plus} onClick={onNew}>
                            Log the first defect
                        </Button>
                    ) : undefined
                }
                preview={<GhostTable rows={6} />}
            />
        );

    const items = view.items.filter((i) => view.defects.some((d) => d.planItemId === i.id));
    return (
        <div className="flex flex-col gap-4">
            <div className="grid hw-rise grid-cols-2 gap-3 sm:grid-cols-5" style={{ animationDelay: "60ms" }}>
                {SEVERITIES.map((s) => (
                    <button
                        key={s}
                        type="button"
                        onClick={() => setFilters((f) => ({ ...f, severity: f.severity === s ? "all" : s, state: "open" }))}
                        className="flex flex-col rounded-xl border border-secondary bg-primary px-4 py-3 text-left transition hover:bg-primary_hover aria-pressed:ring-2 aria-pressed:ring-brand"
                        aria-pressed={filters.severity === s}
                    >
                        <span className="text-xs font-medium text-tertiary">{SEVERITY_LABELS[s]} open</span>
                        <span className="font-display text-xl font-semibold text-primary">{counts.bySeverity[s]}</span>
                    </button>
                ))}
                <button
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, state: f.state === "new" ? "open" : "new" }))}
                    className="flex flex-col rounded-xl border border-secondary bg-primary px-4 py-3 text-left transition hover:bg-primary_hover aria-pressed:ring-2 aria-pressed:ring-brand"
                    aria-pressed={filters.state === "new"}
                >
                    <span className="text-xs font-medium text-tertiary">New from client</span>
                    <span className="font-display text-xl font-semibold text-primary">{counts.byStatus.new}</span>
                </button>
            </div>
            <div className="flex flex-wrap gap-2">
                <select className={select} aria-label="Deliverable" value={filters.item} onChange={(e) => setFilters({ ...filters, item: e.target.value })}>
                    <option value="all">All deliverables</option>
                    {items.map((i) => (
                        <option key={i.id} value={i.id}>
                            {i.title}
                        </option>
                    ))}
                </select>
                <select className={select} aria-label="Owner" value={filters.owner} onChange={(e) => setFilters({ ...filters, owner: e.target.value })}>
                    <option value="all">Any owner</option>
                    <option value="none">No owner</option>
                    {view.members.map((m) => (
                        <option key={m.userId} value={m.userId}>
                            {m.name}
                        </option>
                    ))}
                </select>
                <select className={select} aria-label="Status" value={filters.state} onChange={(e) => setFilters({ ...filters, state: e.target.value })}>
                    <option value="open">Still open</option>
                    <option value="all">All statuses</option>
                    {(Object.keys(DEFECT_STATUS_LABELS) as DefectStatus[]).map((s) => (
                        <option key={s} value={s}>
                            {DEFECT_STATUS_LABELS[s]} ({counts.byStatus[s]})
                        </option>
                    ))}
                </select>
            </div>
            <Card className="p-0">
                {list.length === 0 ? (
                    <p className="px-5 py-8 text-center text-sm text-tertiary">No defects match these filters.</p>
                ) : (
                    <ul className="divide-y divide-secondary" aria-label="Defects">
                        {list.map((d) => (
                            <li key={d.id}>
                                <button
                                    type="button"
                                    onClick={() => onOpen(d.id)}
                                    className="flex w-full flex-wrap items-center gap-3 px-5 py-3 text-left transition hover:bg-primary_hover"
                                >
                                    <span className="w-14 text-xs font-semibold text-quaternary">{defectCode(d.number)}</span>
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-sm font-semibold text-primary">{d.title}</span>
                                        <span className="block truncate text-xs text-tertiary">
                                            {[
                                                d.itemTitle,
                                                d.ownerName ? `Owner ${d.ownerName}` : "No owner",
                                                d.fromClient ? `From client: ${d.reporterName}` : null,
                                            ]
                                                .filter(Boolean)
                                                .join(" · ")}
                                        </span>
                                    </span>
                                    <SeverityPill severity={d.severity} />
                                    <DefectStatusPill status={d.status} />
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </Card>
        </div>
    );
};

/* ------------------------------ New and edit ------------------------------ */

const DefectForm = ({
    projectId,
    view,
    initial,
    preview,
    onClose,
    onDone,
    editId,
}: {
    projectId: string;
    view: QualityView;
    initial: Partial<Defect>;
    preview: boolean;
    onClose: () => void;
    onDone: (text: string) => void;
    editId?: string;
}) => {
    const router = useRouter();
    const [busy, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const [d, setD] = useState({
        title: initial.title ?? "",
        steps: initial.steps ?? "",
        expected: initial.expected ?? "",
        actual: initial.actual ?? "",
        severity: (initial.severity ?? "medium") as Severity,
        planItemId: initial.planItemId ?? "",
        requirementId: initial.requirementId ?? "",
        ownerId: initial.ownerId ?? "",
    });
    const save = () =>
        start(async () => {
            if (preview) return onDone("Preview only: nothing was saved.");
            const input = {
                ...d,
                planItemId: d.planItemId || null,
                requirementId: d.requirementId || null,
                ownerId: d.ownerId || null,
                steps: d.steps || null,
                expected: d.expected || null,
                actual: d.actual || null,
            };
            const r = await (editId ? updateDefectAction(editId, input) : reportDefectAction(projectId, input)).catch(() => unreachable);
            if (!r.ok) return setError(r.message);
            router.refresh();
            onDone(r.message ?? "Saved.");
        });
    return (
        <Sheet
            open
            onClose={onClose}
            title={editId ? "Edit defect" : "New defect"}
            description="Say what you did, what you expected and what happened, so it can be reproduced."
            width="max-w-2xl"
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button isLoading={busy} onClick={save}>
                        {editId ? "Save" : "Log defect"}
                    </Button>
                </>
            }
        >
            {error && <FormAlert tone="error">{error}</FormAlert>}
            <label className="flex flex-col gap-1.5">
                <Label>Title</Label>
                <input className={field} value={d.title} maxLength={200} onChange={(e) => setD({ ...d, title: e.target.value })} autoFocus />
            </label>
            <label className="flex flex-col gap-1.5">
                <Label>Steps to reproduce</Label>
                <textarea className={area} rows={4} value={d.steps} onChange={(e) => setD({ ...d, steps: e.target.value })} />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5">
                    <Label>Expected result</Label>
                    <textarea className={area} rows={3} value={d.expected} onChange={(e) => setD({ ...d, expected: e.target.value })} />
                </label>
                <label className="flex flex-col gap-1.5">
                    <Label>Actual result</Label>
                    <textarea className={area} rows={3} value={d.actual} onChange={(e) => setD({ ...d, actual: e.target.value })} />
                </label>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5">
                    <Label>Severity</Label>
                    <select className={field} value={d.severity} onChange={(e) => setD({ ...d, severity: e.target.value as Severity })}>
                        {SEVERITIES.map((s) => (
                            <option key={s} value={s}>
                                {SEVERITY_LABELS[s]}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="flex flex-col gap-1.5">
                    <Label>Owner</Label>
                    <select className={field} value={d.ownerId} onChange={(e) => setD({ ...d, ownerId: e.target.value })}>
                        <option value="">No owner yet</option>
                        {view.members.map((m) => (
                            <option key={m.userId} value={m.userId}>
                                {m.name}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="flex flex-col gap-1.5">
                    <Label>Deliverable or task</Label>
                    <select className={field} value={d.planItemId} onChange={(e) => setD({ ...d, planItemId: e.target.value })}>
                        <option value="">Not linked</option>
                        {view.items.map((i) => (
                            <option key={i.id} value={i.id}>
                                {i.title}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="flex flex-col gap-1.5">
                    <Label>Requirement</Label>
                    <select className={field} value={d.requirementId} onChange={(e) => setD({ ...d, requirementId: e.target.value })}>
                        <option value="">Not linked</option>
                        {view.requirements.map((r) => (
                            <option key={r.id} value={r.id}>
                                {r.code}: {r.statement.slice(0, 80)}
                            </option>
                        ))}
                    </select>
                </label>
            </div>
            {!editId && <p className="text-xs text-quaternary">Add screenshots or files after you log it.</p>}
        </Sheet>
    );
};

/* ------------------------------ One defect ------------------------------ */

const DefectSheet = ({
    projectId,
    view,
    defect: d,
    preview,
    onClose,
    onNotice,
}: {
    projectId: string;
    view: QualityView;
    defect: Defect;
    preview: boolean;
    onClose: () => void;
    onNotice: (n: Notice) => void;
}) => {
    const router = useRouter();
    const [busy, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const [reasonFor, setReasonFor] = useState<DefectStatus | null>(null);
    const [reason, setReason] = useState("");
    const [editing, setEditing] = useState(false);

    const move = (to: DefectStatus) =>
        start(async () => {
            if (needsReason(to) && !reason.trim()) return setReasonFor(to);
            const r = await moveDefectAction(projectId, d.id, to, needsReason(to) ? reason : null).catch(() => unreachable);
            if (!r.ok) return setError(r.message);
            setReasonFor(null);
            setReason("");
            onNotice({ tone: "success", text: `${defectCode(d.number)} is now ${DEFECT_STATUS_LABELS[to]}.` });
            router.refresh();
        });
    const attach = (file: File | undefined) =>
        file &&
        start(async () => {
            const form = new FormData();
            form.set("file", file);
            const r = await attachToDefectAction(d.id, form).catch(() => unreachable);
            if (!r.ok) return setError(r.message);
            router.refresh();
        });
    const open = (path: string) =>
        start(async () => {
            const r = await defectFileLinkAction(d.id, path).catch(() => unreachable);
            if (!r.ok) return setError(r.message);
            window.open(r.url, "_blank", "noopener");
        });

    if (editing)
        return (
            <DefectForm
                projectId={projectId}
                view={view}
                initial={d}
                editId={d.id}
                preview={preview}
                onClose={() => setEditing(false)}
                onDone={(text) => (setEditing(false), onNotice({ tone: "success", text }))}
            />
        );

    const ACTION_WORDS: Partial<Record<DefectStatus, string>> = {
        open: d.status === "new" ? "Accept" : "Reopen",
        declined: "Decline",
        in_progress: "Start work",
        fixed: "Mark fixed",
        verified: "Mark verified",
        closed: "Close",
        wont_fix: "Won't fix",
    };
    return (
        <Sheet
            open
            onClose={onClose}
            title={`${defectCode(d.number)} ${d.title}`}
            description={
                <span className="flex flex-wrap items-center gap-2">
                    <SeverityPill severity={d.severity} />
                    <DefectStatusPill status={d.status} />
                    <span>
                        Reported by {d.reporterName ?? "someone"}
                        {d.fromClient ? " (client)" : ""} on {day(d.createdAt)}
                    </span>
                </span>
            }
            width="max-w-2xl"
            actions={
                <>
                    {view.canWork && !d.fromClient && (
                        <Button color="secondary" onClick={() => setEditing(true)}>
                            Edit
                        </Button>
                    )}
                    <Button color="secondary" onClick={onClose}>
                        Close
                    </Button>
                </>
            }
        >
            {error && <FormAlert tone="error">{error}</FormAlert>}
            {d.status === "new" && (
                <FormAlert tone="info">The client reported this. Accept it to work on it, or decline it with a reason they will see.</FormAlert>
            )}
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
                {[
                    ["Deliverable or task", d.itemTitle ?? "Not linked"],
                    ["Owner", d.ownerName ?? "No owner yet"],
                    ["Steps to reproduce", d.steps],
                    ["Expected result", d.expected],
                    ["Actual result", d.actual],
                    [d.status === "declined" ? "Why it was declined" : "Why it won't be fixed", d.statusReason],
                ]
                    .filter(([, v]) => v)
                    .map(([k, v]) => (
                        <div key={k} className="flex flex-col gap-0.5">
                            <dt className="text-xs font-medium text-tertiary">{k}</dt>
                            <dd className="whitespace-pre-wrap text-secondary">{v}</dd>
                        </div>
                    ))}
            </dl>
            <div className="flex flex-col gap-2">
                <span className="text-xs font-medium text-tertiary">Attachments</span>
                {d.attachments.length === 0 && <span className="text-sm text-quaternary">None yet.</span>}
                {d.attachments.map((a) => (
                    <button
                        key={a.path}
                        type="button"
                        onClick={() => open(a.path)}
                        className="inline-flex items-center gap-1.5 text-left text-sm font-semibold text-brand-secondary hover:underline"
                    >
                        <Paperclip className="size-4" /> {a.fileName}
                    </button>
                ))}
                {view.canWork && !preview && (
                    <label className="w-fit cursor-pointer text-sm font-semibold text-tertiary hover:text-secondary">
                        Attach a file
                        <input type="file" className="sr-only" onChange={(e) => attach(e.target.files?.[0])} />
                    </label>
                )}
            </div>
            {reasonFor && (
                <label className="flex flex-col gap-1.5">
                    <Label hint={d.fromClient ? "The client will see this." : undefined}>Why?</Label>
                    <textarea className={area} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
                </label>
            )}
            {d.moves.length > 0 && !preview && (
                <div className="flex flex-wrap gap-2 border-t border-secondary pt-4">
                    {d.moves.map((m) => (
                        <Button
                            key={m}
                            size="sm"
                            color={m === "declined" || m === "wont_fix" ? "secondary-destructive" : m === d.moves[0] ? "primary" : "secondary"}
                            isDisabled={busy}
                            onClick={() => move(m)}
                        >
                            {reasonFor === m ? `Confirm: ${ACTION_WORDS[m]}` : ACTION_WORDS[m]}
                        </Button>
                    ))}
                </div>
            )}
        </Sheet>
    );
};
