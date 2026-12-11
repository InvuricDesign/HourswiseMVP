"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, CheckCircle, Edit05, FileSearch02, Stars02 } from "@untitledui/icons";
import { correctSummaryAction, keepCorrectionAction, readDocumentsAction } from "@/app/(app)/projects/[id]/documents/actions";
import { Button } from "@/components/base/buttons/button";
import { TextArea } from "@/components/base/textarea/textarea";
import { FormAlert } from "@/components/hourswise/forms";
import { Markdown } from "@/components/hourswise/markdown";
import { GhostReportCard, PreviewEmptyState } from "@/components/hourswise/previews";
import { AIUnavailableNotice, InlineSpinner } from "@/components/hourswise/states";
import { type PartValue, SUMMARY_LABELS, type SummaryPartView } from "@/server/domain/documents";
import { Chip, type DocumentsData, SectionCard } from "./documents-kit";

/** Project summary (M06.04): what Hourswise understood from the documents, each part with its source. */
export const SummaryTab = ({ data, onGoFiles }: { data: DocumentsData; onGoFiles: () => void }) => {
    const s = data.summary;
    const [pending, start] = useTransition();
    const [error, setError] = useState<string | null>(null);

    const readAgain = () =>
        start(async () => {
            if (data.preview) return;
            const r = await readDocumentsAction(
                data.projectId,
                s.outdated.map((o) => o.documentId),
            ).catch(() => ({ ok: false as const, reason: "network", message: "We couldn't reach Hourswise. Try again." }));
            setError(r.ok ? null : r.message);
        });

    if (!s.hasReading && s.readDocuments.length === 0)
        return (
            <PreviewEmptyState
                icon={FileSearch02}
                title="Nothing read yet"
                description="Read the SOW, PRD or proposal with AI and the summary appears here: scope, dates, budget, people and more, each with its source. Planning, gaps and requirements all work without it."
                actions={
                    data.documents.length ? (
                        <Button size="md" iconLeading={Stars02} onClick={onGoFiles}>
                            Choose documents to read
                        </Button>
                    ) : (
                        <Button size="md" onClick={onGoFiles}>
                            Upload documents
                        </Button>
                    )
                }
                preview={<GhostReportCard />}
            />
        );

    return (
        <div className="flex flex-col gap-6">
            {s.outdated.length > 0 && (
                <div className="flex hw-rise flex-wrap items-center gap-3 rounded-xl bg-warning-primary p-4 ring-1 ring-secondary ring-inset">
                    <AlertTriangle className="size-5 text-fg-warning-primary" />
                    <p className="min-w-0 flex-1 text-sm text-secondary">
                        <span className="font-semibold text-primary">Outdated.</span> {s.outdated.map((o) => o.title).join(", ")}{" "}
                        {s.outdated.length === 1 ? "has" : "have"} a new version. Read again reads only the changed documents and keeps your corrections.
                    </p>
                    {data.ai.available && data.canWork ? (
                        <button
                            type="button"
                            onClick={readAgain}
                            disabled={pending}
                            className="inline-flex items-center gap-2 rounded-lg hw-gradient px-3.5 py-2 text-sm font-semibold text-white shadow-xs transition hover:opacity-90 disabled:opacity-60"
                        >
                            {pending ? <InlineSpinner label="Reading" /> : <Stars02 className="size-4" />} Read again
                        </button>
                    ) : (
                        <span className="text-sm text-tertiary">{data.ai.note}</span>
                    )}
                </div>
            )}
            {error && <AIUnavailableNotice message={error} onRetry={readAgain} />}

            <p className="text-sm text-tertiary">
                From {s.readDocuments.map((d) => d.title).join(", ")}. Parts you correct are marked checked and stay when documents are read again.
            </p>
            {s.notProject.length > 0 && (
                <FormAlert tone="info">{s.notProject.join(", ")} doesn't look like a project document, so nothing was taken from it.</FormAlert>
            )}
            {s.unreadable.length > 0 && (
                <FormAlert tone="info" title="Couldn't be read">
                    {s.unreadable.map((u) => `${u.title}${u.reason ? `: ${u.reason}` : ""}`).join(" ")}
                </FormAlert>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {s.parts.map((p, i) => (
                    <PartCard key={p.part} data={data} view={p} delay={i} />
                ))}
            </div>

            {s.unreadParts.length > 0 && (
                <SectionCard title="Not read">
                    <ul className="list-disc pl-5 text-sm text-tertiary">
                        {s.unreadParts.map((u) => (
                            <li key={u}>{u}</li>
                        ))}
                    </ul>
                </SectionCard>
            )}
        </div>
    );
};

const asEditable = (v: PartValue | null) => (v === null ? "" : v.kind === "text" ? v.text : v.items.map((i) => i.text).join("\n"));

const PartValueView = ({ value }: { value: PartValue | null }) =>
    value === null ? (
        <p className="text-sm text-quaternary">Not in the documents.</p>
    ) : value.kind === "text" ? (
        <div className="flex flex-col gap-2">
            <Markdown source={value.text} />
            <p className="text-xs text-tertiary">{value.source}</p>
        </div>
    ) : (
        <ul className="flex flex-col gap-2">
            {value.items.map((it, i) => (
                <li key={`${it.text}-${i}`} className="text-sm text-secondary">
                    {it.text} <span className="text-xs text-tertiary">({it.source})</span>
                </li>
            ))}
        </ul>
    );

const PartCard = ({ data, view, delay }: { data: DocumentsData; view: SummaryPartView; delay: number }) => {
    const [editing, setEditing] = useState(false);
    const [text, setText] = useState(asEditable(view.value));
    const [pending, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const wasList = view.value?.kind === "list" || ["deliverables", "milestones", "dates", "budget", "people", "assumptions", "exclusions"].includes(view.part);

    const save = (value: PartValue | null) =>
        start(async () => {
            if (data.preview) return setEditing(false);
            const r = await correctSummaryAction(data.projectId, view.part, value);
            if (r.ok) setEditing(false);
            setError(r.ok ? null : r.message);
        });

    const toValue = (): PartValue | null => {
        const t = text.trim();
        if (!t) return null;
        return wasList
            ? {
                  kind: "list",
                  items: t
                      .split("\n")
                      .map((l) => l.trim())
                      .filter(Boolean)
                      .map((l) => ({ text: l, source: "Checked by PM" })),
              }
            : { kind: "text", text: t, source: "Checked by PM" };
    };

    return (
        <SectionCard
            title={SUMMARY_LABELS[view.part]}
            className="hw-rise"
            action={
                <div className="flex items-center gap-2">
                    {view.checkedByPm && (
                        <Chip className="ring-success_subtle bg-success-primary text-success-primary">
                            <CheckCircle className="size-3" /> Checked by PM
                        </Chip>
                    )}
                    {data.isPm && !editing && (
                        <Button
                            size="sm"
                            color="link-color"
                            iconLeading={Edit05}
                            onClick={() => setEditing(true)}
                            aria-label={`Correct ${SUMMARY_LABELS[view.part]}`}
                        >
                            Correct
                        </Button>
                    )}
                </div>
            }
        >
            <div style={{ animationDelay: `${delay * 60}ms` }}>
                {view.conflict ? (
                    <div className="flex flex-col gap-3">
                        <p className="flex items-center gap-1.5 text-sm font-semibold text-warning-primary">
                            <AlertTriangle className="size-4" /> The new document says something different. Choose one.
                        </p>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="rounded-lg bg-secondary p-3 ring-1 ring-secondary ring-inset">
                                <p className="mb-1 text-xs font-semibold text-tertiary">Your correction</p>
                                <PartValueView value={view.conflict.pm} />
                            </div>
                            <div className="rounded-lg bg-secondary p-3 ring-1 ring-secondary ring-inset">
                                <p className="mb-1 text-xs font-semibold text-tertiary">The new reading</p>
                                <PartValueView value={view.conflict.ai} />
                            </div>
                        </div>
                        {data.isPm && (
                            <div className="flex gap-2">
                                <Button
                                    size="sm"
                                    color="secondary"
                                    isDisabled={pending}
                                    onClick={() =>
                                        start(async () => {
                                            if (data.preview) return;
                                            const r = await keepCorrectionAction(data.projectId, view.part);
                                            setError(r.ok ? null : r.message);
                                        })
                                    }
                                >
                                    Keep mine
                                </Button>
                                <Button size="sm" color="secondary" isDisabled={pending} onClick={() => save(null)}>
                                    Use the new reading
                                </Button>
                            </div>
                        )}
                    </div>
                ) : editing ? (
                    <div className="flex flex-col gap-3">
                        <TextArea
                            aria-label={`Correct ${SUMMARY_LABELS[view.part]}`}
                            value={text}
                            onChange={setText}
                            rows={wasList ? 6 : 8}
                            hint={wasList ? "One item per line." : undefined}
                        />
                        <div className="flex flex-wrap gap-2">
                            <Button size="sm" isDisabled={pending} onClick={() => save(toValue())}>
                                Save correction
                            </Button>
                            <Button size="sm" color="secondary" onClick={() => setEditing(false)}>
                                Cancel
                            </Button>
                            {view.checkedByPm && (
                                <Button size="sm" color="tertiary" isDisabled={pending} onClick={() => save(null)}>
                                    Go back to what AI read
                                </Button>
                            )}
                        </div>
                    </div>
                ) : (
                    <PartValueView value={view.value} />
                )}
                {error && (
                    <div className="mt-3">
                        <FormAlert>{error}</FormAlert>
                    </div>
                )}
            </div>
        </SectionCard>
    );
};
