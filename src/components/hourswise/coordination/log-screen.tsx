"use client";

import { useState, useTransition } from "react";
import { BookOpen01, Eye, FileCheck02, Link01, Plus, SearchLg, Trash01 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { addEntryAction, removeEntryAction, updateEntryAction } from "@/app/(app)/coordination-actions";
import { Button } from "@/components/base/buttons/button";
import { MeetingNotesDialog } from "@/components/hourswise/coordination/meeting-notes-dialog";
import { FormAlert } from "@/components/hourswise/forms";
import { Sheet } from "@/components/hourswise/people/people-kit";
import { GhostTable, PreviewEmptyState } from "@/components/hourswise/previews";
import type { LogEntry } from "@/server/domain/coordination";
import type { LogView } from "@/server/services/coordination-service";
import { cx } from "@/utils/cx";

const field = "h-10 w-full rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
const area =
    "min-h-20 w-full rounded-lg bg-primary px-3 py-2 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
const select = "h-9 rounded-lg bg-primary px-3 text-sm text-secondary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
const fmt = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again." };

export type LinkChoices = {
    documents: { id: string; title: string }[];
    tasks: { id: string; title: string }[];
    risks: { id: string; title: string }[];
    changes?: { id: string; title: string }[];
    people: { userId: string; name: string; role: "pm" | "member" | "client" }[];
};
type Filter = { q: string; kind: string; person: string; from: string; to: string };
type DecisionDraft = {
    id: string | null;
    title: string;
    occurredOn: string;
    decidedByUserId: string;
    decidedBy: string;
    context: string;
    sourceDocumentId: string;
    sourceLink: string;
    planItemIds: string[];
    riskIds: string[];
    changeRequestIds: string[];
};

/**
 * Communication, Log tab (M09.01): every meeting and decision, newest first, searchable. Entries link to tasks,
 * risks and documents. Internal by default; the PM can make one client visible.
 */
export const LogScreen = ({
    projectId,
    view,
    choices,
    filter,
    me,
    archived = false,
    preview = false,
}: {
    projectId: string;
    view: LogView;
    choices: LinkChoices;
    filter: Filter;
    me: string;
    archived?: boolean;
    preview?: boolean;
}) => {
    const router = useRouter();
    const [f, setF] = useState(filter);
    const [draft, setDraft] = useState<DecisionDraft | null>(null);
    const [notes, setNotes] = useState(false);
    const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const [pending, start] = useTransition();
    const canWork = view.canWork && !archived;
    const docTitle = new Map(choices.documents.map((d) => [d.id, d.title]));
    const taskTitle = new Map(choices.tasks.map((t) => [t.id, t.title]));
    const riskTitle = new Map(choices.risks.map((r) => [r.id, r.title]));
    const changeTitle = new Map((choices.changes ?? []).map((c) => [c.id, c.title]));
    const byMeeting = new Map<string, LogEntry[]>();
    for (const e of view.entries) if (e.meetingId) (byMeeting.get(e.meetingId) ?? byMeeting.set(e.meetingId, []).get(e.meetingId)!).push(e);
    const top = view.entries.filter((e) => !e.meetingId || !view.entries.some((m) => m.id === e.meetingId));

    const apply = (next: Filter) => {
        if (preview) return;
        const q = new URLSearchParams(Object.entries(next).filter(([, v]) => v) as [string, string][]);
        router.push(`/projects/${projectId}/communication${q.size ? `?${q}` : ""}`);
    };
    const run = (fn: () => Promise<{ ok: boolean; message?: string }>, after?: () => void) =>
        start(async () => {
            if (preview) return setNotice({ tone: "error", text: "This is a preview. Nothing is saved." });
            const r = await fn().catch(() => unreachable);
            setNotice({ tone: r.ok ? "success" : "error", text: r.message ?? (r.ok ? "Saved." : "Try again.") });
            if (r.ok) {
                after?.();
                router.refresh();
            }
        });
    const saveDecision = () => {
        if (!draft) return;
        if (!draft.title.trim()) return setNotice({ tone: "error", text: "Say what was decided." });
        const person = choices.people.find((p) => p.userId === draft.decidedByUserId);
        const input = {
            kind: "decision" as const,
            title: draft.title,
            occurredOn: draft.occurredOn,
            decidedByUserId: draft.decidedByUserId || null,
            decidedBy: person?.name ?? (draft.decidedBy.trim() || null),
            context: draft.context.trim() || null,
            sourceDocumentId: draft.sourceDocumentId || null,
            sourceLink: draft.sourceLink.trim() || null,
            links: { planItemIds: draft.planItemIds, riskIds: draft.riskIds, documentIds: [], changeRequestIds: draft.changeRequestIds },
        };
        run(
            () => (draft.id ? updateEntryAction(draft.id, input) : addEntryAction(projectId, input)),
            () => setDraft(null),
        );
    };

    const ctx: EntryCtx = {
        projectId,
        preview,
        canWork,
        canManage: view.canManage,
        me,
        docTitle,
        taskTitle,
        riskTitle,
        changeTitle,
        byMeeting,
        run,
        edit: setDraft,
    };
    return (
        <div className="flex flex-col gap-5">
            <form
                className="flex hw-rise flex-wrap items-center gap-2"
                onSubmit={(ev) => {
                    ev.preventDefault();
                    apply(f);
                }}
            >
                <label className="relative min-w-60 flex-1">
                    <SearchLg className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-quaternary" />
                    <input
                        type="search"
                        aria-label="Search the log"
                        placeholder="Search meetings and decisions"
                        className={cx(select, "w-full pl-9")}
                        value={f.q}
                        onChange={(e) => setF({ ...f, q: e.target.value })}
                    />
                </label>
                <select
                    aria-label="Type"
                    className={select}
                    value={f.kind}
                    onChange={(e) => (setF({ ...f, kind: e.target.value }), apply({ ...f, kind: e.target.value }))}
                >
                    <option value="">Meetings and decisions</option>
                    <option value="meeting">Meetings</option>
                    <option value="decision">Decisions</option>
                </select>
                <select
                    aria-label="Person"
                    className={select}
                    value={f.person}
                    onChange={(e) => (setF({ ...f, person: e.target.value }), apply({ ...f, person: e.target.value }))}
                >
                    <option value="">Anyone</option>
                    {view.people.map((p) => (
                        <option key={p.userId} value={p.userId}>
                            {p.name}
                        </option>
                    ))}
                </select>
                <input
                    type="date"
                    aria-label="From"
                    className={select}
                    value={f.from}
                    onChange={(e) => (setF({ ...f, from: e.target.value }), apply({ ...f, from: e.target.value }))}
                />
                <input
                    type="date"
                    aria-label="To"
                    className={select}
                    value={f.to}
                    onChange={(e) => (setF({ ...f, to: e.target.value }), apply({ ...f, to: e.target.value }))}
                />
                <Button size="sm" color="secondary" type="submit">
                    Search
                </Button>
                {canWork && (
                    <span className="flex gap-2">
                        <Button size="sm" color="secondary" iconLeading={FileCheck02} onClick={() => setNotes(true)}>
                            Add meeting
                        </Button>
                        <Button
                            size="sm"
                            iconLeading={Plus}
                            onClick={() =>
                                setDraft({
                                    id: null,
                                    title: "",
                                    occurredOn: new Date().toISOString().slice(0, 10),
                                    decidedByUserId: "",
                                    decidedBy: "",
                                    context: "",
                                    sourceDocumentId: "",
                                    sourceLink: "",
                                    planItemIds: [],
                                    riskIds: [],
                                    changeRequestIds: [],
                                })
                            }
                        >
                            Log a decision
                        </Button>
                    </span>
                )}
            </form>
            {notice && <FormAlert tone={notice.tone}>{notice.text}</FormAlert>}

            {top.length === 0 ? (
                <PreviewEmptyState
                    icon={BookOpen01}
                    title={filter.q || filter.kind || filter.person || filter.from || filter.to ? "Nothing matches" : "No meetings or decisions yet"}
                    description="Every meeting and decision lives here, so when someone asks who agreed to that, the answer takes seconds."
                    actions={
                        canWork ? (
                            <Button
                                iconLeading={Plus}
                                onClick={() =>
                                    setDraft({
                                        id: null,
                                        title: "",
                                        occurredOn: new Date().toISOString().slice(0, 10),
                                        decidedByUserId: "",
                                        decidedBy: "",
                                        context: "",
                                        sourceDocumentId: "",
                                        sourceLink: "",
                                        planItemIds: [],
                                        riskIds: [],
                                        changeRequestIds: [],
                                    })
                                }
                            >
                                Log a decision
                            </Button>
                        ) : undefined
                    }
                    preview={<GhostTable rows={4} />}
                />
            ) : (
                top.map((e) => <Entry key={e.id} e={e} ctx={ctx} />)
            )}

            <Sheet
                open={!!draft}
                onClose={() => setDraft(null)}
                title={draft?.id ? "Edit decision" : "Log a decision"}
                description="What was decided, by whom, and where it came from."
                actions={
                    <>
                        <Button color="secondary" onClick={() => setDraft(null)}>
                            Cancel
                        </Button>
                        <Button isLoading={pending} onClick={saveDecision}>
                            Save decision
                        </Button>
                    </>
                }
            >
                {draft && (
                    <>
                        <label className="flex flex-col gap-1.5 text-sm">
                            <span className="font-medium text-secondary">What was decided</span>
                            <input
                                className={field}
                                autoFocus
                                maxLength={200}
                                value={draft.title}
                                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                            />
                        </label>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <label className="flex flex-col gap-1.5 text-sm">
                                <span className="font-medium text-secondary">Who decided</span>
                                <select
                                    className={field}
                                    value={draft.decidedByUserId}
                                    onChange={(e) => setDraft({ ...draft, decidedByUserId: e.target.value })}
                                >
                                    <option value="">Someone else (type below)</option>
                                    {choices.people.map((p) => (
                                        <option key={p.userId} value={p.userId}>
                                            {p.name}
                                            {p.role === "client" ? " (client)" : ""}
                                        </option>
                                    ))}
                                </select>
                                {!draft.decidedByUserId && (
                                    <input
                                        className={field}
                                        maxLength={200}
                                        value={draft.decidedBy}
                                        placeholder="Name"
                                        aria-label="Name of who decided"
                                        onChange={(e) => setDraft({ ...draft, decidedBy: e.target.value })}
                                    />
                                )}
                            </label>
                            <label className="flex flex-col gap-1.5 text-sm">
                                <span className="font-medium text-secondary">Date</span>
                                <input
                                    type="date"
                                    className={field}
                                    value={draft.occurredOn}
                                    onChange={(e) => setDraft({ ...draft, occurredOn: e.target.value })}
                                />
                            </label>
                        </div>
                        <label className="flex flex-col gap-1.5 text-sm">
                            <span className="font-medium text-secondary">Context (optional)</span>
                            <textarea
                                className={area}
                                maxLength={4000}
                                value={draft.context}
                                onChange={(e) => setDraft({ ...draft, context: e.target.value })}
                            />
                        </label>
                        <label className="flex flex-col gap-1.5 text-sm">
                            <span className="font-medium text-secondary">Source document (optional)</span>
                            <select className={field} value={draft.sourceDocumentId} onChange={(e) => setDraft({ ...draft, sourceDocumentId: e.target.value })}>
                                <option value="">None</option>
                                {choices.documents.map((d) => (
                                    <option key={d.id} value={d.id}>
                                        {d.title}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="flex flex-col gap-1.5 text-sm">
                            <span className="font-medium text-secondary">Or a link, such as an email (optional)</span>
                            <input
                                className={field}
                                maxLength={500}
                                value={draft.sourceLink}
                                placeholder="https://"
                                onChange={(e) => setDraft({ ...draft, sourceLink: e.target.value })}
                            />
                        </label>
                        <MultiPick
                            label="Linked tasks"
                            options={choices.tasks}
                            value={draft.planItemIds}
                            onChange={(v) => setDraft({ ...draft, planItemIds: v })}
                        />
                        <MultiPick
                            label="Linked risks and blockers"
                            options={choices.risks}
                            value={draft.riskIds}
                            onChange={(v) => setDraft({ ...draft, riskIds: v })}
                        />
                        {(choices.changes ?? []).length > 0 && (
                            <MultiPick
                                label="Linked change requests"
                                options={choices.changes ?? []}
                                value={draft.changeRequestIds}
                                onChange={(v) => setDraft({ ...draft, changeRequestIds: v })}
                            />
                        )}
                    </>
                )}
            </Sheet>
            {notes && (
                <MeetingNotesDialog
                    open
                    projectId={projectId}
                    people={choices.people}
                    preview={preview}
                    onClose={() => setNotes(false)}
                    onSaved={(text) => (setNotes(false), setNotice({ tone: "success", text }))}
                />
            )}
        </div>
    );
};

type EntryCtx = {
    projectId: string;
    preview: boolean;
    canWork: boolean;
    canManage: boolean;
    me: string;
    docTitle: Map<string, string>;
    taskTitle: Map<string, string>;
    riskTitle: Map<string, string>;
    changeTitle: Map<string, string>;
    byMeeting: Map<string, LogEntry[]>;
    run: (fn: () => Promise<{ ok: boolean; message?: string }>, after?: () => void) => void;
    edit: (d: DecisionDraft) => void;
};

const Links = ({ e, ctx }: { e: LogEntry; ctx: EntryCtx }) => {
    const { docTitle, taskTitle, riskTitle, changeTitle } = ctx;
    const changes = e.links.changeRequestIds ?? [];
    const docs = [...(e.sourceDocumentId ? [e.sourceDocumentId] : []), ...e.links.documentIds];
    if (!docs.length && !e.sourceLink && !e.links.planItemIds.length && !e.links.riskIds.length && !changes.length) return null;
    return (
        <div className="mt-2 flex flex-wrap gap-2 text-xs">
            {docs.map((d) => (
                <a
                    key={d}
                    href={ctx.preview ? "#" : `/projects/${ctx.projectId}/documents/${d}`}
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium text-brand-secondary ring-1 ring-brand-200 ring-inset hover:underline"
                >
                    <FileCheck02 className="size-3" /> {docTitle.get(d) ?? "Document"}
                </a>
            ))}
            {e.sourceLink && (
                <a
                    href={ctx.preview ? "#" : e.sourceLink}
                    target={e.sourceLink.startsWith("http") ? "_blank" : undefined}
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium text-brand-secondary ring-1 ring-brand-200 ring-inset hover:underline"
                >
                    <Link01 className="size-3" /> Source
                </a>
            )}
            {e.links.planItemIds.map((t) => (
                <a
                    key={t}
                    href={ctx.preview ? "#" : `/projects/${ctx.projectId}/plan?item=${t}`}
                    className="rounded-full px-2 py-0.5 text-secondary ring-1 ring-secondary ring-inset hover:underline"
                >
                    {taskTitle.get(t) ?? "Task"}
                </a>
            ))}
            {e.links.riskIds.map((r) => (
                <a
                    key={r}
                    href={ctx.preview ? "#" : `/projects/${ctx.projectId}/risks?item=${r}`}
                    className="rounded-full px-2 py-0.5 text-secondary ring-1 ring-secondary ring-inset hover:underline"
                >
                    {riskTitle.get(r) ?? "Risk"}
                </a>
            ))}
            {changes.map((c) => (
                <a
                    key={c}
                    href={ctx.preview ? "#" : `/projects/${ctx.projectId}/changes/${c}`}
                    className="rounded-full px-2 py-0.5 text-secondary ring-1 ring-secondary ring-inset hover:underline"
                >
                    {changeTitle.get(c) ?? "Change request"}
                </a>
            ))}
        </div>
    );
};

const Entry = ({ e, ctx, nested = false }: { e: LogEntry; ctx: EntryCtx; nested?: boolean }) => {
    const { canWork, byMeeting, run, edit: setDraft } = ctx;
    const [open, setOpen] = useState(false);
    const editable = canWork && (ctx.canManage || e.createdBy === ctx.me);
    return (
        <article className={cx(nested ? "rounded-lg bg-secondary p-3" : "hw-rise rounded-xl border border-secondary p-5")} data-log-entry={e.kind}>
            <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-tertiary">
                        {e.kind === "meeting" ? "Meeting" : "Decision"} · {fmt(e.occurredOn)}
                        {e.origin === "apply_now" ? " · Applied plan change" : ""}
                        {e.clientVisible ? " · Client visible" : ""}
                    </p>
                    <h3 className={cx("font-medium text-primary", nested ? "text-sm" : "text-md")}>{e.title}</h3>
                    {e.kind === "decision" && e.decidedBy && <p className="text-sm text-tertiary">Decided by {e.decidedBy}</p>}
                    {e.kind === "meeting" && e.attendees.length > 0 && (
                        <p className="text-sm text-tertiary">With {e.attendees.map((a) => a.name).join(", ")}</p>
                    )}
                    {e.context && <p className="mt-1 text-sm whitespace-pre-wrap text-secondary">{e.context}</p>}
                    <Links e={e} ctx={ctx} />
                </div>
                {editable && (
                    <div className="flex items-center gap-2">
                        {ctx.canManage && (
                            <button
                                type="button"
                                onClick={() => run(() => updateEntryAction(e.id, { clientVisible: !e.clientVisible }))}
                                className="inline-flex items-center gap-1 text-sm font-semibold text-tertiary hover:text-secondary"
                            >
                                <Eye className="size-4" /> {e.clientVisible ? "Make internal" : "Show to client"}
                            </button>
                        )}
                        {e.origin !== "apply_now" && ctx.canWork && (
                            <a
                                href={ctx.preview ? "#" : `/projects/${ctx.projectId}/changes/new?entry=${e.id}`}
                                className="text-sm font-semibold text-tertiary hover:text-secondary"
                            >
                                Raise a change request
                            </a>
                        )}
                        {e.kind === "decision" && (
                            <button
                                type="button"
                                onClick={() =>
                                    setDraft({
                                        id: e.id,
                                        title: e.title,
                                        occurredOn: e.occurredOn,
                                        decidedByUserId: e.decidedByUserId ?? "",
                                        decidedBy: e.decidedBy ?? "",
                                        context: e.context ?? "",
                                        sourceDocumentId: e.sourceDocumentId ?? "",
                                        sourceLink: e.sourceLink ?? "",
                                        planItemIds: e.links.planItemIds,
                                        riskIds: e.links.riskIds,
                                        changeRequestIds: e.links.changeRequestIds ?? [],
                                    })
                                }
                                className="text-sm font-semibold text-tertiary hover:text-secondary"
                            >
                                Edit
                            </button>
                        )}
                        <button
                            type="button"
                            aria-label={`Delete ${e.title}`}
                            onClick={() => run(() => removeEntryAction(e.id))}
                            className="text-quaternary hover:text-secondary"
                        >
                            <Trash01 className="size-4" />
                        </button>
                    </div>
                )}
            </div>
            {e.kind === "meeting" && e.notes && (
                <div className="mt-2">
                    <button type="button" onClick={() => setOpen((o) => !o)} className="text-sm font-semibold text-brand-secondary">
                        {open ? "Hide notes" : "Show notes"}
                    </button>
                    {open && <p className="mt-2 max-h-80 overflow-auto rounded-lg bg-secondary p-3 text-sm whitespace-pre-wrap text-secondary">{e.notes}</p>}
                </div>
            )}
            {(byMeeting.get(e.id) ?? []).length > 0 && (
                <div className="mt-3 flex flex-col gap-2">
                    {(byMeeting.get(e.id) ?? []).map((d) => (
                        <Entry key={d.id} e={d} ctx={ctx} nested />
                    ))}
                </div>
            )}
        </article>
    );
};

const MultiPick = ({
    label,
    options,
    value,
    onChange,
}: {
    label: string;
    options: { id: string; title: string }[];
    value: string[];
    onChange: (v: string[]) => void;
}) =>
    options.length === 0 ? null : (
        <fieldset className="flex flex-col gap-1.5 text-sm">
            <legend className="mb-1.5 font-medium text-secondary">{label} (optional)</legend>
            <div className="flex flex-wrap gap-1.5">
                {value.map((id) => (
                    <button
                        key={id}
                        type="button"
                        onClick={() => onChange(value.filter((x) => x !== id))}
                        className="rounded-full bg-brand-primary px-2.5 py-1 text-xs font-semibold text-brand-secondary"
                        aria-label={`Unlink ${options.find((o) => o.id === id)?.title ?? ""}`}
                    >
                        {options.find((o) => o.id === id)?.title ?? "Linked"} ×
                    </button>
                ))}
            </div>
            <select
                className={field}
                value=""
                aria-label={`Add ${label.toLowerCase()}`}
                onChange={(e) => e.target.value && !value.includes(e.target.value) && onChange([...value, e.target.value].slice(0, 50))}
            >
                <option value="">Add one</option>
                {options
                    .filter((o) => !value.includes(o.id))
                    .map((o) => (
                        <option key={o.id} value={o.id}>
                            {o.title}
                        </option>
                    ))}
            </select>
        </fieldset>
    );
