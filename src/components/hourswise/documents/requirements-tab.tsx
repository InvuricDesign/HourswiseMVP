"use client";

import { useMemo, useState, useTransition } from "react";
import { Check, CheckDone01, Link01, Plus, Stars02, Trash01, XClose } from "@untitledui/icons";
import {
    addRequirementAction,
    keepAllRequirementsAction,
    linkTaskAction,
    removeRequirementAction,
    updateRequirementAction,
    verifyRequirementAction,
} from "@/app/(app)/projects/[id]/documents/actions";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { FormAlert } from "@/components/hourswise/forms";
import { Select } from "@/components/hourswise/people/people-kit";
import { GhostTable, PreviewEmptyState } from "@/components/hourswise/previews";
import { PRIORITY_LABELS, type Priority, type Requirement, coverage, requirementCode } from "@/server/domain/documents";
import { cx } from "@/utils/cx";
import { Chip, type DocumentsData } from "./documents-kit";

const PRIORITY_OPTIONS = (Object.keys(PRIORITY_LABELS) as Priority[]).map((p) => ({ value: p, label: PRIORITY_LABELS[p] }));
const STATUS_LABEL: Record<Requirement["status"], string> = { open: "Open", delivered: "Delivered", verified: "Verified" };

/** Requirements (M06.07): R01, R02… with source, priority, status and the tasks that deliver them. */
export const RequirementsTab = ({ data }: { data: DocumentsData }) => {
    const [onlyUncovered, setOnlyUncovered] = useState(false);
    const [adding, setAdding] = useState(false);
    const [pending, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const cov = useMemo(() => coverage(data.requirements), [data.requirements]);
    const suggested = data.requirements.filter((r) => r.suggested).length;
    const shown = onlyUncovered ? data.requirements.filter((r) => cov.without.includes(r.id)) : data.requirements;

    if (data.requirements.length === 0 && !adding)
        return (
            <PreviewEmptyState
                icon={CheckDone01}
                title="No requirements yet"
                description="Every agreed requirement, linked to the tasks that deliver it, so nothing promised is forgotten. Read documents with AI, or add them yourself."
                actions={
                    data.canWork && (
                        <Button size="md" iconLeading={Plus} onClick={() => setAdding(true)}>
                            Add a requirement
                        </Button>
                    )
                }
                preview={<GhostTable rows={5} />}
            />
        );

    return (
        <div className="flex flex-col gap-5">
            <div className="flex hw-rise flex-wrap items-center gap-3">
                {cov.line && (
                    <button
                        type="button"
                        onClick={() => setOnlyUncovered((v) => !v && cov.without.length > 0)}
                        className={cx(
                            "text-sm font-semibold transition",
                            cov.without.length ? "text-brand-secondary hover:text-brand-secondary_hover" : "text-success-primary",
                        )}
                        aria-pressed={onlyUncovered}
                    >
                        {onlyUncovered ? `Showing the ${cov.without.length} without tasks. Show all` : cov.line}
                    </button>
                )}
                <span className="flex-1" />
                {suggested > 0 && data.canWork && (
                    <Button
                        size="sm"
                        color="secondary"
                        iconLeading={Check}
                        isDisabled={pending}
                        onClick={() =>
                            start(async () => {
                                if (data.preview) return;
                                const r = await keepAllRequirementsAction(data.projectId);
                                setError(r.ok ? null : r.message);
                            })
                        }
                    >
                        Keep all {suggested} suggested
                    </Button>
                )}
                {data.canWork && (
                    <Button size="sm" color="secondary" iconLeading={Plus} onClick={() => setAdding(true)}>
                        Add a requirement
                    </Button>
                )}
            </div>
            {error && <FormAlert>{error}</FormAlert>}
            {adding && <AddRequirement data={data} onClose={() => setAdding(false)} />}

            <div className="hw-rise overflow-x-auto rounded-xl border border-secondary">
                <table className="w-full min-w-[880px] text-left text-sm">
                    <thead className="border-b border-secondary bg-secondary text-xs text-tertiary">
                        <tr>
                            <th className="w-16 py-2.5 pr-3 pl-5 font-medium">ID</th>
                            <th className="px-3 py-2.5 font-medium">Requirement</th>
                            <th className="w-32 px-3 py-2.5 font-medium">Priority</th>
                            <th className="w-28 px-3 py-2.5 font-medium">Status</th>
                            <th className="w-72 py-2.5 pr-5 pl-3 font-medium">Tasks</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-secondary">
                        {shown.map((r) => (
                            <RequirementRow key={r.id} data={data} req={r} />
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
};

const AddRequirement = ({ data, onClose }: { data: DocumentsData; onClose: () => void }) => {
    const [statement, setStatement] = useState("");
    const [priority, setPriority] = useState<Priority>("should");
    const [pending, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    return (
        <div className="flex hw-rise flex-col gap-3 rounded-xl border border-secondary p-4">
            <div className="flex flex-wrap items-center gap-3">
                <Input
                    aria-label="Requirement"
                    className="min-w-72 flex-1"
                    value={statement}
                    onChange={setStatement}
                    placeholder="e.g. Technicians can work offline for a full shift"
                    autoFocus
                />
                <Select value={priority} onChange={(v) => setPriority(v as Priority)} options={PRIORITY_OPTIONS} className="w-32" />
                <Button size="sm" color="secondary" onClick={onClose}>
                    Cancel
                </Button>
                <Button
                    size="sm"
                    isDisabled={!statement.trim() || pending}
                    onClick={() =>
                        start(async () => {
                            if (data.preview) return onClose();
                            const r = await addRequirementAction(data.projectId, statement, priority);
                            if (r.ok) {
                                setStatement("");
                                onClose();
                            } else setError(r.message);
                        })
                    }
                >
                    Add
                </Button>
            </div>
            {error && <FormAlert>{error}</FormAlert>}
        </div>
    );
};

const RequirementRow = ({ data, req }: { data: DocumentsData; req: Requirement }) => {
    const [pending, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const [editing, setEditing] = useState(false);
    const [statement, setStatement] = useState(req.statement);
    const linked = data.planItems.filter((i) => req.taskIds.includes(i.id));
    const free = data.planItems.filter((i) => !req.taskIds.includes(i.id));

    const run = (fn: () => Promise<{ ok: boolean; message?: string }>) =>
        start(async () => {
            if (data.preview) return;
            const r = await fn().catch(() => ({ ok: false, message: "We couldn't reach Hourswise. Try again." }));
            setError(r.ok ? null : (r.message ?? "Something went wrong."));
        });

    return (
        <tr className={cx("align-top transition", req.suggested && "bg-brand-primary/20")}>
            <td className="py-3 pr-3 pl-5 font-mono text-xs font-semibold text-secondary">{requirementCode(req.number)}</td>
            <td className="px-3 py-3">
                {editing ? (
                    <div className="flex flex-col gap-2">
                        <Input aria-label="Requirement" value={statement} onChange={setStatement} autoFocus />
                        <div className="flex gap-2">
                            <Button
                                size="sm"
                                isDisabled={!statement.trim() || pending}
                                onClick={() =>
                                    run(async () => {
                                        const r = await updateRequirementAction(data.projectId, req.id, { statement });
                                        if (r.ok) setEditing(false);
                                        return r;
                                    })
                                }
                            >
                                Save
                            </Button>
                            <Button size="sm" color="secondary" onClick={() => setEditing(false)}>
                                Cancel
                            </Button>
                        </div>
                    </div>
                ) : (
                    <button type="button" disabled={!data.canWork} onClick={() => setEditing(true)} className="text-left text-primary enabled:hover:underline">
                        {req.statement}
                    </button>
                )}
                <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-tertiary">
                    {req.suggested && (
                        <Chip className="bg-brand-primary text-brand-secondary ring-brand">
                            <Stars02 className="size-3" /> Suggested
                        </Chip>
                    )}
                    {req.resolvedFromGap ? "Resolved from gap" : (req.source ?? "Added by hand")}
                </p>
                {req.suggested && data.canWork && (
                    <div className="mt-2 flex gap-2">
                        <Button
                            size="sm"
                            color="secondary"
                            iconLeading={Check}
                            isDisabled={pending}
                            onClick={() => run(() => updateRequirementAction(data.projectId, req.id, { suggested: false }))}
                        >
                            Keep
                        </Button>
                        {data.isPm && (
                            <Button
                                size="sm"
                                color="tertiary"
                                iconLeading={Trash01}
                                isDisabled={pending}
                                onClick={() => run(() => removeRequirementAction(data.projectId, req.id))}
                            >
                                Remove
                            </Button>
                        )}
                    </div>
                )}
                {error && <p className="mt-1 text-xs text-error-primary">{error}</p>}
            </td>
            <td className="px-3 py-3">
                <Select
                    value={req.priority}
                    disabled={!data.canWork || pending}
                    onChange={(v) => run(() => updateRequirementAction(data.projectId, req.id, { priority: v as Priority }))}
                    options={PRIORITY_OPTIONS}
                    className="w-28"
                />
            </td>
            <td className="px-3 py-3">
                <span className="block text-secondary">{STATUS_LABEL[req.status]}</span>
                {data.isPm && !req.suggested && (
                    <button
                        type="button"
                        disabled={pending}
                        onClick={() => run(() => verifyRequirementAction(data.projectId, req.id, req.status !== "verified"))}
                        className="mt-1 text-xs font-semibold text-brand-secondary transition hover:text-brand-secondary_hover"
                    >
                        {req.status === "verified" ? "Undo verified" : "Mark verified"}
                    </button>
                )}
            </td>
            <td className="py-3 pr-5 pl-3">
                <div className="flex flex-wrap gap-1.5">
                    {linked.map((i) => (
                        <Chip key={i.id} className="bg-secondary text-secondary ring-secondary">
                            {i.title}
                            {data.canWork && (
                                <button
                                    type="button"
                                    aria-label={`Unlink ${i.title}`}
                                    disabled={pending}
                                    onClick={() => run(() => linkTaskAction(data.projectId, req.id, i.id, false))}
                                >
                                    <XClose className="size-3" />
                                </button>
                            )}
                        </Chip>
                    ))}
                    {linked.length === 0 && <span className="text-xs text-quaternary">No tasks yet</span>}
                </div>
                {data.canWork && free.length > 0 && (
                    <div className="mt-2 flex items-center gap-1.5">
                        <Link01 className="size-3.5 text-fg-quaternary" />
                        <Select
                            value=""
                            disabled={pending}
                            onChange={(id) => id && run(() => linkTaskAction(data.projectId, req.id, id, true))}
                            options={[{ value: "", label: "Link a plan item" }, ...free.map((i) => ({ value: i.id, label: i.title }))]}
                            className="w-56"
                        />
                    </div>
                )}
                {data.canWork && data.planItems.length === 0 && <p className="mt-1 text-xs text-quaternary">Plan items appear here once the plan has some.</p>}
            </td>
        </tr>
    );
};
