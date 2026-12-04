"use client";

import { type FormEvent, useRef, useState } from "react";
import { ArrowUp, File06, Paperclip, Plus, Stars02, Users01, XClose } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { cx } from "@/utils/cx";

/**
 * The conversational starting point on Home: drop an SOW or PRD, or describe the
 * project in a sentence. Hands off to project creation (W02 TF01), which does the
 * AI extraction and the review step.
 */

const ACCEPTED = ".pdf,.doc,.docx,.txt,.md";

export const StartComposer = ({ hrefFor = (h: string) => h }: { hrefFor?: (href: string) => string }) => {
    const router = useRouter();
    const fileInput = useRef<HTMLInputElement>(null);
    const [text, setText] = useState("");
    const [files, setFiles] = useState<File[]>([]);
    const canSubmit = text.trim().length > 0 || files.length > 0;

    const submit = (event?: FormEvent) => {
        event?.preventDefault();
        if (!canSubmit) return;
        const params = new URLSearchParams({ mode: files.length ? "upload" : "describe" });
        if (text.trim()) params.set("brief", text.trim().slice(0, 500));
        router.push(hrefFor(`/projects/new?${params.toString()}`));
    };

    const addFiles = (list: FileList | null) => {
        if (!list) return;
        // Keyed by name and size so the same file can't be added twice.
        const byKey = new Map(files.map((f) => [`${f.name}:${f.size}`, f]));
        Array.from(list).forEach((f) => byKey.set(`${f.name}:${f.size}`, f));
        setFiles(Array.from(byKey.values()));
    };

    return (
        <div className="flex flex-col gap-4">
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
                    Describe your project or attach documents
                </label>
                <textarea
                    id="start-brief"
                    rows={2}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) submit(e);
                    }}
                    placeholder="Drop an SOW or PRD, or describe the project in a sentence…"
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
                        <input ref={fileInput} type="file" multiple accept={ACCEPTED} className="hidden" onChange={(e) => addFiles(e.target.files)} />
                        <button
                            type="button"
                            onClick={() => fileInput.current?.click()}
                            className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-tertiary outline-focus-ring transition hover:bg-primary_hover focus-visible:outline-2"
                        >
                            <Paperclip className="size-4" /> Attach documents
                        </button>
                        <span className="mx-1 hidden h-4 w-px bg-border-secondary sm:block" />
                        <span className="hidden items-center gap-1 px-2 text-xs font-medium text-brand-secondary sm:inline-flex">
                            <Stars02 className="size-3.5" /> AI drafts, you review
                        </span>
                    </div>
                    <button
                        type="submit"
                        disabled={!canSubmit}
                        aria-label="Start project"
                        className={cx(
                            "flex size-9 items-center justify-center rounded-lg text-white shadow-sm outline-focus-ring transition focus-visible:outline-2",
                            canSubmit ? "hw-gradient hover:opacity-95" : "cursor-not-allowed bg-tertiary text-fg-quaternary shadow-none",
                        )}
                    >
                        <ArrowUp className="size-5" />
                    </button>
                </div>
            </form>

            <div className="flex flex-wrap items-center justify-center gap-2">
                {[
                    { label: "Client project from an SOW", icon: File06, href: "/projects/new?mode=upload&kind=client" },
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
