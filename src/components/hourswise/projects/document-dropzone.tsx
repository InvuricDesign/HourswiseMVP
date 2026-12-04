"use client";

import { type ReactNode, startTransition, useRef, useState } from "react";
import { File06, UploadCloud02, XClose } from "@untitledui/icons";
import { Button } from "@/components/base/buttons/button";
import { FormAlert, useFormAction } from "@/components/hourswise/forms";
import type { FormState } from "@/lib/form-state";
import { cx } from "@/utils/cx";

const ACCEPTED = ".pdf,.doc,.docx,.txt,.md";
const MAX_FILES = 5;
const MAX_BYTES = 20 * 1024 * 1024;

export const formatBytes = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/**
 * Drag and drop (or browse) for project documents. Checks type and size in the
 * browser for instant feedback; the server checks again.
 */
export const DocumentDropzone = ({
    action,
    submitLabel,
    pendingLabel,
    title = "Drop your SOW or PRD here",
    description,
    extraFields,
    accent = false,
    compact = false,
}: {
    action: (prev: FormState, form: FormData) => Promise<FormState>;
    submitLabel: string;
    pendingLabel: string;
    title?: string;
    description?: ReactNode;
    extraFields?: (form: FormData) => void;
    /** Brand gradient on the icon and button: use only where AI will read the files. */
    accent?: boolean;
    compact?: boolean;
}) => {
    const input = useRef<HTMLInputElement>(null);
    const [files, setFiles] = useState<File[]>([]);
    const [problem, setProblem] = useState<string | null>(null);
    const [dragging, setDragging] = useState(false);
    const [state, formAction, pending] = useFormAction(action);

    const add = (list: FileList | null) => {
        if (!list) return;
        const allowed = new Set(ACCEPTED.split(","));
        const byKey = new Map(files.map((f) => [`${f.name}:${f.size}`, f]));
        const rejected: string[] = [];
        Array.from(list).forEach((f) => {
            const ext = `.${f.name.split(".").pop()?.toLowerCase()}`;
            if (!allowed.has(ext)) rejected.push(`${f.name} isn't a PDF, Word or text file.`);
            else if (f.size > MAX_BYTES) rejected.push(`${f.name} is larger than 20 MB.`);
            else byKey.set(`${f.name}:${f.size}`, f);
        });
        const next = Array.from(byKey.values());
        if (next.length > MAX_FILES) rejected.push(`You can add up to ${MAX_FILES} documents at a time.`);
        setFiles(next.slice(0, MAX_FILES));
        setProblem(rejected[0] ?? null);
    };

    const submit = () => {
        const form = new FormData();
        files.forEach((f) => form.append("documents", f));
        extraFields?.(form);
        startTransition(() => formAction(form));
    };

    return (
        <div className="flex flex-col gap-4">
            {(problem || (state.status === "error" && state.message)) && <FormAlert>{problem ?? state.message}</FormAlert>}
            {state.status === "success" && state.message && <FormAlert tone="success">{state.message}</FormAlert>}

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
                    "flex flex-col items-center gap-4 rounded-xl border-[1.5px] border-dashed text-center transition",
                    compact ? "px-6 py-6" : "px-8 py-10",
                    dragging ? "border-brand bg-brand-primary/50" : "border-primary bg-secondary/50",
                )}
            >
                <span
                    className={cx(
                        "flex size-11 items-center justify-center rounded-xl shadow-sm",
                        accent ? "hw-gradient text-white" : "bg-primary text-fg-secondary ring-1 ring-secondary",
                    )}
                >
                    <UploadCloud02 className="size-5" />
                </span>
                <div className="flex flex-col gap-1">
                    <p className="font-display text-md font-semibold text-primary">{title}</p>
                    <p className="text-sm text-tertiary">{description ?? "PDF, Word or text, up to 20 MB each, 5 at a time."}</p>
                </div>
                <input
                    ref={input}
                    type="file"
                    multiple
                    accept={ACCEPTED}
                    className="hidden"
                    onChange={(e) => add(e.target.files)}
                    data-testid="document-input"
                />
                <Button type="button" color="secondary" size="sm" onClick={() => input.current?.click()}>
                    Browse files
                </Button>
            </div>

            {files.length > 0 && (
                <ul className="flex flex-col divide-y divide-secondary rounded-xl ring-1 ring-secondary">
                    {files.map((f) => (
                        <li key={`${f.name}:${f.size}`} className="flex items-center gap-3 px-4 py-3">
                            <span className="flex size-9 items-center justify-center rounded-lg bg-secondary text-fg-quaternary">
                                <File06 className="size-[18px]" />
                            </span>
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-medium text-primary">{f.name}</p>
                                <p className="text-xs text-tertiary">{formatBytes(f.size)}</p>
                            </div>
                            <button
                                type="button"
                                aria-label={`Remove ${f.name}`}
                                onClick={() => setFiles(files.filter((x) => x !== f))}
                                className="rounded p-1 text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-tertiary"
                            >
                                <XClose className="size-4" />
                            </button>
                        </li>
                    ))}
                </ul>
            )}

            {files.length > 0 && (
                <Button
                    type="button"
                    size="md"
                    onClick={submit}
                    isLoading={pending}
                    showTextWhileLoading
                    className={cx("self-end", accent && "border-0 hw-gradient ring-0 hover:opacity-95")}
                >
                    {pending ? pendingLabel : submitLabel}
                </Button>
            )}
        </div>
    );
};
