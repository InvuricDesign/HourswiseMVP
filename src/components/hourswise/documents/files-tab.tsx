"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { AlertCircle, CheckCircle, Eye, File06, Lock01, RefreshCw01, Stars02, Trash01, UploadCloud02, XClose } from "@untitledui/icons";
import {
    readDocumentsAction,
    restoreDocumentAction,
    setDocumentDetailsAction,
    setUploadersAction,
    uploadDocumentAction,
} from "@/app/(app)/projects/[id]/documents/actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { Select, Sheet } from "@/components/hourswise/people/people-kit";
import { GhostTable, PreviewEmptyState } from "@/components/hourswise/previews";
import { AIUnavailableNotice, InlineSpinner } from "@/components/hourswise/states";
import { ACCEPT_ATTRIBUTE, checkFile, formatBytes } from "@/lib/files";
import { suggestDocType } from "@/server/domain/document-reading";
import { DOC_TYPES, DOC_TYPE_LABELS, type DocType } from "@/server/domain/documents";
import { cx } from "@/utils/cx";
import { Chip, type DocumentsData, READ_LABELS, SectionCard, dayLabel } from "./documents-kit";

type QueueItem = {
    key: string;
    file: File;
    docType: DocType;
    status: "waiting" | "uploading" | "done" | "failed" | "duplicate";
    message?: string;
    duplicateOf?: { id: string; title: string };
};

const typeOptions = DOC_TYPES.map((t) => ({ value: t, label: DOC_TYPE_LABELS[t] }));

