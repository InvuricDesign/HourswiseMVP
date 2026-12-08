"use client";

import { useRef, useState, useTransition } from "react";
import { ArrowLeft, Download01, Edit05, Eye, File06, Lock01, RefreshCcw01, Stars02, SwitchHorizontal01, Trash01, UploadCloud02 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import {
    compareVersionsAction,
    deleteDocumentAction,
    documentAudienceAction,
    fileLinkAction,
    readDocumentsAction,
    restoreVersionAction,
    setDocumentDetailsAction,
    setVisibilityAction,
    uploadDocumentAction,
} from "@/app/(app)/projects/[id]/documents/actions";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { FormAlert } from "@/components/hourswise/forms";
import { Select, Sheet } from "@/components/hourswise/people/people-kit";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { AIUnavailableNotice, InlineSpinner } from "@/components/hourswise/states";
import { ACCEPT_ATTRIBUTE, checkFile, formatBytes } from "@/lib/files";
import { DOC_TYPES, DOC_TYPE_LABELS, type DocType, type DocumentVersion, type ReadState } from "@/server/domain/documents";
import { cx } from "@/utils/cx";
import { Chip, READ_LABELS, SectionCard, dayLabel } from "./documents-kit";

export type DocumentPageProps = {
    projectId: string;
    projectName: string;
    doc: { id: string; title: string; docType: DocType; visibility: "internal" | "client" | "restricted"; fromClient: boolean; mine: boolean };
    versions: DocumentVersion[];
    read: { state: ReadState; reason: string | null };
    canWork: boolean;
    isPm: boolean;
    /** Budget holders may restrict a document to budget holders (budget visibility). */
    canRestrict?: boolean;
    canUpload: boolean;
    ai: { available: boolean; note?: string };
    preview: { kind: "pdf" | "image" | "text" | "none"; url: string | null; text: string | null };
    /** Design gallery: nothing is saved. */
    gallery?: boolean;
};

type Difference = { area: string; summary: string; before: string | null; after: string | null; whereBefore: string | null; whereAfter: string | null };
const AREA_LABEL: Record<string, string> = { scope: "Scope", dates: "Dates", budget: "Budget", deliverables: "Deliverables", requirements: "Requirements" };

/** Document page (M06.02, M06.03): preview, versions, visibility, Read with AI and What changed. */
export const DocumentPage = (p: DocumentPageProps) => {
    const router = useRouter();
    const current = p.versions[0];
    const canEdit = p.canWork && (p.doc.mine || p.isPm);
    const [pending, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const [title, setTitle] = useState(p.doc.title);
    const [editingTitle, setEditingTitle] = useState(false);
    const [dialog, setDialog] = useState<null | "share" | "delete" | "version">(null);
    const [audience, setAudience] = useState<string[] | null>(null);
    const [readMsg, setReadMsg] = useState<{ ok: boolean; text: string } | null>(null);

    const run = (fn: () => Promise<{ ok: boolean; message?: string }>, after?: () => void) =>
        start(async () => {
            if (p.gallery) return after?.();
            const r = await fn().catch(() => ({ ok: false, message: "We couldn't reach Hourswise. Try again." }));
            setError(r.ok ? null : (r.message ?? "Something went wrong."));
            if (r.ok) {
                after?.();
                router.refresh();
            }
        });

    const open = (versionId: string, download: boolean) =>
        start(async () => {
            if (p.gallery) return;
            const r = await fileLinkAction(versionId, download);
            if (!r.ok) return setError(r.message);
            if (download) window.location.href = r.url;
            else window.open(r.url, "_blank", "noopener");
        });

    const askShare = () =>
        start(async () => {
            setDialog("share");
            setAudience(p.gallery ? ["Charito Lind", "Jonas Berg"] : await documentAudienceAction(p.projectId));
        });

    const read = () =>
        start(async () => {
            if (p.gallery) return;
            const r = await readDocumentsAction(p.projectId, [p.doc.id]).catch(() => ({
                ok: false as const,
                reason: "network",
                message: "We couldn't reach Hourswise. Try again.",
            }));
            setReadMsg(
                r.ok
                    ? { ok: true, text: r.read ? "Read. The project summary is up to date." : "Already read. Nothing new to pay for." }
                    : { ok: false, text: r.message },
            );
            if (r.ok) router.refresh();
        });

    const read_ = READ_LABELS[p.read.state];

    return (
        <>
            {!p.gallery && <ProjectHeader projectId={p.projectId} projectName={p.projectName} active="documents" />}
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-8 pb-16 lg:px-8">
                <a
                    href={`/projects/${p.projectId}/documents`}
                    className="flex w-max items-center gap-1.5 text-sm font-semibold text-tertiary transition hover:text-secondary"
                >
                    <ArrowLeft className="size-4" /> All documents
                </a>
                <div className="flex hw-rise flex-wrap items-start gap-4">
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-secondary text-fg-quaternary ring-1 ring-secondary">
                        <File06 className="size-6" />
                    </span>
                    <div className="min-w-0 flex-1">
                        {editingTitle ? (
                            <div className="flex flex-wrap items-center gap-2">
                                <Input aria-label="Document name" value={title} onChange={setTitle} className="min-w-72" autoFocus />
                                <Button
                                    size="sm"
                                    isDisabled={!title.trim() || pending}
                                    onClick={() =>
                                        run(
                                            () => setDocumentDetailsAction(p.projectId, p.doc.id, title, null),
                                            () => setEditingTitle(false),
                                        )
                                    }
                                >
                                    Save
                                </Button>
                                <Button size="sm" color="secondary" onClick={() => setEditingTitle(false)}>
                                    Cancel
                                </Button>
                            </div>
                        ) : (
                            <h1 className="flex items-center gap-2 font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] break-all text-primary">
                                {title}
                                {canEdit && (
                                    <button
                                        type="button"
                                        aria-label="Rename"
                                        onClick={() => setEditingTitle(true)}
                                        className="text-fg-quaternary transition hover:text-fg-secondary"
                                    >
                                        <Edit05 className="size-5" />
                                    </button>
                                )}
                            </h1>
                        )}
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-tertiary">
                            <span>
                                Version {current?.version ?? 1} · {current ? formatBytes(current.sizeBytes) : ""} · {current?.uploadedByName ?? "Someone"},{" "}
                                {current ? dayLabel(current.createdAt) : ""}
                            </span>
                            {p.doc.visibility === "client" ? (
                                <Chip className="ring-success_subtle bg-success-primary text-success-primary">
                                    <Eye className="size-3" /> Client visible
                                </Chip>
                            ) : p.doc.visibility === "restricted" ? (
                                <Chip className="ring-warning-200 bg-warning-primary text-warning-primary">
                                    <Lock01 className="size-3" /> Budget holders only
                                </Chip>
                            ) : (
                                <Chip className="bg-secondary text-secondary ring-secondary">
                                    <Lock01 className="size-3" /> Internal only
                                </Chip>
                            )}
                            <Chip className={read_.tone}>{read_.label}</Chip>
                            {p.doc.fromClient && <Chip className="bg-secondary text-secondary ring-secondary">From client</Chip>}
                        </div>
                        {p.read.reason && <p className="mt-1 text-sm text-tertiary">{p.read.reason}</p>}
                    </div>
                    <div className="flex flex-wrap gap-2">
                        {current && (
                            <Button size="sm" color="secondary" iconLeading={Download01} onClick={() => open(current.id, true)}>
                                Download
                            </Button>
                        )}
                        {p.canUpload && (
                            <Button size="sm" color="secondary" iconLeading={UploadCloud02} onClick={() => setDialog("version")}>
                                Upload new version
                            </Button>
                        )}
                    </div>
                </div>

                {error && <FormAlert>{error}</FormAlert>}

                <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
                    <div className="flex min-w-0 flex-col gap-6">
                        <SectionCard title="Preview" className="hw-rise">
                            {p.preview.kind === "pdf" && p.preview.url ? (
                                <iframe title={`Preview of ${title}`} src={p.preview.url} className="h-[70vh] w-full rounded-lg ring-1 ring-secondary" />
                            ) : p.preview.kind === "image" && p.preview.url ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={p.preview.url} alt={title} className="max-h-[70vh] w-full rounded-lg object-contain ring-1 ring-secondary" />
                            ) : p.preview.kind === "text" && p.preview.text ? (
                                <pre className="max-h-[70vh] overflow-auto rounded-lg bg-secondary p-4 font-body text-sm leading-6 whitespace-pre-wrap text-secondary ring-1 ring-secondary ring-inset">
                                    {p.preview.text}
                                </pre>
                            ) : (
                                <p className="text-sm text-tertiary">No preview for this type. Download it to open.</p>
                            )}
                        </SectionCard>

                        <WhatChanged p={p} />
                    </div>

                    <aside className="flex flex-col gap-6">
                        <SectionCard title="Details" className="hw-rise">
                            <div className="flex flex-col gap-4">
                                <Select
                                    label="Type"
                                    value={p.doc.docType}
                                    disabled={!canEdit || pending}
                                    onChange={(v) => run(() => setDocumentDetailsAction(p.projectId, p.doc.id, null, v as DocType))}
                                    options={DOC_TYPES.map((t) => ({ value: t, label: DOC_TYPE_LABELS[t] }))}
                                />
                                <div className="flex flex-col gap-1.5">
                                    <span className="text-sm font-medium text-secondary">Who can see it</span>
                                    {p.isPm && !p.doc.fromClient && p.doc.visibility === "restricted" ? (
                                        p.canRestrict ? (
                                            <Button
                                                size="sm"
                                                color="secondary"
                                                iconLeading={Lock01}
                                                isDisabled={pending}
                                                onClick={() => run(() => setVisibilityAction(p.projectId, p.doc.id, "internal"))}
                                            >
                                                Lift the restriction
                                            </Button>
                                        ) : (
                                            <p className="text-sm text-tertiary">Budget holders only.</p>
                                        )
                                    ) : p.isPm && !p.doc.fromClient ? (
                                        p.doc.visibility === "internal" ? (
                                            <Button size="sm" color="secondary" iconLeading={Eye} onClick={askShare} isDisabled={pending}>
                                                Make client visible
                                            </Button>
                                        ) : (
                                            <Button
                                                size="sm"
                                                color="secondary"
                                                iconLeading={Lock01}
                                                isDisabled={pending}
                                                onClick={() => run(() => setVisibilityAction(p.projectId, p.doc.id, "internal"))}
                                            >
                                                Make internal only
                                            </Button>
                                        )
                                    ) : (
                                        <p className="text-sm text-tertiary">
                                            {p.doc.fromClient
                                                ? "The client gave this file, so it stays visible to them."
                                                : p.doc.visibility === "client"
                                                  ? "Client visible."
                                                  : "Internal only."}
                                        </p>
                                    )}
                                    {p.isPm && p.canRestrict && !p.doc.fromClient && p.doc.visibility === "internal" && (
                                        <Button
                                            size="sm"
                                            color="tertiary"
                                            iconLeading={Lock01}
                                            isDisabled={pending}
                                            onClick={() => run(() => setVisibilityAction(p.projectId, p.doc.id, "restricted"))}
                                        >
                                            Restrict to budget holders
                                        </Button>
                                    )}
                                    <p className="text-xs text-quaternary">
                                        {p.doc.visibility === "restricted"
                                            ? "Only the people who see this project's budget can open this file. Everyone on the project still gets its scope, requirements and dates; the fee stays hidden."
                                            : "Applies to every version."}
                                    </p>
                                </div>
                                {p.canWork && (
                                    <div className="flex flex-col gap-1.5">
                                        <span className="text-sm font-medium text-secondary">Hourswise's reading</span>
                                        {p.ai.available ? (
                                            <button
                                                type="button"
                                                onClick={read}
                                                disabled={pending || p.read.state === "read" || p.read.state === "unreadable" || p.read.state === "not_project"}
                                                className="inline-flex w-max items-center gap-2 rounded-lg hw-gradient px-3.5 py-2 text-sm font-semibold text-white shadow-xs transition hover:opacity-90 disabled:opacity-50"
                                            >
                                                {pending ? <InlineSpinner label="Reading" /> : <Stars02 className="size-4" />}
                                                {p.read.state === "outdated" ? "Read again" : p.read.state === "read" ? "Read" : "Read with AI"}
                                            </button>
                                        ) : (
                                            <p className="text-sm text-tertiary">{p.ai.note}</p>
                                        )}
                                        {readMsg && <p className={cx("text-sm", readMsg.ok ? "text-success-primary" : "text-error-primary")}>{readMsg.text}</p>}
                                    </div>
                                )}
                                {canEdit && (
                                    <Button size="sm" color="tertiary" iconLeading={Trash01} onClick={() => setDialog("delete")}>
                                        Delete document
                                    </Button>
                                )}
                            </div>
                        </SectionCard>

                        <SectionCard title="Versions" className="hw-rise">
                            <ol className="flex flex-col gap-3">
                                {p.versions.map((v, i) => (
                                    <li key={v.id} className="flex flex-col gap-1 rounded-lg p-3 ring-1 ring-secondary ring-inset">
                                        <div className="flex items-center gap-2">
                                            <span className="text-sm font-semibold text-primary">Version {v.version}</span>
                                            {i === 0 ? (
                                                <Chip className="ring-success_subtle bg-success-primary text-success-primary">Current</Chip>
                                            ) : (
                                                <Chip className="bg-secondary text-tertiary ring-secondary">Superseded</Chip>
                                            )}
                                        </div>
                                        <p className="truncate text-xs text-tertiary">
                                            {v.fileName} · {v.uploadedByName ?? "Someone"}, {dayLabel(v.createdAt)}
                                        </p>
                                        {v.note && <p className="text-sm text-secondary">"{v.note}"</p>}
                                        <div className="flex flex-wrap gap-3 pt-1">
                                            <button type="button" className="text-xs font-semibold text-brand-secondary" onClick={() => open(v.id, false)}>
                                                Open
                                            </button>
                                            <button type="button" className="text-xs font-semibold text-brand-secondary" onClick={() => open(v.id, true)}>
                                                Download
                                            </button>
                                            {i > 0 && p.canUpload && (
                                                <button
                                                    type="button"
                                                    className="flex items-center gap-1 text-xs font-semibold text-brand-secondary"
                                                    disabled={pending}
                                                    onClick={() => run(() => restoreVersionAction(p.projectId, v.id))}
                                                >
                                                    <RefreshCcw01 className="size-3" /> Restore
                                                </button>
                                            )}
                                        </div>
                                    </li>
                                ))}
                            </ol>
                        </SectionCard>
                    </aside>
                </div>
            </div>

            {dialog === "share" && (
                <Sheet
                    open
                    onClose={() => setDialog(null)}
                    title="Make this document client visible?"
                    description="It shows in the client portal with every version, now and future."
                    actions={
                        <>
                            <Button color="secondary" onClick={() => setDialog(null)}>
                                Cancel
                            </Button>
                            <Button
                                isDisabled={pending}
                                onClick={() =>
                                    run(
                                        () => setVisibilityAction(p.projectId, p.doc.id, "client"),
                                        () => setDialog(null),
                                    )
                                }
                            >
                                Make client visible
                            </Button>
                        </>
                    }
                >
                    {audience === null ? (
                        <InlineSpinner label="Checking who will see it" />
                    ) : audience.length ? (
                        <p className="text-sm text-secondary">
                            <span className="font-semibold text-primary">{audience.join(", ")}</span> will see it.
                        </p>
                    ) : (
                        <p className="text-sm text-secondary">No client users are on this project yet. Anyone you invite later will see it.</p>
                    )}
                </Sheet>
            )}
            {dialog === "delete" && (
                <Sheet
                    open
                    onClose={() => setDialog(null)}
                    title={`Delete ${title}?`}
                    description="It disappears from lists. The PM and Admins can restore it for 30 days."
                    actions={
                        <>
                            <Button color="secondary" onClick={() => setDialog(null)}>
                                Cancel
                            </Button>
                            <Button
                                color="primary-destructive"
                                isDisabled={pending}
                                onClick={() =>
                                    run(
                                        () => deleteDocumentAction(p.projectId, p.doc.id),
                                        () => router.push(`/projects/${p.projectId}/documents`),
                                    )
                                }
                            >
                                Delete
                            </Button>
                        </>
                    }
                />
            )}
            {dialog === "version" && <NewVersionDialog p={p} onClose={() => setDialog(null)} onDone={() => router.refresh()} />}
        </>
    );
};

const NewVersionDialog = ({ p, onClose, onDone }: { p: DocumentPageProps; onClose: () => void; onDone: () => void }) => {
    const input = useRef<HTMLInputElement>(null);
    const [file, setFile] = useState<File | null>(null);
    const [note, setNote] = useState("");
    const [pending, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const problem = file ? checkFile(file.name, file.size) : null;
    const send = () =>
        start(async () => {
            if (!file || p.gallery) return onClose();
            const form = new FormData();
            form.set("file", file);
            form.set("asVersionOf", p.doc.id);
            form.set("note", note);
            const r = await uploadDocumentAction(p.projectId, form).catch(() => ({ ok: false as const, message: "The upload was interrupted. Try again." }));
            if (!r.ok) return setError(r.message);
            onDone();
            onClose();
        });
    return (
        <Sheet
            open
            onClose={onClose}
            title="Upload a new version"
            description="The new file becomes Current; the old one stays as Superseded. If Hourswise read this document, the summary shows Outdated until it's read again."
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button isDisabled={!file || !!problem || pending} onClick={send}>
                        {pending ? <InlineSpinner label="Uploading" /> : "Upload"}
                    </Button>
                </>
            }
        >
            <input
                ref={input}
                type="file"
                accept={ACCEPT_ATTRIBUTE}
                className="sr-only"
                aria-label="Choose the new version"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <Button color="secondary" iconLeading={UploadCloud02} onClick={() => input.current?.click()}>
                {file ? file.name : "Choose file"}
            </Button>
            {problem && <p className="text-sm text-error-primary">{problem}</p>}
            <Input
                label="Note"
                value={note}
                onChange={setNote}
                placeholder="e.g. Client feedback round 2"
                maxLength={300}
                hint="Optional. Shown in Versions."
            />
            {error && <FormAlert>{error}</FormAlert>}
        </Sheet>
    );
};

/** What changed (M06.02): AI on request lists differences that matter; each offers Raise a change request (Spec C). */
const WhatChanged = ({ p }: { p: DocumentPageProps }) => {
    const [from, setFrom] = useState(p.versions[1]?.id ?? "");
    const [to, setTo] = useState(p.versions[0]?.id ?? "");
    const [pending, start] = useTransition();
    const [result, setResult] = useState<{ differences: Difference[] } | { error: string; texts?: { before: string | null; after: string | null } } | null>(
        null,
    );
    if (p.versions.length < 2) return null;
    const options = p.versions.map((v) => ({ value: v.id, label: `Version ${v.version}` }));

    const compare = () =>
        start(async () => {
            if (p.gallery) {
                setResult({
                    differences: [
                        {
                            area: "dates",
                            summary: "The end date moved from 30 April to 14 May 2027.",
                            before: "30 April 2027",
                            after: "14 May 2027",
                            whereBefore: "page 5",
                            whereAfter: "page 5",
                        },
                    ],
                });
                return;
            }
            const r = await compareVersionsAction(from, to).catch(() => ({
                ok: false as const,
                reason: "network",
                message: "We couldn't reach Hourswise. Try again.",
            }));
            setResult(r.ok ? { differences: r.differences } : { error: r.message, texts: "texts" in r ? r.texts : undefined });
        });

    return (
        <SectionCard title="What changed" className="hw-rise">
            <div className="flex flex-wrap items-end gap-3">
                <Select label="From" value={from} onChange={setFrom} options={options} className="w-36" />
                <Select label="To" value={to} onChange={setTo} options={options} className="w-36" />
                {p.ai.available ? (
                    <button
                        type="button"
                        onClick={compare}
                        disabled={pending || !from || !to || from === to}
                        className="inline-flex items-center gap-2 rounded-lg hw-gradient px-3.5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:opacity-90 disabled:opacity-50"
                    >
                        {pending ? <InlineSpinner label="Comparing" /> : <SwitchHorizontal01 className="size-4" />} Compare
                    </button>
                ) : (
                    <p className="text-sm text-tertiary">{p.ai.note} Open both versions to compare them.</p>
                )}
            </div>
            {result && "differences" in result && (
                <div className="mt-4 flex flex-col gap-3">
                    {result.differences.length === 0 ? (
                        <p className="text-sm text-tertiary">
                            Nothing that matters to the project changed: scope, dates, budget, deliverables and requirements are the same.
                        </p>
                    ) : (
                        result.differences.map((d, i) => (
                            <div key={`${d.summary}-${i}`} className="flex flex-col gap-1.5 rounded-lg p-3 ring-1 ring-secondary ring-inset">
                                <div className="flex flex-wrap items-center gap-2">
                                    <Chip className="bg-secondary text-secondary ring-secondary">{AREA_LABEL[d.area] ?? d.area}</Chip>
                                    <p className="min-w-0 flex-1 text-sm text-primary">{d.summary}</p>
                                </div>
                                {(d.before || d.after) && (
                                    <p className="text-xs text-tertiary">
                                        {d.before && `Before: ${d.before}${d.whereBefore ? ` (${d.whereBefore})` : ""}`}
                                        {d.before && d.after && "  ·  "}
                                        {d.after && `After: ${d.after}${d.whereAfter ? ` (${d.whereAfter})` : ""}`}
                                    </p>
                                )}
                                {p.canWork && (
                                    <div className="flex items-center gap-2">
                                        <Button
                                            size="sm"
                                            color="secondary"
                                            href={
                                                p.gallery
                                                    ? "#"
                                                    : `/projects/${p.projectId}/changes/new?doc=${p.doc.id}&title=${encodeURIComponent(d.summary.slice(0, 200))}&detail=${encodeURIComponent(
                                                          [
                                                              d.before && `Before: ${d.before}${d.whereBefore ? ` (${d.whereBefore})` : ""}`,
                                                              d.after && `After: ${d.after}${d.whereAfter ? ` (${d.whereAfter})` : ""}`,
                                                          ]
                                                              .filter(Boolean)
                                                              .join("\n")
                                                              .slice(0, 1500),
                                                      )}`
                                            }
                                        >
                                            Raise a change request
                                        </Button>
                                    </div>
                                )}
                            </div>
                        ))
                    )}
                </div>
            )}
            {result && "error" in result && (
                <div className="mt-4 flex flex-col gap-3">
                    <AIUnavailableNotice message={result.error} onRetry={compare} />
                    {result.texts && (result.texts.before || result.texts.after) && (
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                            {[result.texts.before, result.texts.after].map((t, i) => (
                                <pre
                                    key={i}
                                    className="max-h-96 overflow-auto rounded-lg bg-secondary p-3 font-body text-xs leading-5 whitespace-pre-wrap text-secondary ring-1 ring-secondary ring-inset"
                                >
                                    {t ?? "No text to show for this version. Open it instead."}
                                </pre>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </SectionCard>
    );
};
