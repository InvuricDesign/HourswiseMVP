import { Fragment, type ReactNode } from "react";
import { cx } from "@/utils/cx";

/**
 * A small, safe Markdown renderer for rich text fields (scope summary): headings, bullets,
 * numbered lists, bold and paragraphs. It builds React elements, never HTML strings, so
 * nothing typed or read from a document can inject markup.
 */

const inline = (text: string): ReactNode[] =>
    text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
        part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
            <strong key={i} className="font-semibold text-primary">
                {part.slice(2, -2)}
            </strong>
        ) : (
            <Fragment key={i}>{part}</Fragment>
        ),
    );

type Block = { kind: "h"; level: number; text: string } | { kind: "ul" | "ol"; items: string[] } | { kind: "p"; text: string };

export function parseMarkdown(source: string): Block[] {
    const blocks: Block[] = [];
    let para: string[] = [];
    const flush = () => {
        if (para.length) blocks.push({ kind: "p", text: para.join(" ") });
        para = [];
    };
    for (const raw of source.replace(/\r\n/g, "\n").split("\n")) {
        const line = raw.trimEnd();
        const heading = /^(#{1,3})\s+(.*)$/.exec(line.trim());
        const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
        const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
        if (!line.trim()) {
            flush();
        } else if (heading) {
            flush();
            blocks.push({ kind: "h", level: heading[1].length, text: heading[2] });
        } else if (bullet || numbered) {
            flush();
            const kind = bullet ? "ul" : "ol";
            const last = blocks[blocks.length - 1];
            const text = (bullet ?? numbered)![1];
            if (last && last.kind === kind) last.items.push(text);
            else blocks.push({ kind, items: [text] });
        } else {
            para.push(line.trim());
        }
    }
    flush();
    return blocks;
}

export const Markdown = ({ source, className }: { source: string; className?: string }) => (
    <div className={cx("flex flex-col gap-3 text-sm leading-6 text-secondary", className)}>
        {parseMarkdown(source).map((b, i) => {
            if (b.kind === "h")
                return (
                    <p key={i} className={cx("font-display font-semibold text-primary", b.level === 1 ? "text-lg" : "text-md")}>
                        {inline(b.text)}
                    </p>
                );
            if (b.kind === "p") return <p key={i}>{inline(b.text)}</p>;
            const List = b.kind === "ul" ? "ul" : "ol";
            return (
                <List key={i} className={cx("flex flex-col gap-1.5 pl-5", b.kind === "ul" ? "list-disc" : "list-decimal")}>
                    {b.items.map((it, j) => (
                        <li key={j} className="marker:text-fg-quaternary">
                            {inline(it)}
                        </li>
                    ))}
                </List>
            );
        })}
    </div>
);
