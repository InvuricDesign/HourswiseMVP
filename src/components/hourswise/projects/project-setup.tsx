"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
    AlertTriangle,
    ArrowLeft,
    ArrowRight,
    Building07,
    Check,
    CheckCircle,
    Edit05,
    File06,
    Globe01,
    Mail01,
    Plus,
    SearchLg,
    Stars02,
    Trash01,
    UploadCloud02,
    UserPlus01,
    Users01,
    XClose,
} from "@untitledui/icons";
import {
    createFromDraftAction,
    discardDraftAction,
    fillDraftAction,
    removeDraftFileAction,
    saveDraftAction,
    uploadDraftFilesAction,
} from "@/app/(app)/projects/actions";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { FormAlert } from "@/components/hourswise/forms";
import { Markdown } from "@/components/hourswise/markdown";
import { PersonAvatar, Pill, Select } from "@/components/hourswise/people/people-kit";
import { DetailsFields, type DetailsValues, type Suggested } from "@/components/hourswise/projects/details-fields";
import { formatBytes } from "@/components/hourswise/projects/document-dropzone";
import { AIUnavailableNotice, InlineSpinner } from "@/components/hourswise/states";
import { formatMoney } from "@/lib/currencies";
import type { FillResult } from "@/server/domain/document-reading";
import { nearClientMatch } from "@/server/domain/people";
import { SETUP_STEPS, STEP_LABELS, type SetupStep, type SetupValues, laterItems, setupProblems } from "@/server/domain/project";
import { cx } from "@/utils/cx";

/**
 * New project, step by step (Spec B, M05.01): Client, Details, Documents, People, Review.
 * Steps can be visited in any order; Back never loses data; everything autosaves to a
 * draft (M05.04), so the PM can leave and continue from Projects, Drafts.
 */

type SetupFile = { path: string; fileName: string; sizeBytes: number };
type SetupPerson = { userId: string; name: string | null; email: string; role: string };
type SetupClientPerson = SetupPerson & { orgId: string };

type Props = {
    /** False when the workspace keeps budgets from this person (budget visibility). Defaults to shown. */
    showBudget?: boolean;
    draftId: string;
    initialStep: SetupStep;
    initialValues: SetupValues;
    initialFill: FillResult | null;
    initialFiles: SetupFile[];
    me: { userId: string; name: string | null; email: string };
    members: SetupPerson[];
    clientPeople: SetupClientPerson[];
    clients: { id: string; name: string }[];
    otherProjectNames: string[];
    ai: { available: boolean; note?: string };
    workingHours: { start: string; end: string };
    defaultCurrency: string;
    notice?: string | null;
    /** Design gallery: nothing is saved or sent. */
    preview?: boolean;
};

const ACCEPTED = ".pdf,.doc,.docx,.txt,.md";
const DETAIL_KEYS = [
    "name",
    "scopeSummary",
    "startDate",
    "endDate",
    "timezone",
    "clientTimezone",
    "budgetAmount",
    "budgetCurrency",
    "budgetNote",
    "deliverables",
] as const;

const formatDay = (iso: string) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");

