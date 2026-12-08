"use client";

import { type FormEvent, startTransition, useRef, useState } from "react";
import { ArrowUp, File06, Paperclip, Plus, SearchLg, Stars02, Users01, XClose } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { understandStartAction } from "@/app/(app)/home/actions";
import { startFromDocumentsAction } from "@/app/(app)/projects/actions";
import { FormAlert, useFormAction } from "@/components/hourswise/forms";
import { type StartIntent, needsAi, understandStart } from "@/server/domain/home";
import { cx } from "@/utils/cx";

/**
 * Conversational starting point on Home (approved rules):
 * - Documents attached: they are uploaded and AI reads them (the only path that uses AI).
 * - Text only: no AI. Opens the short setup form with the text filled in. Instant and free.
 * - AI off or unavailable: the box says so; documents are still saved and setup is manual.
 *
 * With a Home context (Spec A, M04.01) the box also understands requests, without AI: start an action
 * (opens the right screen, filled in, nothing created until the person confirms), answer what Hourswise
 * already knows about a project, offer choices when unsure, or search. Answers are compact cards.
 */

export type StartContext = {
    canCreate: boolean;
    /** Design gallery: never calls the server. */
    preview?: boolean;
    projects: { id: string; name: string }[];
    clients: { id: string; name: string }[];
    chips: { label: string; text: string }[];
    summaries: Record<
        string,
        {
            status: string;
            dates: string | null;
            nextMilestone: { title: string; date: string } | null;
            setupLeft: number;
            teamSize: number;
            pmNames: string[];
            blockers?: { id: string; title: string; waitingOn: string | null; openedAt: string }[] | null;
        }
    >;
};

const STATUS: Record<string, string> = { setup: "Setting up", planning: "Planning", active: "Active", on_hold: "On hold", closed: "Closed" };
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export const ACCEPTED_DOCUMENTS = ".pdf,.doc,.docx,.txt,.md";
const MAX_FILES = 5;