/** Files tab (M06.01 to M06.04): upload, types, versions, visibility, AI read status, Read with AI. */
export const FilesTab = ({ data, onRead }: { data: DocumentsData; onRead: () => void }) => {
    const input = useRef<HTMLInputElement>(null);
    const [dragging, setDragging] = useState(false);
    const [queue, setQueue] = useState<QueueItem[]>([]);
    const [readOpen, setReadOpen] = useState(false);

    const update = (key: string, patch: Partial<QueueItem>) => setQueue((q) => q.map((i) => (i.key === key ? { ...i, ...patch } : i)));

    const send = async (item: QueueItem, choice: { asVersionOf?: string; keepBoth?: boolean } = {}) => {
        if (data.preview) {
            // Gallery: the same answers as the server, without saving anything.
            const same = data.documents.find((d) => d.title.toLowerCase() === item.file.name.toLowerCase());
            if (same && !choice.asVersionOf && !choice.keepBoth)
                return update(item.key, { status: "duplicate", duplicateOf: { id: same.id, title: same.title } });
            return update(item.key, {
                status: "done",
                message: choice.asVersionOf ? `Added as version ${same ? same.version + 1 : 2} of ${item.file.name}.` : "Uploaded.",
            });
        }
        update(item.key, { status: "uploading", message: undefined });
        const form = new FormData();
        form.set("file", item.file);
        form.set("docType", item.docType);
        if (choice.asVersionOf) form.set("asVersionOf", choice.asVersionOf);
        if (choice.keepBoth) form.set("keepBoth", "1");
        try {
            const r = await uploadDocumentAction(data.projectId, form);
            if (!r.ok) return update(item.key, { status: "failed", message: r.message });
            if (r.outcome.kind === "duplicate")
                return update(item.key, { status: "duplicate", duplicateOf: { id: r.outcome.documentId, title: r.outcome.title } });
            update(item.key, {
                status: "done",
                message: r.outcome.kind === "version" ? `Added as version ${r.outcome.version} of ${r.outcome.title}.` : "Uploaded.",
            });
        } catch {
            update(item.key, { status: "failed", message: "The upload was interrupted. Nothing half uploaded was kept." });
        }
    };

    const add = (list: FileList | null) => {
        if (!list || list.length === 0) return;
        const items: QueueItem[] = Array.from(list).map((file) => {
            const problem = checkFile(file.name, file.size);
            return {
                key: `${file.name}:${file.size}:${Math.random()}`,
                file,
                docType: suggestDocType(file.name),
                status: problem ? "failed" : "waiting",
                message: problem ?? undefined,
            };
        });
        setQueue((q) => [...q.filter((i) => i.status !== "done"), ...items]);
        // Files go one after another so each has its own progress; a rejected file doesn't stop the others.
        void (async () => {
            for (const item of items.filter((i) => i.status === "waiting")) await send(item);
        })();
    };

    const empty = data.documents.length === 0 && queue.length === 0;

    return (
        <div className="flex flex-col gap-6">
            {data.canUpload ? (
                <div
                    onDragOver={(e) => {
                        e.preventDefault();
                        setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(e) => {
                        e.preventDefault();
                        setDragging(false);
                        add(e.dataTransfer.files);
                    }}
                    className={cx(
                        "flex hw-rise flex-wrap items-center gap-4 rounded-xl border border-dashed px-5 py-5 transition",
                        dragging ? "border-brand bg-brand-primary/40" : "border-primary bg-secondary/40",
                    )}
                >
                    <span className="flex size-10 items-center justify-center rounded-lg bg-primary text-fg-quaternary shadow-xs ring-1 ring-secondary">
                        <UploadCloud02 className="size-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-primary">Drop files here to upload</p>
                        <p className="text-sm text-tertiary">
                            PDF, Word, Excel, PowerPoint, images, text, CSV or ZIP, up to 50 MB each. Several at once is fine.
                        </p>
                    </div>
                    <input
                        ref={input}
                        type="file"
                        multiple
                        accept={ACCEPT_ATTRIBUTE}
                        className="sr-only"
                        aria-label="Choose files to upload"
                        onChange={(e) => add(e.target.files)}
                    />
                    <Button size="sm" color="secondary" iconLeading={UploadCloud02} onClick={() => input.current?.click()}>
                        Upload
                    </Button>
                </div>
            ) : (
                <p className="flex items-center gap-2 text-sm text-tertiary">
                    <Lock01 className="size-4" />{" "}
                    {data.canWork ? "Only PMs upload documents on this project." : "You can read documents here but not change them."}
                </p>
            )}

            {queue.length > 0 && (
                <ul className="flex flex-col divide-y divide-secondary rounded-xl ring-1 ring-secondary" aria-label="Uploads">
                    {queue.map((item) => (
                        <li key={item.key} className="flex flex-wrap items-center gap-3 px-4 py-3">
                            <span className="flex size-8 items-center justify-center text-fg-quaternary">
                                {item.status === "uploading" ? (
                                    <InlineSpinner />
                                ) : item.status === "done" ? (
                                    <CheckCircle className="size-5 text-fg-success-primary" />
                                ) : item.status === "failed" ? (
                                    <AlertCircle className="size-5 text-fg-error-primary" />
                                ) : (
                                    <File06 className="size-5" />
                                )}
                            </span>
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-medium text-primary">{item.file.name}</p>
                                <p className={cx("text-xs", item.status === "failed" ? "text-error-primary" : "text-tertiary")}>
                                    {item.status === "duplicate"
                                        ? `${item.duplicateOf!.title} already exists. Upload as a new version, or keep both?`
                                        : item.status === "uploading"
                                          ? `Uploading ${formatBytes(item.file.size)}…`
                                          : item.status === "failed"
                                            ? `Failed. ${item.message ?? ""}`
                                            : (item.message ?? formatBytes(item.file.size))}
                                </p>
                            </div>
                            {(item.status === "waiting" || item.status === "duplicate") && (
                                <Select
                                    value={item.docType}
                                    onChange={(v) => update(item.key, { docType: v as DocType })}
                                    options={typeOptions}
                                    className="w-40"
                                />
                            )}
                            {item.status === "duplicate" && (
                                <>
                                    <Button size="sm" color="secondary" onClick={() => send(item, { asVersionOf: item.duplicateOf!.id })}>
                                        New version
                                    </Button>
                                    <Button size="sm" color="tertiary" onClick={() => send(item, { keepBoth: true })}>
                                        Keep both
                                    </Button>
                                </>
                            )}
                            {item.status === "failed" && checkFile(item.file.name, item.file.size) === null && (
                                <Button size="sm" color="secondary" iconLeading={RefreshCw01} onClick={() => send(item)}>
                                    Retry
                                </Button>
                            )}
                            {item.status !== "uploading" && (
                                <button
                                    type="button"
                                    aria-label={`Dismiss ${item.file.name}`}
                                    onClick={() => setQueue((q) => q.filter((i) => i.key !== item.key))}
                                    className="flex size-8 items-center justify-center rounded-md text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-secondary"
                                >
                                    <XClose className="size-4" />
                                </button>
                            )}
                        </li>
                    ))}
                </ul>
            )}

            {empty ? (
                <PreviewEmptyState
                    icon={File06}
                    title="No documents yet"
                    description="Keep the SOW, PRD, proposal and contract here, typed and versioned, so everyone works from the current file."
                    actions={
                        data.canUpload && (
                            <Button size="md" iconLeading={UploadCloud02} onClick={() => input.current?.click()}>
                                Upload documents
                            </Button>
                        )
                    }
                    preview={<GhostTable rows={4} />}
                />
            ) : (
                data.documents.length > 0 && (
                    <SectionCard
                        title="Documents"
                        action={
                            data.canWork &&
                            (data.ai.available ? (
                                <button
                                    type="button"
                                    onClick={() => setReadOpen(true)}
                                    className="inline-flex items-center gap-2 rounded-lg hw-gradient px-3.5 py-2 text-sm font-semibold text-white shadow-xs transition hover:opacity-90"
                                >
                                    <Stars02 className="size-4" /> Read with AI
                                </button>
                            ) : (
                                <span className="text-sm text-tertiary">{data.ai.note}</span>
                            ))
                        }
                        className="hw-rise"
                    >
                        <div className="-mx-5 -mb-5 overflow-x-auto">
                            <table className="w-full min-w-[760px] text-left text-sm">
                                <thead className="border-y border-secondary bg-secondary text-xs text-tertiary">
                                    <tr>
                                        <th className="py-2.5 pr-3 pl-5 font-medium">Document</th>
                                        <th className="px-3 py-2.5 font-medium">Type</th>
                                        <th className="px-3 py-2.5 font-medium">Version</th>
                                        <th className="px-3 py-2.5 font-medium">Visibility</th>
                                        <th className="px-3 py-2.5 font-medium">AI</th>
                                        <th className="py-2.5 pr-5 pl-3 text-right font-medium">Updated</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-secondary">
                                    {data.documents.map((d) => (
                                        <DocumentRowView key={d.id} data={data} d={d} />
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </SectionCard>
                )
            )}

            {data.isPm && data.deleted.length > 0 && (
                <SectionCard title="Deleted in the last 30 days" className="hw-rise">
                    <ul className="flex flex-col gap-2">
                        {data.deleted.map((d) => (
                            <RestoreRow key={d.id} projectId={data.projectId} doc={d} preview={data.preview} />
                        ))}
                    </ul>
                </SectionCard>
            )}

            {data.isPm && <UploadersSetting data={data} />}

            {readOpen && <ReadDialog data={data} onClose={() => setReadOpen(false)} onDone={onRead} />}
        </div>
    );
};

const DocumentRowView = ({ data, d }: { data: DocumentsData; d: DocumentsData["documents"][number] }) => {
    const [pending, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const canEdit = data.canWork && (d.mine || data.isPm);
    const read = READ_LABELS[d.readState];
    return (
        <tr className="group transition hover:bg-primary_hover">
            <td className="py-3 pr-3 pl-5">
                <a href={`/projects/${data.projectId}/documents/${d.id}`} className="flex items-center gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-fg-quaternary ring-1 ring-secondary">
                        <File06 className="size-[18px]" />
                    </span>
                    <span className="min-w-0">
                        <span className="block truncate font-medium text-primary group-hover:underline">{d.title}</span>
                        <span className="block truncate text-xs text-tertiary">
                            {formatBytes(d.sizeBytes)} · {d.uploadedByName ?? "Someone"}
                            {d.fromClient ? "  ·  From client" : ""}
                        </span>
                    </span>
                </a>
                {error && <p className="mt-1 text-xs text-error-primary">{error}</p>}
            </td>
            <td className="px-3 py-3">
                {canEdit ? (
                    <Select
                        value={d.docType}
                        disabled={pending || data.preview}
                        onChange={(v) =>
                            start(async () => {
                                const r = await setDocumentDetailsAction(data.projectId, d.id, null, v as DocType);
                                setError(r.ok ? null : r.message);
                            })
                        }
                        options={typeOptions}
                        className="w-36"
                    />
                ) : (
                    <span className="text-secondary">{DOC_TYPE_LABELS[d.docType]}</span>
                )}
            </td>
            <td className="px-3 py-3 text-secondary">{d.version > 1 ? `v${d.version} (current)` : "v1"}</td>
            <td className="px-3 py-3">
                {d.visibility === "client" ? (
                    <Chip className="ring-success_subtle bg-success-primary text-success-primary">
                        <Eye className="size-3" /> Client visible
                    </Chip>
                ) : d.visibility === "restricted" ? (
                    <Chip className="ring-warning-200 bg-warning-primary text-warning-primary">
                        <Lock01 className="size-3" /> Budget holders only
                    </Chip>
                ) : (
                    <Chip className="bg-secondary text-secondary ring-secondary">
                        <Lock01 className="size-3" /> Internal only
                    </Chip>
                )}
            </td>
            <td className="px-3 py-3">
                <Chip className={read.tone}>{read.label}</Chip>
                {d.readReason && <p className="mt-1 max-w-56 text-xs text-tertiary">{d.readReason}</p>}
            </td>
            <td className="py-3 pr-5 pl-3 text-right text-tertiary">{dayLabel(d.updatedAt)}</td>
        </tr>
    );
};

const RestoreRow = ({ projectId, doc, preview }: { projectId: string; doc: { id: string; title: string; deletedAt: string }; preview?: boolean }) => {
    const [pending, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const left = Math.max(0, 30 - Math.floor((Date.now() - new Date(doc.deletedAt).getTime()) / 86_400_000));
    return (
        <li className="flex flex-wrap items-center gap-3 text-sm">
            <Trash01 className="size-4 text-fg-quaternary" />
            <span className="min-w-0 flex-1 truncate text-secondary">
                {doc.title} <span className="text-tertiary"> · {left} days left to restore</span>
            </span>
            {error && <span className="text-error-primary">{error}</span>}
            <Button
                size="sm"
                color="secondary"
                isDisabled={pending || preview}
                onClick={() =>
                    start(async () => {
                        const r = await restoreDocumentAction(projectId, doc.id);
                        setError(r.ok ? null : r.message);
                    })
                }
            >
                Restore
            </Button>
        </li>
    );
};

const UploadersSetting = ({ data }: { data: DocumentsData }) => {
    const [pending, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const [value, setValue] = useState(data.uploadersOverridden ? data.uploaders : "workspace");
    return (
        <SectionCard title="Who can upload on this project" className="hw-rise">
            <div className="flex flex-wrap items-center gap-3">
                <Select
                    value={value}
                    disabled={pending || data.preview}
                    onChange={(v) => {
                        setValue(v as typeof value);
                        start(async () => {
                            const r = await setUploadersAction(data.projectId, v as "pms_and_members" | "pms_only" | "workspace");
                            setError(r.ok ? null : r.message);
                        });
                    }}
                    options={[
                        { value: "workspace", label: "Workspace default" },
                        { value: "pms_and_members", label: "PMs and Team Members" },
                        { value: "pms_only", label: "PMs only" },
                    ]}
                    className="w-64"
                />
                <p className="text-sm text-tertiary">Team Members never delete other people's documents.</p>
            </div>
            {error && (
                <div className="mt-3">
                    <FormAlert>{error}</FormAlert>
                </div>
            )}
        </SectionCard>
    );
};

/** Read with AI (M06.04): choose documents; SOW, PRD and proposal are preselected; each version is read once. */
const ReadDialog = ({ data, onClose, onDone }: { data: DocumentsData; onClose: () => void; onDone: () => void }) => {
    const readable = data.readChoices.filter((c) => c.state !== "unreadable");
    const [chosen, setChosen] = useState<Set<string>>(new Set(readable.filter((c) => c.preselected && c.state !== "read").map((c) => c.id)));
    const [pending, start] = useTransition();
    const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
    const count = useMemo(() => [...chosen].filter((id) => readable.find((c) => c.id === id)?.state !== "read").length, [chosen, readable]);

    const run = () =>
        start(async () => {
            if (data.preview) return;
            try {
                const r = await readDocumentsAction(data.projectId, [...chosen]);
                if (!r.ok) return setResult({ ok: false, message: r.message });
                setResult({
                    ok: true,
                    message: [
                        r.read ? `Read ${r.read} document${r.read === 1 ? "" : "s"}.` : "Nothing new to read.",
                        r.reused ? `${r.reused} already read, reused at no cost.` : null,
                        r.failed.length ? `Not read: ${r.failed.join("; ")}` : null,
                    ]
                        .filter(Boolean)
                        .join(" "),
                });
                onDone();
            } catch {
                setResult({ ok: false, message: "AI couldn't finish this. Your documents are safe. Try again, or work without the summary." });
            }
        });

    return (
        <Sheet
            open
            onClose={onClose}
            title="Read with AI"
            description="Hourswise reads each document once and keeps what it understood: scope, dates, budget, people, requirements and gaps. Later steps reuse it at no cost."
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        {result?.ok ? "Close" : "Cancel"}
                    </Button>
                    {!result?.ok && (
                        <button
                            type="button"
                            onClick={run}
                            disabled={pending || chosen.size === 0}
                            className="inline-flex items-center gap-2 rounded-lg hw-gradient px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:opacity-90 disabled:opacity-60"
                        >
                            {pending ? <InlineSpinner label="Reading" /> : <Stars02 className="size-4" />}
                            {pending ? `Reading ${count || chosen.size} document${(count || chosen.size) === 1 ? "" : "s"}…` : "Read"}
                        </button>
                    )}
                </>
            }
        >
            <ul className="flex flex-col gap-2">
                {data.readChoices.map((c) => (
                    <li key={c.id}>
                        <label
                            className={cx(
                                "flex items-center gap-3 rounded-lg px-3 py-2.5 ring-1 ring-secondary ring-inset",
                                c.state === "unreadable" && "opacity-60",
                            )}
                        >
                            <input
                                type="checkbox"
                                className="size-4 accent-brand-600"
                                disabled={c.state === "unreadable" || pending}
                                checked={chosen.has(c.id)}
                                onChange={(e) =>
                                    setChosen((s) => {
                                        const n = new Set(s);
                                        if (e.target.checked) n.add(c.id);
                                        else n.delete(c.id);
                                        return n;
                                    })
                                }
                            />
                            <span className="min-w-0 flex-1 truncate text-sm text-primary">{c.title}</span>
                            <span className="text-xs text-tertiary">{DOC_TYPE_LABELS[c.docType]}</span>
                            <Chip className={READ_LABELS[c.state].tone}>{READ_LABELS[c.state].label}</Chip>
                        </label>
                    </li>
                ))}
            </ul>
            {pending && <p className="text-sm text-tertiary">Most documents take under 30 seconds each. You can keep this open or come back later.</p>}
            {result && (result.ok ? <FormAlert tone="success">{result.message}</FormAlert> : <AIUnavailableNotice message={result.message} onRetry={run} />)}
        </Sheet>
    );
};