export const ProjectSetup = (props: Props) => {
    const { draftId, me, members, clientPeople, clients, ai, preview } = props;
    const [step, setStep] = useState<SetupStep>(props.initialStep);
    const [values, setValues] = useState<SetupValues>(props.initialValues);
    const [fill, setFill] = useState<FillResult | null>(props.initialFill);
    const [files, setFiles] = useState<SetupFile[]>(props.initialFiles);
    const [fromReview, setFromReview] = useState(false);
    const [save, setSave] = useState<"idle" | "saving" | "saved" | "error">("saved");
    const [saveError, setSaveError] = useState<string | null>(null);
    const [showProblems, setShowProblems] = useState(false);

    /* ------------------------------ Autosave ------------------------------ */
    const first = useRef(true);
    useEffect(() => {
        if (first.current) {
            first.current = false;
            return;
        }
        if (preview) return;
        setSave("saving");
        const t = setTimeout(() => {
            saveDraftAction(draftId, step, values)
                .then((r) => {
                    setSave(r.ok ? "saved" : "error");
                    setSaveError(r.ok ? null : r.message);
                })
                .catch(() => {
                    setSave("error");
                    setSaveError("We couldn't reach Hourswise. Your details are still here and we'll keep trying.");
                });
        }, 700);
        return () => clearTimeout(t);
    }, [draftId, step, values, preview]);

    const set = useCallback(<K extends keyof SetupValues>(key: K, value: SetupValues[K], touchKey: string = key) => {
        setValues((v) => ({ ...v, [key]: value, touched: v.touched.includes(touchKey) ? v.touched : [...v.touched, touchKey] }));
    }, []);

    const problems = useMemo(() => setupProblems(values), [values]);
    const errorsFor = (s: SetupStep) => Object.fromEntries(problems.filter((p) => p.step === s).map((p) => [p.field, p.message]));
    const visibleErrors = (s: SetupStep) => {
        const all = errorsFor(s);
        // Show date and number mistakes at once; "required" messages only after Continue or on Review.
        if (showProblems) return all;
        return Object.fromEntries(
            Object.entries(all).filter(
                ([field]) => ["endDate", "startDate", "budgetAmount", "budgetCurrency"].includes(field) && (field !== "budgetCurrency" || values.budgetAmount),
            ),
        );
    };

    const goto = (s: SetupStep) => {
        setStep(s);
        window.scrollTo({ top: 0, behavior: "smooth" });
    };
    const index = SETUP_STEPS.indexOf(step);
    const next = () => {
        if (fromReview) {
            setFromReview(false);
            return goto("review");
        }
        // The Client step needs its answer before moving on; everything else can be skipped.
        if (step === "client" && problems.some((p) => p.step === "client")) {
            setShowProblems(true);
            return;
        }
        goto(SETUP_STEPS[Math.min(index + 1, SETUP_STEPS.length - 1)]);
    };

    const clientName = values.clientOrgId ? (clients.find((c) => c.id === values.clientOrgId)?.name ?? null) : values.newClient?.name.trim() || null;
    const suggested: Partial<Record<keyof DetailsValues, Suggested>> = {};
    if (fill)
        for (const key of DETAIL_KEYS) {
            const s = fill.suggestions[key as keyof FillResult["suggestions"]];
            if (s && !values.touched.includes(key)) suggested[key] = { source: s.source, confidence: s.confidence };
        }

    return (
        <div className="flex flex-col gap-8">
            <StepBar step={step} onGo={goto} problemSteps={new Set(showProblems ? problems.map((p) => p.step) : [])} />

            {props.notice && <FormAlert tone="info">{props.notice}</FormAlert>}

            <div key={step} className="hw-rise">
                {step === "client" && <ClientStep values={values} set={set} clients={clients} errors={showProblems ? errorsFor("client") : {}} fill={fill} />}
                {step === "details" && (
                    <DetailsFields
                        values={values}
                        onChange={(key, v) => set(key, v as never)}
                        kind={values.kind}
                        errors={visibleErrors("details")}
                        suggested={suggested}
                        budgetChoices={fill?.budgetChoices.length && !values.touched.includes("budgetAmount") ? fill.budgetChoices : []}
                        workingHours={props.workingHours}
                        otherProjectNames={props.otherProjectNames}
                        clientName={clientName}
                        showBudget={props.showBudget !== false}
                    />
                )}
                {step === "documents" && (
                    <DocumentsStep
                        draftId={draftId}
                        files={files}
                        setFiles={setFiles}
                        fill={fill}
                        ai={ai}
                        preview={preview}
                        values={values}
                        onFilled={(r) => {
                            setFill(r.fill);
                            setValues(r.values);
                        }}
                        onGoDetails={() => goto("details")}
                    />
                )}
                {step === "people" && (
                    <PeopleStep values={values} set={set} me={me} members={members} clientPeople={clientPeople} clientName={clientName} fill={fill} />
                )}
                {step === "review" && (
                    <ReviewStep
                        draftId={draftId}
                        values={values}
                        set={set}
                        files={files}
                        fill={fill}
                        members={members}
                        clientPeople={clientPeople}
                        clientName={clientName}
                        problems={problems}
                        preview={preview}
                        showBudget={props.showBudget !== false}
                        onEdit={(s) => {
                            setFromReview(true);
                            setShowProblems(true);
                            goto(s);
                        }}
                    />
                )}
            </div>

            {step !== "review" && (
                <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center gap-3 border-t border-secondary bg-primary/95 px-4 py-4 backdrop-blur lg:-mx-8 lg:px-8">
                    {index > 0 && !fromReview && (
                        <Button color="secondary" size="md" iconLeading={ArrowLeft} onClick={() => goto(SETUP_STEPS[index - 1])}>
                            Back
                        </Button>
                    )}
                    <SaveStatus save={save} error={saveError} preview={preview} />
                    <span className="flex-1" />
                    <Button size="md" iconTrailing={ArrowRight} onClick={next}>
                        {fromReview ? "Back to review" : step === "people" ? "Review" : "Continue"}
                    </Button>
                </div>
            )}
            {step === "review" && (
                <div className="flex flex-wrap items-center gap-3">
                    <SaveStatus save={save} error={saveError} preview={preview} />
                    <span className="flex-1" />
                    {!preview && (
                        <form action={discardDraftAction.bind(null, draftId)}>
                            <Button type="submit" color="tertiary" size="sm" iconLeading={Trash01}>
                                Discard draft
                            </Button>
                        </form>
                    )}
                </div>
            )}
        </div>
    );
};

/* ---------------------------------- Step bar ---------------------------------- */

const StepBar = ({ step, onGo, problemSteps }: { step: SetupStep; onGo: (s: SetupStep) => void; problemSteps: Set<SetupStep> }) => (
    <nav aria-label="Project setup steps" className="flex hw-rise flex-wrap gap-2">
        {SETUP_STEPS.map((s, i) => {
            const current = s === step;
            return (
                <button
                    key={s}
                    type="button"
                    onClick={() => onGo(s)}
                    aria-current={current ? "step" : undefined}
                    className={cx(
                        "flex items-center gap-2 rounded-full py-1.5 pr-3.5 pl-1.5 text-sm font-semibold ring-1 outline-focus-ring transition ring-inset focus-visible:outline-2",
                        current
                            ? "bg-primary text-primary shadow-xs ring-secondary"
                            : "text-tertiary ring-transparent hover:bg-primary_hover hover:text-secondary",
                    )}
                >
                    <span
                        className={cx(
                            "flex size-6 items-center justify-center rounded-full text-xs",
                            current
                                ? "bg-brand-solid text-white"
                                : problemSteps.has(s)
                                  ? "bg-error-solid text-white"
                                  : "bg-secondary text-tertiary ring-1 ring-secondary",
                        )}
                    >
                        {problemSteps.has(s) && !current ? "!" : i + 1}
                    </span>
                    {STEP_LABELS[s]}
                </button>
            );
        })}
    </nav>
);

const SaveStatus = ({ save, error, preview }: { save: "idle" | "saving" | "saved" | "error"; error: string | null; preview?: boolean }) => (
    <p className={cx("text-sm", save === "error" ? "text-error-primary" : "text-tertiary")} role="status" aria-live="polite">
        {preview
            ? "Preview: nothing is saved."
            : save === "saving"
              ? "Saving draft…"
              : save === "error"
                ? (error ?? "We couldn't save your draft. Your details are still here.")
                : "Saved as a draft. Continue later from Projects, Drafts."}
    </p>
);

type SetFn = <K extends keyof SetupValues>(key: K, value: SetupValues[K], touchKey?: string) => void;

const StepIntro = ({ title, description }: { title: string; description: string }) => (
    <div className="mb-6">
        <h2 className="font-display text-lg font-semibold text-primary">{title}</h2>
        <p className="mt-1 text-sm text-tertiary">{description}</p>
    </div>
);

/* --------------------------------- 1. Client --------------------------------- */

