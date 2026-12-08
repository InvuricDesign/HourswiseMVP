"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Check, Copy01, MessageQuestionCircle, Plus, Send01, Stars02 } from "@untitledui/icons";
import { sendQuestionsAction } from "@/app/(app)/coordination-actions";
import { addGapAction, draftQuestionsAction, gapStatusAction, resolveGapAction, saveQuestionsAction } from "@/app/(app)/projects/[id]/documents/actions";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { TextArea } from "@/components/base/textarea/textarea";
import { FormAlert } from "@/components/hourswise/forms";
import { Select, Sheet } from "@/components/hourswise/people/people-kit";
import { GhostTable, PreviewEmptyState } from "@/components/hourswise/previews";
import { InlineSpinner } from "@/components/hourswise/states";
import { GAP_TYPE_LABELS, type Gap, IMPORTANCE_LABELS, questionsAsText, requirementCode, sortGaps } from "@/server/domain/documents";
import { cx } from "@/utils/cx";
import { Chip, ComingNote, type DocumentsData, SectionCard } from "./documents-kit";

type Filter = "open" | "suggested" | "resolved" | "dismissed" | "all";

const IMPORTANCE_TONE: Record<Gap["importance"], string> = {
    blocks_start: "bg-error-primary text-error-primary ring-error_subtle",
    important: "bg-warning-primary text-warning-primary ring-warning_subtle",
    minor: "bg-secondary text-tertiary ring-secondary",
};

/** Gaps (M06.05) and client questions (M06.06). */
export const GapsTab = ({ data }: { data: DocumentsData }) => {
    const counts = useMemo(
        () => ({
            open: data.gaps.filter((g) => g.status === "open").length,
            suggested: data.gaps.filter((g) => g.status === "suggested").length,
            resolved: data.gaps.filter((g) => g.status === "resolved").length,
            dismissed: data.gaps.filter((g) => g.status === "dismissed").length,
            all: data.gaps.length,
        }),
        [data.gaps],
    );
    const [filter, setFilter] = useState<Filter>(counts.open || !counts.suggested ? "open" : "suggested");
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [adding, setAdding] = useState(false);
    const [asking, setAsking] = useState(false);
    const shown = sortGaps(data.gaps.filter((g) => filter === "all" || g.status === filter));
    const blocking = data.gaps.filter((g) => g.importance === "blocks_start" && (g.status === "open" || g.status === "suggested")).length;

    if (data.gaps.length === 0 && !adding)
        return (
            <PreviewEmptyState
                icon={MessageQuestionCircle}
                title="No gaps found"
                description="Missing, unclear and conflicting points from your documents show here, so you can clear them with the client before work starts. Read documents with AI, or add a gap yourself."
                actions={
                    data.canWork && (
                        <Button size="md" iconLeading={Plus} onClick={() => setAdding(true)}>
                            Add a gap
                        </Button>
                    )
                }
                preview={<GhostTable rows={4} />}
            />
        );

    return (
        <div className="flex flex-col gap-5">
            <div className="flex hw-rise flex-wrap items-center gap-2">
                {(["open", "suggested", "resolved", "dismissed", "all"] as const).map((f) => (
                    <button
                        key={f}
                        type="button"
                        onClick={() => setFilter(f)}
                        aria-pressed={filter === f}
                        className={cx(
                            "rounded-full px-3 py-1 text-sm font-semibold ring-1 transition ring-inset",
                            filter === f ? "bg-primary text-primary shadow-xs ring-secondary" : "text-tertiary ring-transparent hover:text-secondary",
                        )}
                    >
                        {f === "all" ? "All" : f[0].toUpperCase() + f.slice(1)} <span className="font-normal text-quaternary">{counts[f]}</span>
                    </button>
                ))}
                <span className="flex-1" />
                {blocking > 0 && (
                    <span className="text-sm font-semibold text-error-primary">
                        {blocking} block{blocking === 1 ? "s" : ""} the start
                    </span>
                )}
                {data.canWork && (
                    <Button size="sm" color="secondary" iconLeading={Plus} onClick={() => setAdding(true)}>
                        Add a gap
                    </Button>
                )}
            </div>

            {adding && <AddGap data={data} onClose={() => setAdding(false)} />}

            {selected.size > 0 && (
                <div className="sticky top-2 z-10 flex flex-wrap items-center gap-3 rounded-xl bg-primary p-3 shadow-md ring-1 ring-secondary">
                    <span className="text-sm font-semibold text-primary">{selected.size} selected</span>
                    <span className="flex-1" />
                    <Button size="sm" color="tertiary" onClick={() => setSelected(new Set())}>
                        Clear
                    </Button>
                    <button
                        type="button"
                        onClick={() => setAsking(true)}
                        className={cx(
                            "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold shadow-xs transition hover:opacity-90",
                            data.ai.available ? "hw-gradient text-white" : "bg-brand-solid text-white",
                        )}
                    >
                        {data.ai.available ? <Stars02 className="size-4" /> : <MessageQuestionCircle className="size-4" />} Draft questions
                    </button>
                </div>
            )}

            {shown.length === 0 ? (
                <p className="rounded-xl border border-dashed border-secondary px-5 py-10 text-center text-sm text-tertiary">
                    No {filter === "all" ? "" : filter} gaps.
                </p>
            ) : (
                <ul className="flex flex-col gap-3">
                    {shown.map((g) => (
                        <GapCard
                            key={g.id}
                            data={data}
                            gap={g}
                            selected={selected.has(g.id)}
                            onSelect={(on) =>
                                setSelected((s) => {
                                    const n = new Set(s);
                                    if (on) n.add(g.id);
                                    else n.delete(g.id);
                                    return n;
                                })
                            }
                        />
                    ))}
                </ul>
            )}

            {asking && <QuestionsDialog data={data} gapIds={[...selected]} onClose={() => setAsking(false)} onDone={() => setSelected(new Set())} />}
        </div>
    );
};

