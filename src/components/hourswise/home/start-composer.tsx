"use client";

import { type FormEvent, startTransition, useRef, useState } from "react";
import { ArrowUp, File06, Paperclip, Plus, Stars02, Users01, XClose } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { startFromDocumentsAction } from "@/app/(app)/projects/actions";
import { FormAlert, useFormAction } from "@/components/hourswise/forms";
import { cx } from "@/utils/cx";

/**
 * Conversational starting point on Home (approved rules):
 * - Documents attached: they are uploaded and AI reads them (the only path that uses AI).
 * - Text only: no AI. Opens the short setup form with the text filled in. Instant and free.
 * - AI off or unavailable: the box says so; documents are still saved and setup is manual.
 */

export const ACCEPTED_DOCUMENTS = ".pdf,.doc,.docx,.txt,.md";
const MAX_FILES = 5;

export const StartComposer = ({
    aiAvailable = true,
    aiOffNote,
    hrefFor = (h: string) => h,
}: {
    aiAvailable?: boolean;
    aiOffNote?: string;
    hrefFor?: (href: string) => string;
}) => {
    const router = useRouter();
    const fileInput = useRef<HTMLInputElement>(null);
    const [text, setText] = useState("");
    const [files, setFiles] = useState<File[]>([]);
    const [state, action, pending] = useFormAction(startFromDocumentsAction);
    const canSubmit = (text.trim().length > 0 || files.length > 0) && !pending;

    const submit = (event?: FormEvent) => {
        event?.preventDefault();
        if (!canSubmit) return;
        if (files.length === 0) {
            // Text only never calls AI: straight to the setup form, prefilled.
            const brief = text.trim().slice(0, 500);
            const params = new URLSearchParams({ mode: "manual", name: brief.slice(0, 160) });
            if (brief.length > 60) params.set("brief", brief);
            router.push(hrefFor(`/projects/new?${params.toString()}`));
            return;
        }
        const form = new FormData();
        files.forEach((f) => form.append("documents", f));
        if (text.trim()) form.set("brief", text.trim());
        startTransition(() => action(form));
    };

    const addFiles = (list: FileList | null) => {
        if (!list) return;
        // Keyed by name and size so the same file isn't added twice.
        const byKey = new Map(files.map((f) => [`${f.name}:${f.size}`, f]));
        Array.from(list).forEach((f) => byKey.set(`${f.name}:${f.size}`, f));
        setFiles(Array.from(byKey.values()).slice(0, MAX_FILES));
    };

    return (
        <div className="flex flex-col gap-4">
            {state.message && <FormAlert>{state.message}</FormAlert>}
            <form
                onSubmit={submit}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                    e.preventDefault();
                    addFiles(e.dataTransfer.files);
                }}
                className="rounded-2xl border border-primary bg-primary p-2 shadow-lg transition focus-within:border-brand focus-within:ring-4 focus-within:ring-brand-100"
            >
                <label htmlFor="start-brief" className="sr-only">
                    Drop your SOW or PRD, or type a project name
                </label>
                <textarea
                    id="start-brief"
                    rows={2}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) submit(e);
                    }}
                    placeholder={files.length ? "Add a note for AI (optional), then press Enter" : "Drop your SOW or PRD, or type a project name…"}
                    className="w-full resize-none bg-transparent px-4 pt-3 pb-2 text-lg text-primary outline-none placeholder:text-placeholder"
                />

                {files.length > 0 && (
                    <ul className="flex flex-wrap gap-2 px-3 pb-2">
                        {files.map((f) => (
                            <li
                                key={`${f.name}:${f.size}`}
                                className="flex items-center gap-1.5 rounded-lg bg-secondary py-1 pr-1 pl-2 text-xs font-medium text-secondary ring-1 ring-secondary"
                            >
                                <File06 className="size-3.5 text-fg-quaternary" />
                                <span className="max-w-48 truncate">{f.name}</span>
                                <button
                                    type="button"
                                    aria-label={`Remove ${f.name}`}
                                    onClick={() => setFiles(files.filter((x) => x !== f))}
                                    className="rounded p-0.5 text-fg-quaternary hover:bg-primary_hover"
                                >
                                    <XClose className="size-3" />
                                </button>
                            </li>
                        ))}
                    </ul>
                )}

                <div className="flex items-center justify-between px-2 pb-1">
                    <div className="flex items-center gap-1">
                        <input ref={fileInput} type="file" multiple accept={ACCEPTED_DOCUMENTS} className="hidden" onChange={(e) => addFiles(e.target.files)} />
                        <button
                            type="button"
                            onClick={() => fileInput.current?.click()}
                            className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-tertiary outline-focus-ring transition hover:bg-primary_hover focus-visible:outline-2"
                        >
                            <Paperclip className="size-4" /> Attach documents
                        </button>
                        <span className="mx-1 hidden h-4 w-px bg-border-secondary sm:block" />
                        <span
                            className={cx(
                                "hidden items-center gap-1 px-2 text-xs font-medium sm:inline-flex",
                                aiAvailable ? "text-brand-secondary" : "text-tertiary",
                            )}
                        >
                            <Stars02 className="size-3.5" />
                            {aiAvailable ? "AI reads documents, you review" : (aiOffNote ?? "AI is off. Documents are saved and you set up manually")}
                        </span>
                    </div>
                    <button
                        type="submit"
                        disabled={!canSubmit}
                        aria-label={files.length ? "Upload and read documents" : "Continue to setup"}
                        className={cx(
                            "flex size-9 items-center justify-center rounded-lg text-white shadow-sm outline-focus-ring transition focus-visible:outline-2",
                            canSubmit
                                ? files.length && aiAvailable
                                    ? "hw-gradient hover:opacity-95"
                                    : "bg-brand-solid hover:bg-brand-solid_hover"
                                : "cursor-not-allowed bg-tertiary text-fg-quaternary shadow-none",
                        )}
                    >
                        {pending ? (
                            <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                        ) : (
                            <ArrowUp className="size-5" />
                        )}
                    </button>
                </div>
            </form>

            <div className="flex flex-wrap items-center justify-center gap-2">
                {[
                    { label: "Client project from an SOW", icon: File06, href: "/projects/new?mode=upload" },
                    { label: "Internal project", icon: Users01, href: "/projects/new?mode=manual&kind=internal" },
                    { label: "Set up manually", icon: Plus, href: "/projects/new?mode=manual" },
                ].map((c) => (
                    <a
                        key={c.label}
                        href={hrefFor(c.href)}
                        className="flex items-center gap-1.5 rounded-full bg-primary px-3.5 py-1.5 text-sm text-secondary ring-1 ring-secondary outline-focus-ring transition hover:bg-primary_hover focus-visible:outline-2"
                    >
                        <c.icon className="size-4 text-fg-quaternary" /> {c.label}
                    </a>
                ))}
            </div>
        </div>
    );
};