export const StartComposer = ({
    aiAvailable = true,
    aiOffNote,
    hrefFor = (h: string) => h,
    context,
}: {
    aiAvailable?: boolean;
    aiOffNote?: string;
    hrefFor?: (href: string) => string;
    /** Home (M04.01): what the person can see, for understanding requests and suggesting chips. */
    context?: StartContext;
}) => {
    const router = useRouter();
    const fileInput = useRef<HTMLInputElement>(null);
    const [text, setText] = useState("");
    const [files, setFiles] = useState<File[]>([]);
    const [state, action, pending] = useFormAction(startFromDocumentsAction);
    const [answer, setAnswer] = useState<{ asked: string; intent: StartIntent; byAi?: boolean; thinking?: boolean } | null>(null);
    const canAttach = !context || context.canCreate;
    const canSubmit = (text.trim().length > 0 || files.length > 0) && !pending;

    const submit = (event?: FormEvent) => {
        event?.preventDefault();
        if (!canSubmit) return;
        if (files.length === 0 && context) {
            act(text);
            return;
        }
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

    /** Understand typed text (no AI) and act: open a screen, or show a compact card. */
    const act = (typed: string) => {
        if (!context) return;
        const ruled = understandStart(typed, context);
        // Rules first; a sentence they can't place goes to AI when it's on (decision of 8 Dec 2026).
        if (aiAvailable && !context.preview && needsAi(ruled, typed)) {
            setAnswer({ asked: typed.trim(), intent: ruled, thinking: true });
            void understandStartAction(typed)
                .then((r) => follow(typed, r.intent, r.byAi))
                .catch(() => follow(typed, ruled.kind === "beyond" ? ruled : { kind: "search", text: typed.trim() }, false));
            return;
        }
        follow(typed, ruled, false);
    };

    const follow = (typed: string, intent: StartIntent, byAi: boolean) => {
        if (intent.kind === "create") {
            const params = new URLSearchParams({ mode: "manual", name: intent.name });
            if (intent.clientName) params.set("client", intent.clientName);
            router.push(hrefFor(`/projects/new?${params.toString()}`));
            return;
        }
        if (intent.kind === "open") return router.push(hrefFor(`/projects/${intent.project.id}`));
        if (intent.kind === "invite") return router.push(hrefFor("/people?invite=1"));
        if (intent.kind === "question" && intent.topic === "plan") return router.push(hrefFor(`/projects/${intent.project.id}/plan`));
        setAnswer({ asked: typed.trim(), intent, byAi });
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
                    placeholder={
                        files.length
                            ? "Add a note for AI (optional), then press Enter"
                            : context
                              ? "Ask about a project or start something"
                              : "Drop your SOW or PRD, or type a project name…"
                    }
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
                    <div className={cx("flex items-center gap-1", !canAttach && "invisible")}>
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

            {answer && context && <AnswerCard answer={answer} context={context} hrefFor={hrefFor} onClose={() => setAnswer(null)} onPick={(t) => act(t)} />}

            {context ? (
                <div className="flex flex-wrap items-center justify-center gap-2">
                    {context.chips.map((c) => (
                        <button
                            key={c.label}
                            type="button"
                            onClick={() =>
                                c.text === "invite"
                                    ? router.push(hrefFor("/people?invite=1"))
                                    : c.text === "Create a project"
                                      ? router.push(hrefFor("/projects/new"))
                                      : act(c.text)
                            }
                            className="flex items-center gap-1.5 rounded-full bg-primary px-3.5 py-1.5 text-sm text-secondary ring-1 ring-secondary outline-focus-ring transition hover:bg-primary_hover focus-visible:outline-2"
                        >
                            {c.label}
                        </button>
                    ))}
                </div>
            ) : (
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
            )}
        </div>
    );
};

/** The answer to a typed request: a compact card under the box, never a chat thread (M04.01). */
const AnswerCard = ({
    answer,
    context,
    hrefFor,
    onClose,
    onPick,
}: {
    answer: { asked: string; intent: StartIntent; byAi?: boolean; thinking?: boolean };
    context: StartContext;
    hrefFor: (h: string) => string;
    onClose: () => void;
    onPick: (text: string) => void;
}) => {
    const { intent } = answer;
    let body: React.ReactNode;
    if (answer.thinking) body = <p className="text-tertiary">Understanding your request…</p>;
    else if (intent.kind === "unknown_project") body = <p>I can't see a project called that.</p>;
    else if (intent.kind === "no_create") body = <p>You can't create projects in this workspace. Ask an Admin, or ask about a project you can see.</p>;
    else if (intent.kind === "beyond") body = <p>I can help with your projects in Hourswise. Try asking what's blocked or what's due this week.</p>;
    else if (intent.kind === "choose") {
        body = (
            <div className="flex flex-col gap-2">
                <p>Do you mean {intent.projects.map((p) => p.name).join(" or ")}?</p>
                <div className="flex flex-wrap gap-2">
                    {intent.projects.map((p) => (
                        <button
                            key={p.id}
                            type="button"
                            onClick={() =>
                                onPick(
                                    intent.topic === "open"
                                        ? p.name
                                        : `${intent.topic === "blocked" ? "What's blocked on" : intent.topic === "due" ? "What's due on" : intent.topic === "plan" ? "Draft a plan for" : "Summarise"} ${p.name}`,
                                )
                            }
                            className="rounded-full bg-primary px-3 py-1 text-sm font-medium text-secondary ring-1 ring-secondary transition hover:bg-primary_hover"
                        >
                            {p.name}
                        </button>
                    ))}
                </div>
            </div>
        );
    } else if (intent.kind === "question") {
        const s = context.summaries[intent.project.id];
        const link = (
            <a href={hrefFor(`/projects/${intent.project.id}`)} className="font-semibold text-brand-secondary hover:underline">
                Open {intent.project.name}
            </a>
        );
        if (intent.topic === "blocked") {
            const blockers = s?.blockers ?? null;
            body =
                blockers && blockers.length > 0 ? (
                    <div className="flex flex-col gap-1">
                        <p className="font-semibold text-primary">
                            {blockers.length} open {blockers.length === 1 ? "blocker" : "blockers"} on {intent.project.name}
                        </p>
                        <ul className="flex flex-col gap-0.5">
                            {blockers.slice(0, 5).map((b) => (
                                <li key={b.id}>
                                    <a href={hrefFor(`/projects/${intent.project.id}/risks?item=${b.id}`)} className="text-brand-secondary hover:underline">
                                        {b.title}
                                    </a>
                                    {b.waitingOn === "client" ? ", waiting on the client" : b.waitingOn === "teammate" ? ", waiting on a teammate" : ""}
                                </li>
                            ))}
                        </ul>
                        {blockers.length > 5 && <p>And {blockers.length - 5} more.</p>}
                        <p>{link}</p>
                    </div>
                ) : (
                    <p>
                        {blockers ? `Nothing is blocked on ${intent.project.name}.` : `We couldn't read the blockers on ${intent.project.name} right now.`}{" "}
                        {link}
                    </p>
                );
        } else if (intent.topic === "due") {
            body = (
                <p>
                    {s?.nextMilestone
                        ? `Next milestone on ${intent.project.name}: ${s.nextMilestone.title}, ${day(s.nextMilestone.date)}.`
                        : `${intent.project.name} has no upcoming milestone in its plan.`}{" "}
                    {link}
                </p>
            );
        } else {
            body = (
                <div className="flex flex-col gap-1">
                    <p className="font-semibold text-primary">{intent.project.name}</p>
                    <ul className="flex flex-col gap-0.5">
                        <li>
                            Status: {STATUS[s?.status ?? ""] ?? "Unknown"}
                            {s?.dates
                                ? `, ${s.dates
                                      .split(" to ")
                                      .map((d) => (d === "?" ? "not set" : day(d)))
                                      .join(" to ")}`
                                : ", no dates yet"}
                        </li>
                        <li>
                            {s?.pmNames.length ? `PM: ${s.pmNames.join(", ")}` : "No PM"}
                            {s ? `, ${s.teamSize} on the team` : ""}
                        </li>
                        <li>{s?.nextMilestone ? `Next milestone: ${s.nextMilestone.title}, ${day(s.nextMilestone.date)}` : "No upcoming milestone"}</li>
                        {s && s.setupLeft > 0 && (
                            <li>
                                {s.setupLeft} setup {s.setupLeft === 1 ? "item" : "items"} left
                            </li>
                        )}
                    </ul>
                    <p className="text-xs text-quaternary">Progress, health and blockers join this summary in later modules.</p>
                    <p>{link}</p>
                </div>
            );
        }
    } else if (intent.kind === "search") {
        const term = intent.text.toLowerCase();
        const projects = context.projects.filter((p) => p.name.toLowerCase().includes(term)).slice(0, 5);
        const clients = context.clients.filter((c) => c.name.toLowerCase().includes(term)).slice(0, 3);
        body =
            projects.length + clients.length === 0 ? (
                <p>No project or client matches "{intent.text}". Try a project name, or ask what's blocked or due.</p>
            ) : (
                <ul className="flex flex-col gap-1">
                    {projects.map((p) => (
                        <li key={p.id}>
                            <a href={hrefFor(`/projects/${p.id}`)} className="font-medium text-primary hover:underline">
                                {p.name}
                            </a>{" "}
                            <span className="text-tertiary">Project</span>
                        </li>
                    ))}
                    {clients.map((c) => (
                        <li key={c.id}>
                            <a href={hrefFor(`/clients/${c.id}`)} className="font-medium text-primary hover:underline">
                                {c.name}
                            </a>{" "}
                            <span className="text-tertiary">Client</span>
                        </li>
                    ))}
                </ul>
            );
    } else body = null;

    return (
        <div className="flex hw-rise gap-3 rounded-xl border border-secondary bg-primary p-4 text-sm text-secondary shadow-xs" role="status" aria-live="polite">
            <SearchLg className="mt-0.5 size-4 shrink-0 text-fg-quaternary" />
            <div className="min-w-0 flex-1 flex-col gap-1">
                <p className="mb-1 flex items-center gap-2 text-xs text-quaternary">
                    <span className="truncate">{answer.asked}</span>
                    {(answer.byAi || answer.thinking) && (
                        <span className="inline-flex shrink-0 items-center gap-1 font-semibold">
                            <Stars02 className="size-3 text-fg-brand-primary" />
                            <span className="hw-gradient-text">{answer.thinking ? "AI is reading" : "Understood by AI"}</span>
                        </span>
                    )}
                </p>
                {body}
            </div>
            <button
                type="button"
                aria-label="Close answer"
                onClick={onClose}
                className="h-fit rounded-md p-1 text-fg-quaternary transition hover:bg-primary_hover"
            >
                <XClose className="size-4" />
            </button>
        </div>
    );
};