const AddGap = ({ data, onClose }: { data: DocumentsData; onClose: () => void }) => {
    const [text, setText] = useState("");
    const [type, setType] = useState<Gap["type"]>("missing");
    const [importance, setImportance] = useState<Gap["importance"]>("important");
    const [pending, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    return (
        <SectionCard title="Add a gap" className="hw-rise">
            <div className="flex flex-col gap-3">
                <Input
                    aria-label="What is missing or unclear"
                    value={text}
                    onChange={setText}
                    placeholder="e.g. The SOW doesn't say who hosts the app"
                    autoFocus
                />
                <div className="flex flex-wrap items-center gap-3">
                    <Select
                        value={type}
                        onChange={(v) => setType(v as Gap["type"])}
                        options={Object.entries(GAP_TYPE_LABELS).map(([value, label]) => ({ value, label }))}
                        className="w-52"
                    />
                    <Select
                        value={importance}
                        onChange={(v) => setImportance(v as Gap["importance"])}
                        options={Object.entries(IMPORTANCE_LABELS).map(([value, label]) => ({ value, label }))}
                        className="w-44"
                    />
                    <span className="flex-1" />
                    <Button size="sm" color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button
                        size="sm"
                        isDisabled={!text.trim() || pending}
                        onClick={() =>
                            start(async () => {
                                if (data.preview) return onClose();
                                const r = await addGapAction(data.projectId, { type, text, importance });
                                if (r.ok) onClose();
                                else setError(r.message);
                            })
                        }
                    >
                        Add gap
                    </Button>
                </div>
                {error && <FormAlert>{error}</FormAlert>}
            </div>
        </SectionCard>
    );
};

const GapCard = ({ data, gap, selected, onSelect }: { data: DocumentsData; gap: Gap; selected: boolean; onSelect: (on: boolean) => void }) => {
    const [mode, setMode] = useState<"none" | "resolve" | "dismiss">("none");
    const [pending, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const [reason, setReason] = useState("");
    const [answer, setAnswer] = useState(gap.clientAnswer ?? "");
    const [target, setTarget] = useState<"none" | "start_date" | "end_date" | "requirement" | "new_requirement">("none");
    const [value, setValue] = useState("");
    const [requirementId, setRequirementId] = useState("");
    const live = gap.status === "open" || gap.status === "suggested";
    const linked = gap.requirementId ? data.requirements.find((r) => r.id === gap.requirementId) : null;

    const act = (fn: () => Promise<{ ok: boolean; message?: string }>) =>
        start(async () => {
            if (data.preview) return setMode("none");
            const r = await fn().catch(() => ({ ok: false, message: "We couldn't reach Hourswise. Try again." }));
            if (r.ok) setMode("none");
            setError(r.ok ? null : (r.message ?? "Something went wrong."));
        });

    return (
        <li className={cx("hw-rise rounded-xl border bg-primary p-4", selected ? "border-brand" : "border-secondary")}>
            <div className="flex gap-3">
                {live && data.canWork && (
                    <input
                        type="checkbox"
                        aria-label={`Select: ${gap.text}`}
                        className="mt-1 size-4 accent-brand-600"
                        checked={selected}
                        onChange={(e) => onSelect(e.target.checked)}
                    />
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                        <Chip className="bg-secondary text-secondary ring-secondary">{GAP_TYPE_LABELS[gap.type]}</Chip>
                        <Chip className={IMPORTANCE_TONE[gap.importance]}>{IMPORTANCE_LABELS[gap.importance]}</Chip>
                        {gap.status === "suggested" && (
                            <Chip className="bg-brand-primary text-brand-secondary ring-brand">
                                <Stars02 className="size-3" /> Suggested
                            </Chip>
                        )}
                        {gap.status === "resolved" && <Chip className="ring-success_subtle bg-success-primary text-success-primary">Resolved</Chip>}
                        {gap.status === "dismissed" && <Chip className="bg-secondary text-tertiary ring-secondary">Dismissed</Chip>}
                        {gap.askedAt && live && <Chip className="bg-secondary text-tertiary ring-secondary">Asked</Chip>}
                    </div>
                    <p className="text-sm text-primary">{gap.text}</p>
                    {gap.sources.length > 0 && <p className="text-xs text-tertiary">{gap.sources.join("  ·  ")}</p>}
                    {gap.question && live && <p className="text-sm text-tertiary">Question: {gap.question}</p>}
                    {gap.clientAnswer && <p className="text-sm text-secondary">Client answered: {gap.clientAnswer}</p>}
                    {gap.status === "resolved" && (
                        <p className="text-sm text-secondary">
                            Answer: {gap.answer}
                            {gap.resolvedField === "start_date" && "  ·  Project start date updated"}
                            {gap.resolvedField === "end_date" && "  ·  Project end date updated"}
                            {linked && `  ·  ${requirementCode(linked.number)} updated`}
                        </p>
                    )}
                    {gap.status === "dismissed" && <p className="text-sm text-tertiary">Reason: {gap.dismissReason}</p>}

                    {mode === "dismiss" && (
                        <div className="flex flex-wrap items-center gap-2">
                            <Input
                                aria-label="Why dismiss"
                                className="min-w-64 flex-1"
                                value={reason}
                                onChange={setReason}
                                placeholder="Why it doesn't matter"
                                autoFocus
                            />
                            <Button size="sm" color="secondary" onClick={() => setMode("none")}>
                                Cancel
                            </Button>
                            <Button
                                size="sm"
                                isDisabled={!reason.trim() || pending}
                                onClick={() => act(() => gapStatusAction(data.projectId, gap.id, "dismiss", reason))}
                            >
                                Dismiss
                            </Button>
                        </div>
                    )}
                    {mode === "resolve" && (
                        <div className="flex flex-col gap-3 rounded-lg bg-secondary p-3 ring-1 ring-secondary ring-inset">
                            <TextArea aria-label="Answer" value={answer} onChange={setAnswer} rows={2} placeholder="The answer, as agreed" autoFocus />
                            <div className="flex flex-wrap items-center gap-3">
                                <Select
                                    label="It settles"
                                    value={target}
                                    onChange={(v) => setTarget(v as typeof target)}
                                    options={[
                                        { value: "none", label: "Nothing else" },
                                        { value: "start_date", label: "The project start date" },
                                        { value: "end_date", label: "The project end date" },
                                        ...(data.requirements.length ? [{ value: "requirement", label: "A requirement" }] : []),
                                        { value: "new_requirement", label: "A new requirement" },
                                    ]}
                                    className="w-60"
                                />
                                {(target === "start_date" || target === "end_date") && <Input label="Date" type="date" value={value} onChange={setValue} />}
                                {target === "requirement" && (
                                    <Select
                                        label="Requirement"
                                        value={requirementId}
                                        onChange={(id) => {
                                            setRequirementId(id);
                                            setValue(data.requirements.find((r) => r.id === id)?.statement ?? "");
                                        }}
                                        options={[
                                            { value: "", label: "Choose" },
                                            ...data.requirements.map((r) => ({
                                                value: r.id,
                                                label: `${requirementCode(r.number)} ${r.statement.slice(0, 60)}`,
                                            })),
                                        ]}
                                        className="w-72"
                                    />
                                )}
                            </div>
                            {(target === "requirement" || target === "new_requirement") && (
                                <TextArea
                                    aria-label="Requirement as it now stands"
                                    value={value}
                                    onChange={setValue}
                                    rows={2}
                                    placeholder="The requirement as it now stands"
                                />
                            )}
                            <div className="flex gap-2">
                                <Button size="sm" color="secondary" onClick={() => setMode("none")}>
                                    Cancel
                                </Button>
                                <Button
                                    size="sm"
                                    isDisabled={!answer.trim() || pending}
                                    onClick={() =>
                                        act(() => resolveGapAction(data.projectId, gap.id, { answer, target, value, requirementId: requirementId || null }))
                                    }
                                >
                                    Resolve
                                </Button>
                            </div>
                        </div>
                    )}
                    {error && <FormAlert>{error}</FormAlert>}
                </div>
                {data.canWork && mode === "none" && (
                    <div className="flex shrink-0 flex-wrap items-start justify-end gap-2">
                        {gap.status === "suggested" && (
                            <Button
                                size="sm"
                                color="secondary"
                                iconLeading={Check}
                                isDisabled={pending}
                                onClick={() => act(() => gapStatusAction(data.projectId, gap.id, "keep"))}
                            >
                                Keep
                            </Button>
                        )}
                        {live && (
                            <>
                                <Button size="sm" color="secondary" onClick={() => setMode("resolve")}>
                                    Resolve
                                </Button>
                                <Button size="sm" color="tertiary" onClick={() => setMode("dismiss")}>
                                    Dismiss
                                </Button>
                            </>
                        )}
                        {!live && (
                            <Button
                                size="sm"
                                color="tertiary"
                                isDisabled={pending}
                                onClick={() => act(() => gapStatusAction(data.projectId, gap.id, "reopen"))}
                            >
                                Reopen
                            </Button>
                        )}
                    </div>
                )}
            </div>
        </li>
    );
};

/** Draft questions (M06.06): AI writes one per gap, grouped by topic; the PM edits, then copies. Never sent without the PM. */
const QuestionsDialog = ({ data, gapIds, onClose, onDone }: { data: DocumentsData; gapIds: string[]; onClose: () => void; onDone: () => void }) => {
    const [groups, setGroups] = useState<{ topic: string; questions: { gapId: string; question: string }[] }[] | null>(null);
    const [byAi, setByAi] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [pending, start] = useTransition();
    const [copied, setCopied] = useState(false);
    const [to, setTo] = useState(data.clients?.[0]?.userId ?? "");
    const [due, setDue] = useState("");

    const draft = () =>
        start(async () => {
            setError(null);
            if (data.preview) {
                setGroups([{ topic: "Questions", questions: gapIds.map((id) => ({ gapId: id, question: data.gaps.find((g) => g.id === id)?.text ?? "" })) }]);
                return;
            }
            const r = await draftQuestionsAction(data.projectId, gapIds).catch(() => ({
                ok: false as const,
                message: "We couldn't reach Hourswise. Try again.",
            }));
            if (!r.ok) return setError(r.message);
            setGroups(r.groups);
            setByAi(r.byAi);
        });

    const started = useRef(false);
    useEffect(() => {
        if (started.current) return;
        started.current = true;
        draft();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const flat = (groups ?? []).flatMap((g) => g.questions);
    const edit = (gi: number, qi: number, question: string) =>
        setGroups((gs) => gs!.map((g, i) => (i !== gi ? g : { ...g, questions: g.questions.map((q, j) => (j === qi ? { ...q, question } : q)) })));

    const send = () =>
        start(async () => {
            setError(null);
            if (data.preview) return setError("This is a preview. Nothing is sent.");
            const r = await sendQuestionsAction(data.projectId, { ownerId: to, dueDate: due || null, questions: flat }).catch(() => ({
                ok: false as const,
                message: "We couldn't reach Hourswise. Try again.",
            }));
            if (!r.ok) return setError(r.message);
            onDone();
        });

    const copy = () =>
        start(async () => {
            try {
                await navigator.clipboard.writeText(questionsAsText(groups ?? [], data.projectName));
            } catch {
                /* the text is still on screen to copy by hand */
            }
            if (!data.preview) {
                const r = await saveQuestionsAction(data.projectId, flat, true);
                if (!r.ok) return setError(r.message);
            }
            setCopied(true);
            onDone();
        });

    return (
        <Sheet
            open
            onClose={onClose}
            width="max-w-2xl"
            title="Questions for the client"
            description={
                byAi
                    ? "Drafted by AI from the gaps. Edit anything, then copy them for an email or meeting."
                    : "One question per gap. Edit anything, then copy them for an email or meeting."
            }
            actions={
                <>
                    {!data.clients?.length && (
                        <span className="mr-auto self-center">
                            <ComingNote>Invite a client user to this project to send questions to their portal.</ComingNote>
                        </span>
                    )}
                    <Button color="secondary" iconLeading={Send01} isDisabled={!groups || pending || !to} onClick={send}>
                        Send to client
                    </Button>
                    <Button iconLeading={copied ? Check : Copy01} isDisabled={!groups || pending} onClick={copy}>
                        {copied ? "Copied" : "Copy questions"}
                    </Button>
                </>
            }
        >
            {pending && !groups && (
                <p className="flex items-center gap-2 text-sm text-tertiary">
                    <InlineSpinner /> Drafting {gapIds.length} question{gapIds.length === 1 ? "" : "s"}…
                </p>
            )}
            {error && <FormAlert>{error}</FormAlert>}
            {!!data.clients?.length && groups && (
                <div className="flex flex-wrap items-end gap-3 rounded-lg bg-secondary p-3">
                    <Select
                        label="Send to"
                        className="min-w-48 flex-1"
                        value={to}
                        onChange={setTo}
                        options={data.clients.map((c) => ({ value: c.userId, label: c.name }))}
                    />
                    <label className="flex flex-col gap-1.5 text-sm">
                        <span className="font-medium text-secondary">Answer by</span>
                        <input
                            type="date"
                            value={due}
                            onChange={(e) => setDue(e.target.value)}
                            className="h-10 rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary ring-inset"
                        />
                    </label>
                    <p className="w-full text-xs text-tertiary">They answer each question in their portal; the gaps are marked Asked.</p>
                </div>
            )}
            {groups?.map((g, gi) => (
                <div key={`${g.topic}-${gi}`} className="flex flex-col gap-2">
                    <p className="font-display text-sm font-semibold text-primary">{g.topic}</p>
                    {g.questions.map((q, qi) => (
                        <TextArea
                            key={q.gapId}
                            aria-label={`Question ${qi + 1} about ${g.topic}`}
                            value={q.question}
                            onChange={(v) => edit(gi, qi, v)}
                            rows={2}
                        />
                    ))}
                </div>
            ))}
            {copied && <FormAlert tone="success">Copied. The gaps are marked Asked; record the answers with Resolve.</FormAlert>}
        </Sheet>
    );
};
