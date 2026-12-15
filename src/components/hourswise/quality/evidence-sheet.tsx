"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addEvidenceAction, evidenceFileLinkAction, removeEvidenceAction, reviewEvidenceAction } from "@/app/(app)/quality-actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { Pill, Sheet } from "@/components/hourswise/people/people-kit";
import { EvidencePill, Label, area, day, field, unreachable } from "@/components/hourswise/quality/quality-kit";
import { ACCEPT_WITH_VIDEO } from "@/lib/files";
import { evidenceState } from "@/server/domain/quality";
import type { QualityView } from "@/server/services/quality-service";

const KIND_WORDS = { file: "File", link: "Link", test_run: "Test run", demo: "Demo" } as const;
const STATUS_WORDS = { submitted: "Waiting for the PM", verified: "Verified", sent_back: "Sent back" } as const;

/**
 * Evidence on a task or deliverable (M16.02): a file, a link, a test run or a demo, with a note. The PM verifies
 * it or sends it back with a comment. When the project needs evidence, Done waits for it.
 */
export const EvidenceSheet = ({
    projectId,
    view,
    itemId,
    preview,
    onClose,
}: {
    projectId: string;
    view: QualityView;
    itemId: string;
    preview: boolean;
    onClose: () => void;
}) => {
    const router = useRouter();
    const [busy, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const [kind, setKind] = useState<"file" | "link" | "test_run" | "demo">("file");
    const [link, setLink] = useState("");
    const [note, setNote] = useState("");
    const [file, setFile] = useState<File | null>(null);
    const [runId, setRunId] = useState("");
    const [demoId, setDemoId] = useState("");
    const [backFor, setBackFor] = useState<string | null>(null);
    const [comment, setComment] = useState("");
    const item = view.items.find((i) => i.id === itemId);
    const evidence = view.evidence.filter((e) => e.planItemId === itemId);
    const runs = view.runs.filter((r) => r.planItemId === itemId);
    const demos = view.demos.filter((d) => d.planItemId === itemId || !d.planItemId);
    const state = evidenceState(view.rule, item?.type ?? "task", evidence);

    const add = () =>
        start(async () => {
            setError(null);
            if (preview) return;
            const form = new FormData();
            form.set("kind", kind);
            form.set("planItemId", itemId);
            form.set("note", note);
            if (kind === "file" && file) form.set("file", file);
            if (kind === "link") form.set("link", link);
            if (kind === "test_run") form.set("testRunId", runId);
            if (kind === "demo") form.set("demoId", demoId);
            const r = await addEvidenceAction(projectId, form).catch(() => unreachable);
            if (!r.ok) return setError(r.message);
            setLink("");
            setNote("");
            setFile(null);
            router.refresh();
        });
    const review = (id: string, verdict: "verified" | "sent_back") =>
        start(async () => {
            if (preview) return setError("Preview only: nothing is saved.");
            if (verdict === "sent_back" && backFor !== id) return setBackFor(id);
            const r = await reviewEvidenceAction(projectId, id, verdict, verdict === "sent_back" ? comment : null).catch(() => unreachable);
            if (!r.ok) return setError(r.message);
            setBackFor(null);
            setComment("");
            router.refresh();
        });
    const remove = (id: string) =>
        start(async () => {
            if (preview) return setError("Preview only: nothing is saved.");
            const r = await removeEvidenceAction(id).catch(() => unreachable);
            if (!r.ok) return setError(r.message);
            router.refresh();
        });
    const openFile = (id: string) =>
        start(async () => {
            const r = await evidenceFileLinkAction(projectId, id).catch(() => unreachable);
            if (!r.ok) return setError(r.message);
            window.open(r.url, "_blank", "noopener");
        });

    return (
        <Sheet
            open
            onClose={onClose}
            title={`Evidence: ${item?.title ?? "item"}`}
            description={<EvidencePill state={state} />}
            width="max-w-2xl"
            actions={
                <Button color="secondary" onClick={onClose}>
                    Close
                </Button>
            }
        >
            {error && <FormAlert tone="error">{error}</FormAlert>}
            {state === "waiting" && <FormAlert tone="info">This project needs evidence before this can be marked Done.</FormAlert>}
            {evidence.length === 0 ? (
                <p className="text-sm text-tertiary">No evidence yet.</p>
            ) : (
                <ul className="flex flex-col divide-y divide-secondary rounded-lg ring-1 ring-secondary" aria-label="Evidence">
                    {evidence.map((e) => {
                        const run = e.testRunId ? view.runs.find((r) => r.id === e.testRunId) : null;
                        const demo = e.demoId ? view.demos.find((d) => d.id === e.demoId) : null;
                        return (
                            <li key={e.id} className="flex flex-col gap-2 px-4 py-3 text-sm">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="min-w-0">
                                        <span className="font-semibold text-primary">{KIND_WORDS[e.kind]}: </span>
                                        {e.kind === "file" && (
                                            <button type="button" className="font-semibold text-brand-secondary hover:underline" onClick={() => openFile(e.id)}>
                                                {e.fileName}
                                            </button>
                                        )}
                                        {e.kind === "link" && (
                                            <a
                                                className="font-semibold break-all text-brand-secondary hover:underline"
                                                href={e.link ?? "#"}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                            >
                                                {e.link}
                                            </a>
                                        )}
                                        {run && (
                                            <span className="text-secondary">
                                                {`${run.passed} of ${run.passed + run.failed + run.blocked} passed, `}
                                                {day(run.createdAt)}
                                            </span>
                                        )}
                                        {demo && <span className="text-secondary">{demo.title}</span>}
                                        <span className="block text-xs text-quaternary">
                                            Added by {e.addedByName ?? "someone"} on {day(e.createdAt)}
                                        </span>
                                    </span>
                                    <Pill tone={e.status === "verified" ? "success" : e.status === "sent_back" ? "warning" : "brand"}>
                                        {STATUS_WORDS[e.status]}
                                    </Pill>
                                </div>
                                {e.note && <p className="whitespace-pre-wrap text-secondary">{e.note}</p>}
                                {e.reviewComment && <p className="text-xs text-warning-primary">PM: {e.reviewComment}</p>}
                                {backFor === e.id && (
                                    <textarea
                                        className={area}
                                        rows={2}
                                        placeholder="What is missing?"
                                        value={comment}
                                        onChange={(x) => setComment(x.target.value)}
                                        autoFocus
                                        aria-label="Comment"
                                    />
                                )}
                                {(view.canManage || view.canWork) && (
                                    <div className="flex flex-wrap gap-2">
                                        {view.canManage && e.status !== "verified" && (
                                            <Button size="sm" isDisabled={busy} onClick={() => review(e.id, "verified")}>
                                                Verify
                                            </Button>
                                        )}
                                        {view.canManage && e.status === "submitted" && (
                                            <Button size="sm" color="secondary" isDisabled={busy} onClick={() => review(e.id, "sent_back")}>
                                                {backFor === e.id ? "Send back with comment" : "Send back"}
                                            </Button>
                                        )}
                                        {view.canWork && e.status !== "verified" && (view.canManage || e.addedBy === view.userId) && (
                                            <Button size="sm" color="tertiary" isDisabled={busy} onClick={() => remove(e.id)}>
                                                Remove
                                            </Button>
                                        )}
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
            {view.canWork && (
                <div className="flex flex-col gap-3 border-t border-secondary pt-4">
                    <span className="font-display text-md font-semibold text-primary">Add evidence</span>
                    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Kind of evidence">
                        {(["file", "link", "test_run", "demo"] as const).map((k) => (
                            <button
                                key={k}
                                type="button"
                                role="radio"
                                aria-checked={kind === k}
                                onClick={() => setKind(k)}
                                className="rounded-lg px-3 py-1.5 text-sm font-semibold text-secondary ring-1 ring-primary transition ring-inset hover:bg-primary_hover aria-checked:bg-brand-solid aria-checked:text-white aria-checked:ring-0"
                            >
                                {KIND_WORDS[k]}
                            </button>
                        ))}
                    </div>
                    {kind === "file" && (
                        <input
                            type="file"
                            accept={ACCEPT_WITH_VIDEO}
                            aria-label="File"
                            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                            className="text-sm"
                        />
                    )}
                    {kind === "link" && (
                        <input className={field} placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} aria-label="Link" />
                    )}
                    {kind === "test_run" && (
                        <select className={field} value={runId} onChange={(e) => setRunId(e.target.value)} aria-label="Test run">
                            <option value="">{runs.length ? "Pick a test run" : "No test runs yet: run the tests first"}</option>
                            {runs.map((r) => (
                                <option key={r.id} value={r.id}>
                                    {day(r.createdAt)}: {r.passed} of {r.passed + r.failed + r.blocked} passed
                                </option>
                            ))}
                        </select>
                    )}
                    {kind === "demo" && (
                        <select className={field} value={demoId} onChange={(e) => setDemoId(e.target.value)} aria-label="Demo">
                            <option value="">{demos.length ? "Pick a demo" : "No demos yet"}</option>
                            {demos.map((d) => (
                                <option key={d.id} value={d.id}>
                                    {d.title}
                                </option>
                            ))}
                        </select>
                    )}
                    <label className="flex flex-col gap-1.5">
                        <Label>Note</Label>
                        <textarea className={area} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
                    </label>
                    <Button className="w-fit" isLoading={busy} onClick={add}>
                        Add evidence
                    </Button>
                </div>
            )}
        </Sheet>
    );
};
