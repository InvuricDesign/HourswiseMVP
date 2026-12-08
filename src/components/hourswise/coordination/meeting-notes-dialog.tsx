"use client";

import { useState, useTransition } from "react";
import { Plus, Stars02, Trash01, UploadCloud02 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { type ExtractAnswer, extractNotesAction, saveMeetingAction } from "@/app/(app)/coordination-actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { Sheet } from "@/components/hourswise/people/people-kit";
import { AIUnavailableNotice } from "@/components/hourswise/states";
import type { Attendee } from "@/server/domain/coordination";
import { cx } from "@/utils/cx";

const field = "h-10 w-full rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
const area = "w-full rounded-lg bg-primary px-3 py-2 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
const todayIso = () => new Date().toISOString().slice(0, 10);

type Person = { userId: string; name: string; role: "pm" | "member" | "client" };
type ActionDraft = { key: string; title: string; ownerId: string | null; ownerName: string | null; dueDate: string | null; quote: string };
type DecisionDraft = { key: string; text: string; quote: string };

/**
 * Add meeting notes (M09.02): paste or upload the notes, let AI suggest actions and decisions (each quoting its line),
 * keep, edit or remove each, then save the meeting. AI unavailable: the notes stay beside the form to add items by hand.
 */
export const MeetingNotesDialog = ({
    open,
    projectId,
    people,
    onClose,
    onSaved,
    preview = false,
}: {
    open: boolean;
    projectId: string;
    people: Person[];
    onClose: () => void;
    onSaved: (message: string) => void;
    preview?: boolean;
}) => {
    const router = useRouter();
    const [title, setTitle] = useState("");
    const [date, setDate] = useState(todayIso());
    const [attendees, setAttendees] = useState<Attendee[]>([]);
    const [typed, setTyped] = useState("");
    const [notes, setNotes] = useState("");
    const [file, setFile] = useState<File | null>(null);
    const [actions, setActions] = useState<ActionDraft[]>([]);
    const [decisions, setDecisions] = useState<DecisionDraft[]>([]);
    const [extracted, setExtracted] = useState(false);
    const [unavailable, setUnavailable] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [info, setInfo] = useState<string | null>(null);
    const [pending, start] = useTransition();
    const key = () => `${Date.now()}${Math.random().toString(36).slice(2, 6)}`;

    const extract = () =>
        start(async () => {
            setError(null);
            setUnavailable(null);
            setInfo(null);
            if (!notes.trim() && !file) return setError("Paste the notes or upload a file first.");
            let r: ExtractAnswer;
            if (preview) {
                r = {
                    ok: true,
                    dropped: 0,
                    notesText: notes,
                    decisions: [{ text: "Launch the checkout on 15 January", quote: "We agreed to launch checkout on 15 Jan" }],
                    actions: [
                        {
                            title: "Send revised wireframes",
                            ownerId: people.find((p) => p.name.startsWith("Priya"))?.userId ?? null,
                            ownerName: "Priya",
                            dueDate: "2027-01-08",
                            quote: "Priya to send revised wireframes by Friday",
                        },
                    ],
                };
            } else {
                const form = new FormData();
                form.set("notes", notes);
                form.set("meetingDate", date);
                if (file) form.set("file", file);
                r = await extractNotesAction(projectId, form).catch(() => ({
                    ok: false as const,
                    message: "We couldn't reach Hourswise. Try again.",
                    aiUnavailable: false,
                }));
            }
            if (!r.ok) {
                if (r.notesText && !notes) setNotes(r.notesText);
                return r.aiUnavailable ? setUnavailable(r.message) : setError(r.message);
            }
            if (r.notesText && !notes) setNotes(r.notesText);
            setActions((a) => [
                ...a,
                ...r.actions.map((x) => ({ key: key(), title: x.title, ownerId: x.ownerId, ownerName: x.ownerName, dueDate: x.dueDate, quote: x.quote })),
            ]);
            setDecisions((d) => [...d, ...r.decisions.map((x) => ({ key: key(), text: x.text, quote: x.quote }))]);
            setExtracted(true);
            setInfo(
                `${r.actions.length} action${r.actions.length === 1 ? "" : "s"} and ${r.decisions.length} decision${r.decisions.length === 1 ? "" : "s"} suggested. Check each one before saving.${r.dropped ? ` ${r.dropped} suggestion${r.dropped === 1 ? " wasn't" : "s weren't"} in your notes, so ${r.dropped === 1 ? "it was" : "they were"} left out.` : ""}`,
            );
        });

    const save = () =>
        start(async () => {
            setError(null);
            if (!title.trim()) return setError("Give the meeting a title.");
            if (actions.some((a) => !a.title.trim())) return setError("Give every action a title, or remove it.");
            if (decisions.some((d) => !d.text.trim())) return setError("Write every decision, or remove it.");
            if (preview) return setError("This is a preview. Nothing is saved.");
            const r = await saveMeetingAction(projectId, {
                title,
                occurredOn: date,
                attendees,
                notes: notes.trim() || null,
                clientVisible: false,
                decisions: decisions.map(({ text, quote }) => ({ text, quote })),
                actions: actions.map(({ title, ownerId, ownerName, dueDate, quote }) => ({
                    title,
                    ownerId,
                    ownerName: ownerId ? null : ownerName,
                    dueDate,
                    quote,
                })),
            }).catch(() => ({ ok: false as const, message: "We couldn't save the meeting. Your notes and items are still here. Try again." }));
            if (!r.ok) return setError(r.message);
            onSaved(r.message ?? "Meeting saved.");
            router.refresh();
        });

    const addAttendee = (a: Attendee) =>
        !attendees.some((x) => (a.userId ? x.userId === a.userId : x.name.toLowerCase() === a.name.toLowerCase())) && setAttendees((list) => [...list, a]);

    return (
        <Sheet
            open={open}
            onClose={onClose}
            title="Add meeting notes"
            description="Paste or upload the notes. Hourswise can pull out the actions and decisions for you to check."
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button isDisabled={pending} onClick={save}>
                        Save meeting
                    </Button>
                </>
            }
        >
            {error && <FormAlert>{error}</FormAlert>}
            <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
                <label className="flex flex-col gap-1.5 text-sm">
                    <span className="font-medium text-secondary">Meeting</span>
                    <input
                        className={field}
                        value={title}
                        maxLength={200}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="For example: Weekly sync with Flick"
                    />
                </label>
                <label className="flex flex-col gap-1.5 text-sm">
                    <span className="font-medium text-secondary">Date</span>
                    <input type="date" className={field} value={date} onChange={(e) => setDate(e.target.value)} />
                </label>
            </div>
            <fieldset className="flex flex-col gap-1.5 text-sm">
                <legend className="mb-1.5 font-medium text-secondary">Attendees</legend>
                <div className="flex flex-wrap gap-1.5">
                    {attendees.map((a) => (
                        <button
                            key={a.userId ?? a.name}
                            type="button"
                            onClick={() => setAttendees((l) => l.filter((x) => x !== a))}
                            className="rounded-full bg-brand-primary px-2.5 py-1 text-xs font-semibold text-brand-secondary"
                            aria-label={`Remove ${a.name}`}
                        >
                            {a.name} ×
                        </button>
                    ))}
                </div>
                <div className="flex gap-2">
                    <select
                        className={field}
                        value=""
                        onChange={(e) =>
                            e.target.value && addAttendee({ userId: e.target.value, name: people.find((p) => p.userId === e.target.value)?.name ?? "" })
                        }
                        aria-label="Add a person on the project"
                    >
                        <option value="">Add someone on the project</option>
                        {people.map((p) => (
                            <option key={p.userId} value={p.userId}>
                                {p.name}
                                {p.role === "client" ? " (client)" : ""}
                            </option>
                        ))}
                    </select>
                    <input
                        className={field}
                        value={typed}
                        maxLength={200}
                        onChange={(e) => setTyped(e.target.value)}
                        onKeyDown={(e) =>
                            e.key === "Enter" && typed.trim() && (e.preventDefault(), addAttendee({ userId: null, name: typed.trim() }), setTyped(""))
                        }
                        placeholder="Or type a name and press Enter"
                        aria-label="Type a name"
                    />
                </div>
            </fieldset>
            <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-secondary">Notes</span>
                <textarea
                    className={cx(area, "min-h-40")}
                    maxLength={50000}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Paste the meeting notes here"
                />
            </label>
            <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-secondary ring-1 ring-primary transition hover:bg-primary_hover">
                    <UploadCloud02 className="size-4" /> {file ? file.name : "Upload Word, PDF or text"}
                    <input type="file" accept=".doc,.docx,.pdf,.txt,.md" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                </label>
                <button
                    type="button"
                    onClick={extract}
                    disabled={pending}
                    className="inline-flex items-center gap-1.5 rounded-lg hw-gradient px-3.5 py-2 text-sm font-semibold text-white shadow-xs transition hover:opacity-90 disabled:opacity-60"
                >
                    <Stars02 className="size-4" /> {pending && !extracted ? "Reading the notes" : "Extract actions"}
                </button>
            </div>
            {unavailable && (
                <AIUnavailableNotice message={`${unavailable} Add the actions and decisions by hand below; your notes stay above.`} onRetry={extract} />
            )}
            {info && <FormAlert tone="success">{info}</FormAlert>}

            <section className="flex flex-col gap-2" aria-label="Action items">
                <h3 className="text-sm font-semibold text-primary">Action items</h3>
                {actions.map((a) => (
                    <div key={a.key} className="flex flex-col gap-2 rounded-lg p-3 ring-1 ring-secondary ring-inset">
                        <div className="flex gap-2">
                            <input
                                className={field}
                                aria-label="Action"
                                value={a.title}
                                maxLength={300}
                                onChange={(e) => setActions((l) => l.map((x) => (x.key === a.key ? { ...x, title: e.target.value } : x)))}
                            />
                            <button
                                type="button"
                                aria-label={`Remove ${a.title || "this action"}`}
                                onClick={() => setActions((l) => l.filter((x) => x.key !== a.key))}
                                className="rounded-md p-2 text-quaternary transition hover:bg-primary_hover hover:text-secondary"
                            >
                                <Trash01 className="size-4" />
                            </button>
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                            <select
                                className={field}
                                aria-label={`Owner of ${a.title}`}
                                value={a.ownerId ?? ""}
                                onChange={(e) => setActions((l) => l.map((x) => (x.key === a.key ? { ...x, ownerId: e.target.value || null } : x)))}
                            >
                                <option value="">{a.ownerName && !a.ownerId ? `"${a.ownerName}" isn't on the project. Pick someone` : "No owner yet"}</option>
                                {people.map((p) => (
                                    <option key={p.userId} value={p.userId}>
                                        {p.name}
                                        {p.role === "client" ? " (client)" : ""}
                                    </option>
                                ))}
                            </select>
                            <input
                                type="date"
                                className={field}
                                aria-label={`Due date of ${a.title}`}
                                value={a.dueDate ?? ""}
                                onChange={(e) => setActions((l) => l.map((x) => (x.key === a.key ? { ...x, dueDate: e.target.value || null } : x)))}
                            />
                        </div>
                        {a.quote && <p className="text-xs text-tertiary">From the notes: "{a.quote}"</p>}
                    </div>
                ))}
                <button
                    type="button"
                    onClick={() => setActions((l) => [...l, { key: key(), title: "", ownerId: null, ownerName: null, dueDate: null, quote: "" }])}
                    className="inline-flex w-fit items-center gap-1 text-sm font-semibold text-brand-secondary"
                >
                    <Plus className="size-4" /> Add an action
                </button>
            </section>

            <section className="flex flex-col gap-2" aria-label="Decisions">
                <h3 className="text-sm font-semibold text-primary">Decisions</h3>
                {decisions.map((d) => (
                    <div key={d.key} className="flex flex-col gap-1 rounded-lg p-3 ring-1 ring-secondary ring-inset">
                        <div className="flex gap-2">
                            <input
                                className={field}
                                aria-label="Decision"
                                value={d.text}
                                maxLength={500}
                                onChange={(e) => setDecisions((l) => l.map((x) => (x.key === d.key ? { ...x, text: e.target.value } : x)))}
                            />
                            <button
                                type="button"
                                aria-label={`Remove ${d.text || "this decision"}`}
                                onClick={() => setDecisions((l) => l.filter((x) => x.key !== d.key))}
                                className="rounded-md p-2 text-quaternary transition hover:bg-primary_hover hover:text-secondary"
                            >
                                <Trash01 className="size-4" />
                            </button>
                        </div>
                        {d.quote && <p className="text-xs text-tertiary">From the notes: "{d.quote}"</p>}
                    </div>
                ))}
                <button
                    type="button"
                    onClick={() => setDecisions((l) => [...l, { key: key(), text: "", quote: "" }])}
                    className="inline-flex w-fit items-center gap-1 text-sm font-semibold text-brand-secondary"
                >
                    <Plus className="size-4" /> Add a decision
                </button>
            </section>
            {people.some((p) => p.role === "client") && (
                <p className="text-xs text-quaternary">Actions you give a client person become their client actions once the client portal arrives.</p>
            )}
        </Sheet>
    );
};
