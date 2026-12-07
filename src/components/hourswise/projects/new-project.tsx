"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, CheckCircle, Edit05, File06, Save01, Stars02 } from "@untitledui/icons";
import { type ExtractResult, createProjectAction, extractAction, startFromDocumentsAction } from "@/app/(app)/projects/actions";
import { Button } from "@/components/base/buttons/button";
import { DocumentDropzone, formatBytes } from "@/components/hourswise/projects/document-dropzone";
import { useSavedDraft } from "@/components/hourswise/projects/draft-autosave";
import { EMPTY_PROJECT, ProjectForm, type ProjectFormValues } from "@/components/hourswise/projects/project-form";
import { AIUnavailableNotice } from "@/components/hourswise/states";
import { cx } from "@/utils/cx";

/* ------------------------------ Start: choose ------------------------------ */

const ContinueDraft = () => {
    const draft = useSavedDraft<ProjectFormValues>("new-project");
    if (!draft) return null;
    return (
        <a
            href="/projects/new?mode=manual&resume=1"
            className="group hw-rise col-span-full flex items-center gap-4 rounded-xl border border-secondary px-5 py-4 transition hover:bg-primary_hover"
        >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-primary text-fg-brand-primary">
                <Save01 className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-primary">Continue your draft{draft.values.name ? `: ${draft.values.name}` : ""}</p>
                <p className="text-sm text-tertiary">
                    Saved on this device {new Date(draft.savedAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                </p>
            </div>
            <ArrowRight className="size-5 text-fg-quaternary transition group-hover:translate-x-0.5" />
        </a>
    );
};

export const NewProjectStart = ({ aiAvailable, aiOffNote }: { aiAvailable: boolean; aiOffNote?: string }) => (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
        <ContinueDraft />
        <section className="hw-rise rounded-xl border border-secondary p-6">
            <div className="mb-5 flex items-start justify-between gap-4">
                <div>
                    <h2 className="font-display text-lg font-semibold text-primary">Start from documents</h2>
                    <p className="text-sm text-tertiary">
                        {aiAvailable
                            ? "Hourswise reads your SOW or PRD and drafts the project. You review everything before it's saved."
                            : `Upload your documents and set the details manually. ${aiOffNote ?? "AI reading is switched off."}`}
                    </p>
                </div>
                {aiAvailable && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand-primary px-2.5 py-1 text-xs font-medium text-brand-secondary">
                        <Stars02 className="size-3.5" /> AI drafts it
                    </span>
                )}
            </div>
            <DocumentDropzone
                action={startFromDocumentsAction}
                accent={aiAvailable}
                submitLabel={aiAvailable ? "Read documents" : "Upload and continue"}
                pendingLabel="Uploading"
            />
        </section>

        <a
            href="/projects/new?mode=manual"
            className="group flex hw-rise flex-col justify-between gap-8 rounded-xl border border-secondary p-6 transition hover:bg-primary_hover"
            style={{ animationDelay: "60ms" }}
        >
            <span className="flex size-10 items-center justify-center rounded-lg bg-primary text-fg-secondary shadow-xs ring-1 ring-secondary">
                <Edit05 className="size-5" />
            </span>
            <div>
                <h2 className="font-display text-lg font-semibold text-primary">Set up manually</h2>
                <p className="mt-1 text-sm text-tertiary">Name and client to start. Add dates, scope and documents whenever you have them.</p>
                <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-brand-secondary">
                    Start <ArrowRight className="size-4 transition group-hover:translate-x-0.5" />
                </span>
            </div>
        </a>
    </div>
);

/* ------------------------------ Manual form -------------------------------- */

export const ManualProjectForm = ({ initial, resume }: { initial: Partial<ProjectFormValues>; resume?: boolean }) => (
    <ProjectForm
        initial={{ ...EMPTY_PROJECT, ...initial }}
        action={createProjectAction}
        submitLabel="Create project"
        pendingLabel="Creating project"
        autosaveKey="new-project"
        resumeDraft={resume}
    />
);

/* --------------------------- Review AI extraction -------------------------- */

const READING_STEPS = ["Reading your documents", "Finding scope and deliverables", "Looking for dates, budget and contacts", "Checking what's missing"];

const toFormValues = (e: Extract<ExtractResult, { ok: true }>["extraction"]): { values: ProjectFormValues; aiFields: Set<keyof ProjectFormValues> } => {
    const values: ProjectFormValues = {
        ...EMPTY_PROJECT,
        name: e.name ?? "",
        kind: e.kind ?? "client",
        clientName: e.clientName ?? "",
        description: e.description ?? "",
        startDate: e.startDate && /^\d{4}-\d{2}-\d{2}$/.test(e.startDate) ? e.startDate : "",
        endDate: e.endDate && /^\d{4}-\d{2}-\d{2}$/.test(e.endDate) ? e.endDate : "",
        scopeSummary: e.scopeSummary ?? "",
        deliverables: e.deliverables,
        budget: e.budget ?? "",
        contacts: e.contacts.map((c) => ({ name: c.name, email: c.email ?? "", role: c.role ?? "" })),
    };
    const aiFields = new Set<keyof ProjectFormValues>();
    (Object.keys(values) as (keyof ProjectFormValues)[]).forEach((k) => {
        const v = values[k];
        if ((Array.isArray(v) && v.length) || (typeof v === "string" && v && k !== "kind")) aiFields.add(k);
    });
    return { values, aiFields };
};

export const ReviewExtraction = ({ draftId, brief, skipped }: { draftId: string; brief: string | null; skipped: number }) => {
    const [result, setResult] = useState<ExtractResult | null>(null);
    const [attempt, setAttempt] = useState(0);
    const [step, setStep] = useState(0);

    useEffect(() => {
        let cancelled = false;
        setResult(null);
        setStep(0);
        const timer = setInterval(() => setStep((s) => Math.min(s + 1, READING_STEPS.length - 1)), 4000);
        extractAction(draftId, brief)
            .then((r) => !cancelled && setResult(r))
            .catch(
                () =>
                    !cancelled &&
                    setResult({ ok: false, reason: "network", message: "We couldn't reach Hourswise. Check your connection and retry.", files: [] }),
            )
            .finally(() => clearInterval(timer));
        return () => {
            cancelled = true;
            clearInterval(timer);
        };
    }, [draftId, brief, attempt]);

    const prepared = useMemo(() => (result?.ok ? toFormValues(result.extraction) : null), [result]);

    if (!result) {
        return (
            <div className="mx-auto flex max-w-md hw-rise flex-col items-center gap-6 py-16 text-center" role="status" aria-live="polite">
                <span className="relative flex size-14 items-center justify-center rounded-2xl hw-gradient text-white shadow-lg">
                    <Stars02 className="size-7 animate-pulse" />
                </span>
                <div>
                    <h2 className="font-display text-xl font-semibold text-primary">Drafting your project</h2>
                    <p className="mt-1 text-md text-tertiary">This usually takes under a minute. Your documents are already saved.</p>
                </div>
                <ol className="flex w-full flex-col gap-2.5 text-left">
                    {READING_STEPS.map((s, i) => (
                        <li key={s} className={cx("flex items-center gap-3 text-sm transition", i <= step ? "text-secondary" : "text-quaternary")}>
                            {i < step ? (
                                <CheckCircle className="size-5 text-fg-brand-primary" />
                            ) : i === step ? (
                                <span className="size-5 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
                            ) : (
                                <span className="size-5 rounded-full ring-[1.5px] ring-secondary ring-inset" />
                            )}
                            {s}
                        </li>
                    ))}
                </ol>
            </div>
        );
    }

    const filesPanel = result.files.length > 0 && (
        <div className="flex flex-wrap gap-2">
            {result.files.map((f) => (
                <span
                    key={f.name}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-secondary px-2.5 py-1.5 text-xs font-medium text-secondary ring-1 ring-secondary"
                >
                    <File06 className="size-3.5 text-fg-quaternary" /> {f.name}
                    {f.sizeBytes > 0 && <span className="text-quaternary">{formatBytes(f.sizeBytes)}</span>}
                </span>
            ))}
        </div>
    );

    const header = (
        <div className="mb-8 flex flex-col gap-4">
            {skipped > 0 && (
                <AIUnavailableNotice
                    title="Some files were skipped"
                    message={`${skipped} file${skipped > 1 ? "s were" : " was"} skipped because of type or size.`}
                />
            )}
            {result.ok ? (
                <div className="flex flex-col gap-3 rounded-xl bg-brand-primary/40 p-5 ring-1 ring-brand-200 ring-inset">
                    <p className="flex items-center gap-2 text-sm font-semibold text-brand-secondary">
                        <Stars02 className="size-4" /> Drafted from {result.files.length === 1 ? "your document" : `${result.files.length} documents`}. Check
                        each field before creating the project.
                    </p>
                    {filesPanel}
                    {result.extraction.gaps.length > 0 && (
                        <div className="mt-1">
                            <p className="text-sm font-semibold text-primary">Not clear in the documents</p>
                            <ul className="mt-1.5 flex flex-col gap-1">
                                {result.extraction.gaps.map((g) => (
                                    <li key={g} className="flex gap-2 text-sm text-secondary">
                                        <span className="mt-2 size-1.5 shrink-0 rounded-full bg-warning-solid" /> {g}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </div>
            ) : (
                <>
                    <AIUnavailableNotice
                        message={`${result.message} Your documents are saved and will be attached to the project.`}
                        onRetry={result.reason === "not_configured" ? undefined : () => setAttempt((a) => a + 1)}
                    />
                    {filesPanel}
                </>
            )}
        </div>
    );

    return (
        <ProjectForm
            key={attempt}
            initial={prepared?.values ?? { ...EMPTY_PROJECT, description: brief ?? "" }}
            aiFields={prepared?.aiFields}
            action={createProjectAction}
            draftId={draftId}
            autosaveKey={`review-${draftId}`}
            header={header}
            submitLabel="Create project"
            pendingLabel="Creating project"
        />
    );
};
