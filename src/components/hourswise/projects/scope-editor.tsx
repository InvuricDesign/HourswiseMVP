"use client";

import { useRef, useState } from "react";
import { Bold01, Eye, Heading01, List, Pencil01 } from "@untitledui/icons";
import { Markdown } from "@/components/hourswise/markdown";
import { cx } from "@/utils/cx";

/**
 * The scope summary editor (M05.01 step 2): a large text area, at least 12 lines visible,
 * with headings, bullets and bold. Stored as Markdown; Preview shows it as it will read.
 */
export const ScopeEditor = ({
    value,
    onChange,
    hint,
    label = "Scope summary",
}: {
    value: string;
    onChange: (v: string) => void;
    hint?: React.ReactNode;
    label?: string;
}) => {
    const area = useRef<HTMLTextAreaElement>(null);
    const [preview, setPreview] = useState(false);

    /** Adds a prefix to every selected line, or removes it when all lines already have it. */
    const toggleLinePrefix = (prefix: string) => {
        const el = area.current;
        if (!el) return;
        const start = value.lastIndexOf("\n", el.selectionStart - 1) + 1;
        const endBreak = value.indexOf("\n", el.selectionEnd);
        const end = endBreak === -1 ? value.length : endBreak;
        const lines = value.slice(start, end).split("\n");
        const all = lines.every((l) => l.startsWith(prefix));
        const next = lines
            .map((l) => {
                if (all) return l.slice(prefix.length);
                const bare = l.replace(/^(#{1,3}\s|[-*]\s)/, "");
                return bare ? prefix + bare : l;
            })
            .join("\n");
        onChange(value.slice(0, start) + next + value.slice(end));
        requestAnimationFrame(() => {
            el.focus();
            el.setSelectionRange(start, start + next.length);
        });
    };

    const bold = () => {
        const el = area.current;
        if (!el) return;
        const { selectionStart: s, selectionEnd: e } = el;
        const picked = value.slice(s, e) || "bold text";
        onChange(`${value.slice(0, s)}**${picked}**${value.slice(e)}`);
        requestAnimationFrame(() => {
            el.focus();
            el.setSelectionRange(s + 2, s + 2 + picked.length);
        });
    };

    const tool =
        "flex size-8 items-center justify-center rounded-md text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-secondary disabled:opacity-40";

    return (
        <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-secondary">{label}</span>
            <div className="overflow-hidden rounded-lg bg-primary shadow-xs ring-1 ring-primary ring-inset focus-within:ring-2 focus-within:ring-brand">
                <div className="flex items-center gap-0.5 border-b border-secondary px-1.5 py-1" role="toolbar" aria-label="Formatting">
                    <button type="button" className={tool} onClick={() => toggleLinePrefix("## ")} disabled={preview} aria-label="Heading" title="Heading">
                        <Heading01 className="size-4" />
                    </button>
                    <button
                        type="button"
                        className={tool}
                        onClick={() => toggleLinePrefix("- ")}
                        disabled={preview}
                        aria-label="Bulleted list"
                        title="Bulleted list"
                    >
                        <List className="size-4" />
                    </button>
                    <button type="button" className={tool} onClick={bold} disabled={preview} aria-label="Bold" title="Bold">
                        <Bold01 className="size-4" />
                    </button>
                    <span className="flex-1" />
                    <button
                        type="button"
                        onClick={() => setPreview((p) => !p)}
                        className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold text-tertiary transition hover:bg-primary_hover hover:text-secondary"
                    >
                        {preview ? <Pencil01 className="size-3.5" /> : <Eye className="size-3.5" />}
                        {preview ? "Edit" : "Preview"}
                    </button>
                </div>
                {preview ? (
                    <div className="min-h-[19.5rem] px-3.5 py-3">
                        {value.trim() ? <Markdown source={value} /> : <p className="text-sm text-quaternary">Nothing written yet.</p>}
                    </div>
                ) : (
                    <textarea
                        ref={area}
                        aria-label={label}
                        value={value}
                        onChange={(e) => onChange(e.target.value)}
                        rows={12}
                        placeholder={"What the project delivers, in a few lines or bullets.\n\n## In scope\n- Website redesign\n- Content migration"}
                        className={cx(
                            "block max-h-[40rem] min-h-[19.5rem] w-full resize-y bg-transparent px-3.5 py-3 text-md leading-6 text-primary outline-none placeholder:text-placeholder",
                        )}
                        style={{ fieldSizing: "content" } as React.CSSProperties}
                    />
                )}
            </div>
            {hint && <span className="text-sm text-tertiary">{hint}</span>}
        </div>
    );
};
