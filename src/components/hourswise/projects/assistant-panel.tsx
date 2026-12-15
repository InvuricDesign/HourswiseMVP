"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { MessageChatSquare, Send01, Stars02, Trash01, XClose } from "@untitledui/icons";
import { askAction, clearThreadAction, loadThreadAction } from "@/app/(app)/projects/[id]/insight-actions";
import { FormAlert } from "@/components/hourswise/forms";
import { InlineSpinner } from "@/components/hourswise/states";
import type { AssistantMessage } from "@/server/ports";
import { cx } from "@/utils/cx";

const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again." };
const SAMPLES = ["What is out of scope?", "When is the next milestone?", "Which gaps block the start?"];

/** Ask about this project (M05.07): a side panel on every project page. Read only; answers cite their sources. */
export const AssistantButton = ({ projectId, projectName }: { projectId: string; projectName: string }) => {
    const [open, setOpen] = useState(false);
    return (
        <>
            <button
                type="button"
                onClick={() => setOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold text-secondary ring-1 ring-primary transition ring-inset hover:bg-primary_hover"
            >
                <Stars02 className="size-4 text-fg-brand-primary" /> Ask
            </button>
            {open && <AssistantPanel projectId={projectId} projectName={projectName} onClose={() => setOpen(false)} />}
        </>
    );
};

const AssistantPanel = ({ projectId, projectName, onClose }: { projectId: string; projectName: string; onClose: () => void }) => {
    const [messages, setMessages] = useState<AssistantMessage[] | null>(null);
    const [ai, setAi] = useState<{ available: boolean; message: string | null }>({ available: true, message: null });
    const [question, setQuestion] = useState("");
    const [asking, setAsking] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [pending, start] = useTransition();
    const end = useRef<HTMLDivElement>(null);
    const input = useRef<HTMLTextAreaElement>(null);

    const load = () =>
        start(async () => {
            setError(null);
            const r = await loadThreadAction(projectId).catch(() => unreachable);
            if (r.ok) {
                setMessages(r.messages);
                setAi(r.ai);
            } else setError(r.message);
        });

    // Effects return nothing but a clean up: load() hands back what startTransition returns, which React would try to call on close.
    useEffect(() => {
        load();
    }, [projectId]);
    useEffect(() => {
        end.current?.scrollIntoView({ block: "end" });
    }, [messages, asking]);
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onClose]);

    const ask = (q: string) => {
        const text = q.trim();
        if (!text || asking) return;
        setError(null);
        setAsking(text);
        setQuestion("");
        start(async () => {
            const r = await askAction(projectId, text).catch(() => unreachable);
            setAsking(null);
            if (r.ok) setMessages((m) => [...(m ?? []), r.question, r.answer]);
            else {
                setError(r.message);
                setQuestion(text);
                input.current?.focus();
            }
        });
    };

    const clear = () =>
        start(async () => {
            const r = await clearThreadAction(projectId).catch(() => unreachable);
            if (r.ok) setMessages([]);
            else setError(r.message);
        });

    return (
        <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={`Ask about ${projectName}`}>
            <button type="button" aria-label="Close" className="absolute inset-0 bg-black/10" onClick={onClose} />
            <div className="relative flex h-full w-full max-w-[440px] flex-col border-l border-secondary bg-primary shadow-xl motion-safe:animate-[hw-rise_200ms_ease-out]">
                <header className="flex items-center gap-3 border-b border-secondary px-5 py-4">
                    <span className="flex size-8 items-center justify-center rounded-lg hw-gradient text-white">
                        <Stars02 className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                        <h2 className="font-display text-md font-semibold text-primary">Ask about this project</h2>
                        <p className="truncate text-xs text-tertiary">{projectName}</p>
                    </div>
                    {messages && messages.length > 0 && (
                        <button
                            type="button"
                            onClick={clear}
                            disabled={pending}
                            aria-label="Clear conversation"
                            className="rounded-lg p-2 text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-secondary"
                        >
                            <Trash01 className="size-4" />
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close"
                        className="rounded-lg p-2 text-fg-quaternary transition hover:bg-primary_hover hover:text-fg-secondary"
                    >
                        <XClose className="size-5" />
                    </button>
                </header>

                {!ai.available && (
                    <p className="border-b border-secondary bg-secondary px-5 py-2.5 text-xs text-tertiary">
                        {ai.message ?? "AI is unavailable."} Answers are search results from the project.
                    </p>
                )}

                <div className="flex-1 overflow-y-auto px-5 py-4">
                    {messages === null ? (
                        <div className="flex flex-col gap-3" aria-busy>
                            {[0, 1].map((i) => (
                                <div key={i} className="h-14 animate-pulse rounded-xl bg-secondary" />
                            ))}
                        </div>
                    ) : messages.length === 0 && !asking ? (
                        <div className="flex flex-col items-start gap-3 pt-6">
                            <span className="flex size-10 items-center justify-center rounded-lg bg-secondary text-fg-quaternary ring-1 ring-secondary ring-inset">
                                <MessageChatSquare className="size-5" />
                            </span>
                            <p className="text-sm font-semibold text-primary">Ask anything about this project</p>
                            <p className="text-sm text-tertiary">
                                Answers come only from its documents, plan and gaps, with the source. It can't change anything.
                            </p>
                            <div className="flex flex-wrap gap-2 pt-1">
                                {SAMPLES.map((s) => (
                                    <button
                                        key={s}
                                        type="button"
                                        onClick={() => ask(s)}
                                        className="rounded-full px-3 py-1 text-sm text-secondary ring-1 ring-secondary transition hover:bg-primary_hover"
                                    >
                                        {s}
                                    </button>
                                ))}
                            </div>
                        </div>
                    ) : (
                        <ol className="flex flex-col gap-4">
                            {messages.map((m) => (
                                <li key={m.id} className={cx("flex", m.role === "user" && "justify-end")}>
                                    {m.role === "user" ? (
                                        <p className="max-w-[85%] rounded-xl bg-brand-solid px-3.5 py-2 text-sm text-white">{m.content}</p>
                                    ) : (
                                        <Answer m={m} />
                                    )}
                                </li>
                            ))}
                            {asking && (
                                <>
                                    <li className="flex justify-end">
                                        <p className="max-w-[85%] rounded-xl bg-brand-solid px-3.5 py-2 text-sm text-white">{asking}</p>
                                    </li>
                                    <li className="flex items-center gap-2 text-sm text-tertiary">
                                        <InlineSpinner /> Looking through the project
                                    </li>
                                </>
                            )}
                        </ol>
                    )}
                    <div ref={end} />
                </div>

                <form
                    className="border-t border-secondary px-5 py-4"
                    onSubmit={(e) => {
                        e.preventDefault();
                        ask(question);
                    }}
                >
                    {error && (
                        <div className="mb-3">
                            <FormAlert>{error}</FormAlert>
                        </div>
                    )}
                    <div className="flex items-end gap-2 rounded-xl px-3 py-2 ring-1 ring-primary ring-inset focus-within:ring-2 focus-within:ring-brand">
                        <textarea
                            ref={input}
                            value={question}
                            rows={1}
                            maxLength={1000}
                            autoFocus
                            aria-label="Your question"
                            placeholder="Ask a question about this project"
                            onChange={(e) => setQuestion(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter" && !e.shiftKey) {
                                    e.preventDefault();
                                    ask(question);
                                }
                            }}
                            className="max-h-32 flex-1 resize-none bg-transparent py-1 text-sm text-primary outline-none placeholder:text-placeholder"
                        />
                        <button
                            type="submit"
                            aria-label="Send"
                            disabled={!question.trim() || !!asking}
                            className={cx(
                                "flex size-8 shrink-0 items-center justify-center rounded-lg text-white transition disabled:opacity-40",
                                ai.available ? "hw-gradient" : "bg-brand-solid",
                            )}
                        >
                            <Send01 className="size-4" />
                        </button>
                    </div>
                    <p className="mt-2 text-xs text-quaternary">Kept for you for 30 days. Only you see this conversation.</p>
                </form>
            </div>
        </div>
    );
};

const Answer = ({ m }: { m: AssistantMessage }) => (
    <div className="max-w-[92%]">
        <div className="flex flex-col gap-1 text-sm text-secondary">
            {m.content.split("\n").map((line, i) => (
                <p key={i}>{line}</p>
            ))}
        </div>
        {m.sources.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
                {m.sources.map((s) =>
                    s.link ? (
                        <a
                            key={s.id}
                            href={s.link}
                            className="rounded-md bg-secondary px-2 py-0.5 text-xs font-medium text-secondary ring-1 ring-secondary transition hover:bg-tertiary"
                        >
                            {s.source}
                        </a>
                    ) : (
                        <span key={s.id} className="rounded-md bg-secondary px-2 py-0.5 text-xs text-tertiary ring-1 ring-secondary">
                            {s.source}
                        </span>
                    ),
                )}
            </div>
        )}
        {m.fallback && <p className="mt-1 text-xs text-quaternary">Search result, not an AI answer.</p>}
    </div>
);