const ClientStep = ({
    values,
    set,
    clients,
    errors,
    fill,
}: {
    values: SetupValues;
    set: SetFn;
    clients: { id: string; name: string }[];
    errors: Record<string, string>;
    fill: FillResult | null;
}) => {
    const [search, setSearch] = useState("");
    const [adding, setAdding] = useState(Boolean(values.newClient));
    const shown = useMemo(() => {
        const q = search.trim().toLowerCase();
        return clients.filter((c) => !q || c.name.toLowerCase().includes(q)).slice(0, 50);
    }, [clients, search]);
    const near = values.newClient?.name.trim() ? nearClientMatch(values.newClient.name, clients) : null;
    const suggestedNew = fill?.client && "newName" in fill.client && !values.clientOrgId && !values.newClient ? fill.client : null;

    const kinds = [
        { value: "client", title: "Client project", description: "Delivered to an external client", icon: Building07 },
        { value: "internal", title: "Internal project", description: "For your own team or company", icon: Users01 },
    ] as const;

    return (
        <div className="flex max-w-3xl flex-col gap-8">
            <div>
                <StepIntro
                    title="Who is this project for?"
                    description="Choose the type now. Only the name, the type and the client are required to create the project."
                />
                <div role="radiogroup" aria-label="Project type" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {kinds.map((o) => {
                        const selected = values.kind === o.value;
                        return (
                            <button
                                key={o.value}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                onClick={() => set("kind", o.value)}
                                className={cx(
                                    "flex items-start gap-3 rounded-xl p-4 text-left ring-1 outline-focus-ring transition ring-inset focus-visible:outline-2",
                                    selected ? "bg-brand-primary/40 ring-2 ring-brand" : "ring-secondary hover:bg-primary_hover",
                                )}
                            >
                                <span
                                    className={cx(
                                        "flex size-9 shrink-0 items-center justify-center rounded-lg",
                                        selected ? "bg-brand-solid text-white" : "bg-secondary text-fg-quaternary",
                                    )}
                                >
                                    <o.icon className="size-5" />
                                </span>
                                <span>
                                    <span className="block text-sm font-semibold text-primary">{o.title}</span>
                                    <span className="block text-sm text-tertiary">{o.description}</span>
                                </span>
                            </button>
                        );
                    })}
                </div>
                {errors.kind && <p className="mt-2 text-sm text-error-primary">{errors.kind}</p>}
            </div>

            {values.kind === "client" && (
                <div className="flex flex-col gap-4">
                    <h3 className="font-display text-md font-semibold text-primary">Client</h3>
                    {suggestedNew && (
                        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-secondary p-3.5 text-sm ring-1 ring-secondary ring-inset">
                            <Stars02 className="size-4 text-brand-secondary" />
                            <span className="flex-1 text-secondary">
                                Your documents name <span className="font-semibold text-primary">{suggestedNew.newName}</span> ({suggestedNew.source}). It isn't
                                one of your clients yet.
                            </span>
                            <Button
                                size="sm"
                                color="secondary"
                                iconLeading={Plus}
                                onClick={() => {
                                    setAdding(true);
                                    set("newClient", { name: suggestedNew.newName, website: "", confirmedNew: false }, "client");
                                }}
                            >
                                Add {suggestedNew.newName}
                            </Button>
                        </div>
                    )}
                    {!adding ? (
                        <>
                            {clients.length > 6 && (
                                <Input aria-label="Search clients" icon={SearchLg} value={search} onChange={setSearch} placeholder="Search clients" />
                            )}
                            {clients.length === 0 ? (
                                <p className="text-sm text-tertiary">No clients yet. Add the first one.</p>
                            ) : (
                                <div role="radiogroup" aria-label="Client" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                    {shown.map((c) => {
                                        const selected = values.clientOrgId === c.id;
                                        return (
                                            <button
                                                key={c.id}
                                                type="button"
                                                role="radio"
                                                aria-checked={selected}
                                                onClick={() => {
                                                    set("clientOrgId", c.id, "client");
                                                    set("newClient", null, "client");
                                                }}
                                                className={cx(
                                                    "flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm ring-1 transition ring-inset",
                                                    selected
                                                        ? "bg-brand-primary/40 font-semibold text-primary ring-2 ring-brand"
                                                        : "text-secondary ring-secondary hover:bg-primary_hover",
                                                )}
                                            >
                                                <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-secondary font-display text-xs font-semibold text-secondary ring-1 ring-secondary">
                                                    {c.name.slice(0, 1).toUpperCase()}
                                                </span>
                                                <span className="min-w-0 flex-1 truncate">{c.name}</span>
                                                {selected && <Check className="size-4 text-fg-brand-primary" />}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                            <div>
                                <Button
                                    size="sm"
                                    color="link-color"
                                    iconLeading={Plus}
                                    onClick={() => {
                                        setAdding(true);
                                        set("clientOrgId", null, "client");
                                        set("newClient", { name: "", website: "", confirmedNew: false }, "client");
                                    }}
                                >
                                    Add a new client
                                </Button>
                            </div>
                        </>
                    ) : (
                        <div className="flex flex-col gap-4 rounded-xl p-4 ring-1 ring-secondary ring-inset">
                            <Input
                                label="Client name"
                                isRequired
                                value={values.newClient?.name ?? ""}
                                onChange={(v) => set("newClient", { name: v, website: values.newClient?.website ?? "", confirmedNew: false }, "client")}
                                placeholder="e.g. Flick"
                                autoFocus
                                maxLength={160}
                                hint={
                                    near && !values.newClient?.confirmedNew ? (
                                        <span className="flex flex-wrap items-center gap-2">
                                            Did you mean {near.name}?
                                            <button
                                                type="button"
                                                className="font-semibold text-brand-secondary"
                                                onClick={() => {
                                                    setAdding(false);
                                                    set("clientOrgId", near.id, "client");
                                                    set("newClient", null, "client");
                                                }}
                                            >
                                                Use {near.name}
                                            </button>
                                            <button
                                                type="button"
                                                className="font-semibold text-tertiary"
                                                onClick={() => set("newClient", { ...values.newClient!, confirmedNew: true }, "client")}
                                            >
                                                No, it's a new client
                                            </button>
                                        </span>
                                    ) : undefined
                                }
                            />
                            <Input
                                label="Website"
                                icon={Globe01}
                                value={values.newClient?.website ?? ""}
                                onChange={(v) =>
                                    set(
                                        "newClient",
                                        { name: values.newClient?.name ?? "", website: v, confirmedNew: values.newClient?.confirmedNew ?? false },
                                        "client",
                                    )
                                }
                                placeholder="flick.io"
                                hint="Optional. Used to check client emails later."
                            />
                            {clients.length > 0 && (
                                <div>
                                    <Button
                                        size="sm"
                                        color="link-gray"
                                        onClick={() => {
                                            setAdding(false);
                                            set("newClient", null, "client");
                                        }}
                                    >
                                        Choose an existing client instead
                                    </Button>
                                </div>
                            )}
                        </div>
                    )}
                    {errors.client && <p className="text-sm text-error-primary">{errors.client}</p>}
                </div>
            )}
        </div>
    );
};

/* -------------------------------- 3. Documents -------------------------------- */

const DocumentsStep = ({
    draftId,
    files,
    setFiles,
    fill,
    ai,
    preview,
    values,
    onFilled,
    onGoDetails,
}: {
    draftId: string;
    files: SetupFile[];
    setFiles: (f: SetupFile[]) => void;
    fill: FillResult | null;
    ai: { available: boolean; note?: string };
    preview?: boolean;
    values: SetupValues;
    onFilled: (r: { fill: FillResult; values: SetupValues; filled: string[] }) => void;
    onGoDetails: () => void;
}) => {
    const input = useRef<HTMLInputElement>(null);
    const [dragging, setDragging] = useState(false);
    const [uploading, startUpload] = useTransition();
    const [errors, setErrors] = useState<string[]>([]);
    const [reading, setReading] = useState(false);
    const [aiError, setAiError] = useState<string | null>(null);
    const [filled, setFilled] = useState<string[] | null>(null);

    const upload = (list: FileList | null) => {
        if (!list || list.length === 0 || preview) return;
        const form = new FormData();
        Array.from(list).forEach((f) => form.append("documents", f));
        startUpload(async () => {
            try {
                const r = await uploadDraftFilesAction(draftId, form);
                setFiles(r.files);
                setErrors(r.errors);
            } catch {
                setErrors(["We couldn't reach Hourswise. Check your connection and try again."]);
            }
        });
    };

    const remove = (path: string) => {
        if (preview) return setFiles(files.filter((f) => f.path !== path));
        startUpload(async () => {
            const r = await removeDraftFileAction(draftId, path).catch(() => ({ files, errors: ["We couldn't remove that file. Please try again."] }));
            setFiles(r.files);
            setErrors(r.errors);
        });
    };

    const runFill = async () => {
        if (preview) return;
        setReading(true);
        setAiError(null);
        try {
            const r = await fillDraftAction(draftId, values);
            if (r.ok) {
                onFilled(r);
                setFilled(r.filled);
            } else setAiError(r.message);
        } catch {
            setAiError("We couldn't reach Hourswise. Your documents are kept. Try again, or continue manually.");
        } finally {
            setReading(false);
        }
    };

    return (
        <div className="flex max-w-3xl flex-col gap-6">
            <StepIntro
                title="Documents"
                description="Optional. Upload the SOW, PRD or proposal. Hourswise can read them and fill the details for you to check."
            />
            <div
                onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    upload(e.dataTransfer.files);
                }}
                className={cx(
                    "flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-8 text-center transition",
                    dragging ? "border-brand bg-brand-primary/40" : "border-primary bg-secondary/40",
                )}
            >
                <span className="flex size-10 items-center justify-center rounded-lg bg-primary text-fg-quaternary shadow-xs ring-1 ring-secondary">
                    <UploadCloud02 className="size-5" />
                </span>
                <div>
                    <p className="text-sm font-semibold text-primary">Drop files here, or browse</p>
                    <p className="text-sm text-tertiary">PDF, Word or text, up to 20 MB each.</p>
                </div>
                <input
                    ref={input}
                    type="file"
                    multiple
                    accept={ACCEPTED}
                    className="sr-only"
                    onChange={(e) => upload(e.target.files)}
                    aria-label="Choose documents"
                />
                <Button size="sm" color="secondary" onClick={() => input.current?.click()} isDisabled={uploading}>
                    {uploading ? <InlineSpinner label="Uploading" /> : "Browse files"}
                </Button>
            </div>
            {errors.map((e) => (
                <FormAlert key={e}>{e}</FormAlert>
            ))}

            {files.length > 0 && (
                <ul className="flex flex-col divide-y divide-secondary rounded-xl ring-1 ring-secondary">
                    {files.map((f) => (
                        <li key={f.path} className="flex items-center gap-3 px-4 py-3">
                            <span className="flex size-9 items-center justify-center rounded-lg bg-secondary text-fg-quaternary">
                                <File06 className="size-[18px]" />
                            </span>
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-medium text-primary">{f.fileName}</p>
                                <p className="text-xs text-tertiary">
                                    {formatBytes(f.sizeBytes)}
                                    {reading && "  ·  Reading…"}
                                    {fill?.notProjectFiles.includes(f.fileName) && "  ·  Not a project document"}
                                    {fill?.unreadableFiles.includes(f.fileName) && "  ·  Couldn't be read"}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => remove(f.path)}
                                disabled={reading || uploading}
                                aria-label={`Remove ${f.fileName}`}
                                className="flex size-8 items-center justify-center rounded-md text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-secondary disabled:opacity-40"
                            >
                                <XClose className="size-4" />
                            </button>
                        </li>
                    ))}
                </ul>
            )}

            {files.length > 0 &&
                (ai.available ? (
                    <div className="flex flex-col gap-3 rounded-xl p-5 ring-1 ring-secondary ring-inset">
                        <div className="flex flex-wrap items-center gap-3">
                            <div className="min-w-0 flex-1">
                                <p className="font-display text-md font-semibold text-primary">Fill details from these documents</p>
                                <p className="text-sm text-tertiary">
                                    Each document is read once. Hourswise suggests the details with where it found them; anything you typed stays as you typed
                                    it.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={runFill}
                                disabled={reading || uploading}
                                className="inline-flex items-center gap-2 rounded-lg hw-gradient px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:opacity-90 disabled:opacity-60"
                            >
                                {reading ? <InlineSpinner label="Reading" /> : <Stars02 className="size-4" />}
                                {reading
                                    ? `Reading ${files.length === 1 ? "your document" : `${files.length} documents`}…`
                                    : fill
                                      ? "Read again"
                                      : "Fill details"}
                            </button>
                        </div>
                        {reading && <p className="text-sm text-tertiary">Most documents take under 30 seconds. You can keep working on other steps.</p>}
                    </div>
                ) : (
                    <AIUnavailableNotice title="Fill details is off" message={ai.note ?? "AI isn't available. Continue manually; your documents are kept."} />
                ))}

            {aiError && (
                <AIUnavailableNotice
                    message={aiError}
                    onRetry={runFill}
                    manualAction={
                        <Button size="sm" color="secondary" onClick={onGoDetails}>
                            Fill in manually
                        </Button>
                    }
                />
            )}

            {fill && !reading && <FillSummary fill={fill} filled={filled} onGoDetails={onGoDetails} />}
        </div>
    );
};

const FILLED_LABELS: Record<string, string> = {
    name: "name",
    kind: "project type",
    client: "client",
    scopeSummary: "scope",
    startDate: "start date",
    endDate: "end date",
    budgetAmount: "budget",
    budgetCurrency: "currency",
    budgetNote: "budget note",
    clientTimezone: "client time zone",
    deliverables: "deliverables",
};

const FillSummary = ({ fill, filled, onGoDetails }: { fill: FillResult; filled: string[] | null; onGoDetails: () => void }) => {
    if (fill.notProject)
        return (
            <FormAlert tone="info" title="This doesn't look like a project document">
                Nothing was filled. {fill.notProjectFiles.join(", ")} reads like something else. Continue manually, or upload the SOW or proposal.
            </FormAlert>
        );
    const list = (filled ?? []).map((f) => FILLED_LABELS[f] ?? f);
    return (
        <div className="flex flex-col gap-3 rounded-xl bg-secondary p-5 ring-1 ring-secondary ring-inset">
            <div className="flex flex-wrap items-center gap-3">
                <CheckCircle className="size-5 text-fg-success-primary" />
                <p className="min-w-0 flex-1 text-sm text-secondary">
                    {filled === null
                        ? "These documents were read before. Their suggestions are in the steps, marked Suggested."
                        : list.length
                          ? `Suggested: ${list.join(", ")}. Nothing is saved until you create the project.`
                          : "Nothing new to fill. Fields you typed were kept."}
                </p>
                <Button size="sm" color="secondary" iconTrailing={ArrowRight} onClick={onGoDetails}>
                    Check details
                </Button>
            </div>
            {fill.problems.length > 0 && (
                <ul className="flex flex-col gap-1.5">
                    {fill.problems.map((p) => (
                        <li key={p} className="flex gap-2 text-sm text-warning-primary">
                            <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {p}
                        </li>
                    ))}
                </ul>
            )}
            {fill.gaps.length > 0 && (
                <p className="text-sm text-tertiary">
                    {fill.gaps.length} gap{fill.gaps.length === 1 ? "" : "s"} found (missing, unclear or conflicting points). They're listed on Review and kept
                    for the Gap Checker.
                </p>
            )}
            {fill.unreadParts.length > 0 && (
                <div className="text-sm text-tertiary">
                    <p className="font-semibold text-secondary">Not read</p>
                    <ul className="mt-1 list-disc pl-5">
                        {fill.unreadParts.map((u) => (
                            <li key={u}>{u}</li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
};

/* --------------------------------- 4. People --------------------------------- */

const PeopleStep = ({
    values,
    set,
    me,
    members,
    clientPeople,
    clientName,
    fill,
}: {
    values: SetupValues;
    set: SetFn;
    me: Props["me"];
    members: SetupPerson[];
    clientPeople: SetupClientPerson[];
    clientName: string | null;
    fill: FillResult | null;
}) => {
    const [inviteEmail, setInviteEmail] = useState("");
    const [inviteRole, setInviteRole] = useState<"member" | "pm">("member");
    const [clientInvite, setClientInvite] = useState({ name: "", email: "", approver: false });
    const others = members.filter((m) => m.userId !== me.userId && m.role !== "leadership");
    const orgPeople = clientPeople.filter((c) => c.orgId === values.clientOrgId);
    const chosen = new Map(values.team.map((t) => [t.userId, t.role]));
    const invitedClientEmails = new Set(values.clientInvites.map((i) => i.email.toLowerCase()));

    const addInvite = () => {
        const email = inviteEmail.trim().toLowerCase();
        if (!email || values.teamInvites.some((i) => i.email === email)) return;
        set("teamInvites", [...values.teamInvites, { email, role: inviteRole }]);
        set("teamLater", false);
        setInviteEmail("");
    };
    const addClientInvite = (c = clientInvite) => {
        if (!c.email.trim() || invitedClientEmails.has(c.email.trim().toLowerCase())) return;
        set("clientInvites", [...values.clientInvites, { name: c.name.trim(), email: c.email.trim().toLowerCase(), approver: c.approver }]);
        set("clientLater", false);
        setClientInvite({ name: "", email: "", approver: false });
    };

    return (
        <div className="flex max-w-3xl flex-col gap-10">
            <StepIntro title="People" description="Add your team and the client's people now, or later. Invites are sent when you create the project." />

            <section className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center gap-3">
                    <h3 className="flex-1 font-display text-md font-semibold text-primary">Your team</h3>
                    <LaterToggle on={values.teamLater} onChange={(on) => set("teamLater", on)} />
                </div>
                <ul className="flex flex-col divide-y divide-secondary rounded-xl ring-1 ring-secondary">
                    <li className="flex items-center gap-3 px-4 py-3">
                        <PersonAvatar name={me.name} email={me.email} />
                        <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-primary">{me.name ?? me.email} (you)</p>
                            <p className="truncate text-xs text-tertiary">{me.email}</p>
                        </div>
                        <Pill tone="brand">PM</Pill>
                    </li>
                    {!values.teamLater &&
                        others.map((m) => {
                            const role = chosen.get(m.userId);
                            return (
                                <li key={m.userId} className="flex items-center gap-3 px-4 py-2.5">
                                    <PersonAvatar name={m.name} email={m.email} muted={!role} />
                                    <div className="min-w-0 flex-1">
                                        <p className={cx("truncate text-sm font-medium", role ? "text-primary" : "text-secondary")}>{m.name ?? m.email}</p>
                                        <p className="truncate text-xs text-tertiary">{m.email}</p>
                                    </div>
                                    {role ? (
                                        <>
                                            <Select
                                                value={role}
                                                onChange={(v) =>
                                                    set(
                                                        "team",
                                                        values.team.map((t) => (t.userId === m.userId ? { ...t, role: v as "pm" | "member" } : t)),
                                                    )
                                                }
                                                options={[
                                                    { value: "member", label: "Team Member" },
                                                    { value: "pm", label: "PM" },
                                                ]}
                                                className="w-40"
                                            />
                                            <button
                                                type="button"
                                                aria-label={`Remove ${m.name ?? m.email}`}
                                                onClick={() =>
                                                    set(
                                                        "team",
                                                        values.team.filter((t) => t.userId !== m.userId),
                                                    )
                                                }
                                                className="flex size-8 items-center justify-center rounded-md text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-secondary"
                                            >
                                                <XClose className="size-4" />
                                            </button>
                                        </>
                                    ) : (
                                        <Button
                                            size="sm"
                                            color="secondary"
                                            iconLeading={Plus}
                                            onClick={() => set("team", [...values.team, { userId: m.userId, role: "member" }])}
                                        >
                                            Add
                                        </Button>
                                    )}
                                </li>
                            );
                        })}
                    {!values.teamLater &&
                        values.teamInvites.map((i) => (
                            <li key={i.email} className="flex items-center gap-3 px-4 py-2.5">
                                <span className="flex size-10 items-center justify-center rounded-full bg-secondary text-fg-quaternary ring-1 ring-secondary">
                                    <Mail01 className="size-4" />
                                </span>
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm font-medium text-primary">{i.email}</p>
                                    <p className="text-xs text-tertiary">Invited when you create the project, as {i.role === "pm" ? "PM" : "Team Member"}</p>
                                </div>
                                <button
                                    type="button"
                                    aria-label={`Remove invite for ${i.email}`}
                                    onClick={() =>
                                        set(
                                            "teamInvites",
                                            values.teamInvites.filter((x) => x.email !== i.email),
                                        )
                                    }
                                    className="flex size-8 items-center justify-center rounded-md text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-secondary"
                                >
                                    <XClose className="size-4" />
                                </button>
                            </li>
                        ))}
                </ul>
                {!values.teamLater && (
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                        <Input
                            aria-label="Invite by email"
                            className="flex-1"
                            icon={Mail01}
                            type="email"
                            value={inviteEmail}
                            onChange={setInviteEmail}
                            placeholder="Invite someone new by email"
                            onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                    e.preventDefault();
                                    addInvite();
                                }
                            }}
                        />
                        <Select
                            value={inviteRole}
                            onChange={(v) => setInviteRole(v as "pm" | "member")}
                            options={[
                                { value: "member", label: "Team Member" },
                                { value: "pm", label: "PM" },
                            ]}
                            className="sm:w-40"
                        />
                        <Button color="secondary" size="md" iconLeading={UserPlus01} onClick={addInvite} isDisabled={!inviteEmail.trim()}>
                            Invite
                        </Button>
                    </div>
                )}
            </section>

            {values.kind === "client" && (
                <section className="flex flex-col gap-4">
                    <div className="flex flex-wrap items-center gap-3">
                        <h3 className="flex-1 font-display text-md font-semibold text-primary">{clientName ? `People at ${clientName}` : "Client people"}</h3>
                        <LaterToggle on={values.clientLater} onChange={(on) => set("clientLater", on)} />
                    </div>
                    {!values.clientLater && (
                        <>
                            {orgPeople.length > 0 && (
                                <ul className="flex flex-col divide-y divide-secondary rounded-xl ring-1 ring-secondary">
                                    {orgPeople.map((c) => {
                                        const on = values.clientUsers.some((u) => u.userId === c.userId);
                                        return (
                                            <li key={c.userId} className="flex items-center gap-3 px-4 py-2.5">
                                                <PersonAvatar name={c.name} email={c.email} muted={!on} />
                                                <div className="min-w-0 flex-1">
                                                    <p className="truncate text-sm font-medium text-primary">{c.name ?? c.email}</p>
                                                    <p className="truncate text-xs text-tertiary">
                                                        {c.role === "executive" ? "Sees every project of this client already" : c.email}
                                                    </p>
                                                </div>
                                                {c.role === "executive" ? (
                                                    <Pill>Executive</Pill>
                                                ) : on ? (
                                                    <Button
                                                        size="sm"
                                                        color="secondary"
                                                        onClick={() =>
                                                            set(
                                                                "clientUsers",
                                                                values.clientUsers.filter((u) => u.userId !== c.userId),
                                                            )
                                                        }
                                                    >
                                                        Remove
                                                    </Button>
                                                ) : (
                                                    <Button
                                                        size="sm"
                                                        color="secondary"
                                                        iconLeading={Plus}
                                                        onClick={() => set("clientUsers", [...values.clientUsers, { userId: c.userId }])}
                                                    >
                                                        Add
                                                    </Button>
                                                )}
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                            {fill && fill.contacts.length > 0 && (
                                <div className="flex flex-col gap-2 rounded-xl bg-secondary p-4 ring-1 ring-secondary ring-inset">
                                    <p className="flex items-center gap-1.5 text-sm font-semibold text-secondary">
                                        <Stars02 className="size-4 text-brand-secondary" /> Named in your documents
                                    </p>
                                    <ul className="flex flex-col gap-2">
                                        {fill.contacts.map((c) => (
                                            <li key={c.name} className="flex flex-wrap items-center gap-3 text-sm">
                                                <span className="min-w-0 flex-1">
                                                    <span className="font-medium text-primary">{c.name}</span>
                                                    <span className="text-tertiary">
                                                        {[c.role, c.email].filter(Boolean).length
                                                            ? `  ·  ${[c.role, c.email].filter(Boolean).join("  ·  ")}`
                                                            : ""}{" "}
                                                        · {c.source}
                                                    </span>
                                                </span>
                                                {c.email && !invitedClientEmails.has(c.email.toLowerCase()) ? (
                                                    <Button
                                                        size="sm"
                                                        color="secondary"
                                                        iconLeading={UserPlus01}
                                                        onClick={() => addClientInvite({ name: c.name, email: c.email!, approver: false })}
                                                    >
                                                        Invite
                                                    </Button>
                                                ) : !c.email ? (
                                                    <Button
                                                        size="sm"
                                                        color="link-gray"
                                                        onClick={() => setClientInvite({ name: c.name, email: "", approver: false })}
                                                    >
                                                        Add email
                                                    </Button>
                                                ) : (
                                                    <Pill tone="success">Added</Pill>
                                                )}
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                            {values.clientInvites.length > 0 && (
                                <ul className="flex flex-col divide-y divide-secondary rounded-xl ring-1 ring-secondary">
                                    {values.clientInvites.map((i) => (
                                        <li key={i.email} className="flex items-center gap-3 px-4 py-2.5">
                                            <span className="flex size-10 items-center justify-center rounded-full bg-secondary text-fg-quaternary ring-1 ring-secondary">
                                                <Mail01 className="size-4" />
                                            </span>
                                            <div className="min-w-0 flex-1">
                                                <p className="truncate text-sm font-medium text-primary">{i.name || i.email}</p>
                                                <p className="truncate text-xs text-tertiary">
                                                    {i.email} · Invited when you create the project{i.approver ? ", as an approver" : ""}
                                                </p>
                                            </div>
                                            <button
                                                type="button"
                                                aria-label={`Remove invite for ${i.email}`}
                                                onClick={() =>
                                                    set(
                                                        "clientInvites",
                                                        values.clientInvites.filter((x) => x.email !== i.email),
                                                    )
                                                }
                                                className="flex size-8 items-center justify-center rounded-md text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-secondary"
                                            >
                                                <XClose className="size-4" />
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            <div className="flex flex-col gap-3 rounded-xl p-4 ring-1 ring-secondary ring-inset">
                                <p className="text-sm font-semibold text-secondary">Invite someone from the client</p>
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                    <Input
                                        aria-label="Name"
                                        value={clientInvite.name}
                                        onChange={(v) => setClientInvite((c) => ({ ...c, name: v }))}
                                        placeholder="Name"
                                    />
                                    <Input
                                        aria-label="Email"
                                        type="email"
                                        value={clientInvite.email}
                                        onChange={(v) => setClientInvite((c) => ({ ...c, email: v }))}
                                        placeholder="Email"
                                    />
                                </div>
                                <div className="flex flex-wrap items-center gap-3">
                                    <label className="flex flex-1 items-center gap-2 text-sm text-secondary">
                                        <input
                                            type="checkbox"
                                            checked={clientInvite.approver}
                                            onChange={(e) => setClientInvite((c) => ({ ...c, approver: e.target.checked }))}
                                            className="size-4 rounded accent-brand-600"
                                        />
                                        Can approve plans and deliverables
                                    </label>
                                    <Button
                                        size="sm"
                                        color="secondary"
                                        iconLeading={UserPlus01}
                                        onClick={() => addClientInvite()}
                                        isDisabled={!clientInvite.email.trim() || !clientInvite.name.trim()}
                                    >
                                        Add invite
                                    </Button>
                                </div>
                            </div>
                        </>
                    )}
                </section>
            )}
        </div>
    );
};

const LaterToggle = ({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) => (
    <div role="radiogroup" className="flex rounded-lg bg-secondary p-0.5 ring-1 ring-secondary ring-inset">
        {[
            { v: false, label: "Add now" },
            { v: true, label: "Later" },
        ].map((o) => (
            <button
                key={o.label}
                type="button"
                role="radio"
                aria-checked={on === o.v}
                onClick={() => onChange(o.v)}
                className={cx(
                    "rounded-md px-3 py-1 text-sm font-semibold transition",
                    on === o.v ? "bg-primary text-primary shadow-xs ring-1 ring-secondary" : "text-tertiary hover:text-secondary",
                )}
            >
                {o.label}
            </button>
        ))}
    </div>
);

/* --------------------------------- 5. Review --------------------------------- */

const ReviewStep = ({
    draftId,
    values,
    set,
    files,
    fill,
    members,
    clientPeople,
    clientName,
    problems,
    preview,
    onEdit,
    showBudget = true,
}: {
    showBudget?: boolean;
    draftId: string;
    values: SetupValues;
    set: SetFn;
    files: SetupFile[];
    fill: FillResult | null;
    members: SetupPerson[];
    clientPeople: SetupClientPerson[];
    clientName: string | null;
    problems: ReturnType<typeof setupProblems>;
    preview?: boolean;
    onEdit: (s: SetupStep) => void;
}) => {
    const [pending, startCreate] = useTransition();
    const [error, setError] = useState<{ message: string; step?: SetupStep; nearMatch?: { id: string; name: string } } | null>(null);
    const later = laterItems(values, files.length);
    const name = (id: string, list: SetupPerson[]) => {
        const p = list.find((m) => m.userId === id);
        return p?.name ?? p?.email ?? "Someone";
    };

    const create = () => {
        if (preview) return;
        setError(null);
        startCreate(async () => {
            try {
                const r = await createFromDraftAction(draftId, values);
                if (r && !r.ok)
                    setError({
                        message: r.code === "create_failed" ? "We couldn't create the project. Nothing was lost." : r.message,
                        step: r.step,
                        nearMatch: r.nearMatch,
                    });
            } catch (e) {
                // A redirect means it worked; anything else is a network failure.
                if (e && typeof e === "object" && "digest" in e && String((e as { digest?: string }).digest).startsWith("NEXT_REDIRECT")) throw e;
                setError({ message: "We couldn't create the project. Nothing was lost." });
            }
        });
    };

    const money = formatMoney(values.budgetAmount ? Number(values.budgetAmount.replace(/,/g, "")) : null, values.budgetCurrency || null);

    return (
        <div className="flex max-w-3xl flex-col gap-6">
            <StepIntro title="Review" description="Check everything, then create the project. You can change any of it later." />

            {problems.length > 0 && (
                <FormAlert title="Fix these before creating">
                    <ul className="flex flex-col gap-1">
                        {problems.map((p) => (
                            <li key={`${p.step}-${p.field}-${p.message}`}>
                                {p.message}{" "}
                                <button type="button" onClick={() => onEdit(p.step)} className="font-semibold text-brand-secondary">
                                    Fix in {STEP_LABELS[p.step]}
                                </button>
                            </li>
                        ))}
                    </ul>
                </FormAlert>
            )}

            <ReviewSection title="Client" onEdit={() => onEdit("client")}>
                {values.kind === "internal"
                    ? "Internal project"
                    : values.kind === "client"
                      ? `Client project for ${clientName ?? "no client yet"}${values.newClient && !values.clientOrgId ? " (new client)" : ""}`
                      : "Not chosen"}
            </ReviewSection>

            <ReviewSection title="Details" onEdit={() => onEdit("details")}>
                <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
                    <Row label="Name" value={values.name.trim() || "Not set"} />
                    <Row
                        label="Dates"
                        value={
                            values.startDate || values.endDate ? `${formatDay(values.startDate) || "?"}  to  ${formatDay(values.endDate) || "?"}` : "Not set"
                        }
                    />
                    <Row label="Time zone" value={(values.timezone || "Not set").replace(/_/g, " ")} />
                    {values.kind === "client" && <Row label="Client time zone" value={(values.clientTimezone || "Not set").replace(/_/g, " ")} />}
                    {showBudget && <Row label="Budget (internal only)" value={[money, values.budgetNote.trim()].filter(Boolean).join("  ·  ") || "Not set"} />}
                    <Row label="Deliverables" value={values.deliverables.length ? `${values.deliverables.length}` : "None yet"} />
                </dl>
                {values.scopeSummary.trim() && (
                    <div className="mt-4 max-h-64 overflow-auto rounded-lg bg-secondary p-4 ring-1 ring-secondary ring-inset">
                        <Markdown source={values.scopeSummary} />
                    </div>
                )}
            </ReviewSection>

            <ReviewSection title="Documents" onEdit={() => onEdit("documents")}>
                {files.length ? files.map((f) => f.fileName).join(", ") : "None"}
                {fill && !fill.notProject && <span className="block text-tertiary">Read by AI. What it understood is kept with the project.</span>}
            </ReviewSection>

            <ReviewSection title="People" onEdit={() => onEdit("people")}>
                <p>
                    Team:{" "}
                    {values.teamLater || (values.team.length === 0 && values.teamInvites.length === 0)
                        ? "you, for now"
                        : [
                              "you (PM)",
                              ...values.team.map((t) => `${name(t.userId, members)}${t.role === "pm" ? " (PM)" : ""}`),
                              ...values.teamInvites.map((i) => `${i.email} (invite)`),
                          ].join(", ")}
                </p>
                {values.kind === "client" && (
                    <p>
                        Client people:{" "}
                        {values.clientLater || (values.clientUsers.length === 0 && values.clientInvites.length === 0)
                            ? "later"
                            : [
                                  ...values.clientUsers.map((u) => name(u.userId, clientPeople)),
                                  ...values.clientInvites.map((i) => `${i.name || i.email} (invite)`),
                              ].join(", ")}
                    </p>
                )}
            </ReviewSection>

            {fill && (fill.problems.length > 0 || fill.gaps.length > 0) && (
                <div className="flex flex-col gap-2 rounded-xl p-5 ring-1 ring-secondary ring-inset">
                    <p className="font-display text-md font-semibold text-primary">Found in your documents</p>
                    <ul className="flex flex-col gap-1.5 text-sm">
                        {fill.problems.map((p) => (
                            <li key={p} className="flex gap-2 text-warning-primary">
                                <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {p}
                            </li>
                        ))}
                        {fill.gaps.slice(0, 8).map((g, i) => (
                            <li key={`${g.text}-${i}`} className="flex gap-2 text-secondary">
                                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-fg-quaternary" />
                                <span>
                                    {g.text} <span className="text-tertiary">({g.sources.join("; ")})</span>
                                </span>
                            </li>
                        ))}
                    </ul>
                    {fill.gaps.length > 8 && <p className="text-sm text-tertiary">and {fill.gaps.length - 8} more. All of them go to the Gap Checker.</p>}
                </div>
            )}

            <div className="flex flex-col gap-2 rounded-xl bg-secondary p-5 ring-1 ring-secondary ring-inset">
                <p className="text-sm font-semibold text-secondary">Will be added to setup items</p>
                <p className="text-sm text-tertiary">{later.join(", ")}. They show on the project, each with one button to finish it.</p>
            </div>

            {error && (
                <FormAlert
                    title={error.nearMatch ? `Did you mean ${error.nearMatch.name}?` : undefined}
                    action={
                        error.nearMatch ? (
                            <div className="flex flex-wrap gap-2">
                                <Button
                                    size="sm"
                                    color="secondary"
                                    onClick={() => {
                                        set("clientOrgId", error.nearMatch!.id, "client");
                                        set("newClient", null, "client");
                                        setError(null);
                                    }}
                                >
                                    Use {error.nearMatch.name}
                                </Button>
                                <Button
                                    size="sm"
                                    color="tertiary"
                                    onClick={() => {
                                        set("newClient", { ...values.newClient!, confirmedNew: true }, "client");
                                        setError(null);
                                    }}
                                >
                                    No, it's a new client
                                </Button>
                            </div>
                        ) : error.step ? (
                            <Button size="sm" color="secondary" iconLeading={Edit05} onClick={() => onEdit(error.step!)}>
                                Go to {STEP_LABELS[error.step]}
                            </Button>
                        ) : (
                            <Button size="sm" color="secondary" onClick={create}>
                                Try again
                            </Button>
                        )
                    }
                >
                    {error.nearMatch ? `${error.nearMatch.name} is already one of your clients.` : error.message}
                </FormAlert>
            )}

            <div className="flex justify-end">
                <Button size="lg" onClick={create} isDisabled={problems.length > 0 || pending || preview}>
                    {pending ? <InlineSpinner label="Creating" /> : "Create project"}
                </Button>
            </div>
        </div>
    );
};

const ReviewSection = ({ title, onEdit, children }: { title: string; onEdit: () => void; children: React.ReactNode }) => (
    <section className="flex flex-col gap-3 rounded-xl p-5 ring-1 ring-secondary ring-inset">
        <div className="flex items-center gap-3">
            <h3 className="flex-1 font-display text-md font-semibold text-primary">{title}</h3>
            <Button size="sm" color="link-color" iconLeading={Edit05} onClick={onEdit} aria-label={`Edit ${title}`}>
                Edit
            </Button>
        </div>
        <div className="text-sm text-secondary">{children}</div>
    </section>
);

const Row = ({ label, value }: { label: string; value: string }) => (
    <div>
        <dt className="text-xs font-medium text-tertiary">{label}</dt>
        <dd className="text-sm text-primary">{value}</dd>
    </div>
);
