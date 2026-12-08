"use client";

import { useState, useTransition } from "react";
import { Calendar, Copy01, Edit05, Mail01, Plus, Stars02 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { draftMessageAction, meetingSlotsAction, sendInviteAction, sendMessageAction } from "@/app/(app)/governance-actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { Sheet } from "@/components/hourswise/people/people-kit";
import { GhostTable, PreviewEmptyState } from "@/components/hourswise/previews";
import type { MessageRecipient, ProjectMessage } from "@/server/ports";
import { PURPOSES, PURPOSE_LABELS, type StakeholdersView } from "@/server/services/governance-service";
import { cx } from "@/utils/cx";

const field = "h-10 w-full rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
const area = "w-full rounded-lg bg-primary px-3 py-2 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again." };
const DELIVERY: Record<ProjectMessage["delivery"], string> = {
    sent: "Sent from Hourswise",
    logged: "Recorded (email in test mode)",
    partly_failed: "Some emails failed",
    failed: "Not sent",
    recorded: "Sent elsewhere, logged",
};
const fmt = (iso: string) =>
    new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

type Person = { key: string; userId: string | null; stakeholderId: string | null; name: string; email: string | null; client: boolean };
type Purpose = (typeof PURPOSES)[number];

/**
 * Communication, Messages tab (M13.05, M13.06): the project's communication log, New message (with an optional AI
 * draft the PM edits), logging a message sent elsewhere, and Schedule a meeting.
 */
export const MessagesTab = ({
    projectId,
    messages,
    people,
    canManage,
    aiAvailable,
    viewerZone,
    preview = false,
}: {
    projectId: string;
    messages: ProjectMessage[];
    people: StakeholdersView;
    canManage: boolean;
    aiAvailable: boolean;
    viewerZone: string | null;
    preview?: boolean;
}) => {
    const [mode, setMode] = useState<null | "email" | "outside" | "meeting">(null);
    const [open, setOpen] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const everyone: Person[] = [
        ...people.people.map((p) => ({
            key: `u:${p.userId}`,
            userId: p.userId,
            stakeholderId: null,
            name: p.name,
            email: p.email,
            client: p.side === "client",
        })),
        ...people.contacts.map((c) => ({ key: `s:${c.id}`, userId: null, stakeholderId: c.id, name: c.name, email: c.email, client: true })),
    ];
    const shown = messages.find((m) => m.id === open) ?? null;

    return (
        <div className="flex flex-col gap-5">
            {notice && <FormAlert tone="success">{notice}</FormAlert>}
            {canManage && (
                <div className="flex hw-rise flex-wrap gap-2">
                    <Button size="sm" iconLeading={Plus} onClick={() => setMode("email")}>
                        New message
                    </Button>
                    <Button size="sm" color="secondary" iconLeading={Edit05} onClick={() => setMode("outside")}>
                        Log a message sent elsewhere
                    </Button>
                    <Button size="sm" color="secondary" iconLeading={Calendar} onClick={() => setMode("meeting")}>
                        Schedule a meeting
                    </Button>
                </div>
            )}
            {messages.length === 0 ? (
                <PreviewEmptyState
                    icon={Mail01}
                    title="No messages yet"
                    description="Status updates, requests and meeting invites sent from Hourswise, and ones you log from elsewhere, are kept here."
                    actions={canManage ? <Button onClick={() => setMode("email")}>New message</Button> : undefined}
                    preview={<GhostTable rows={4} />}
                />
            ) : (
                <ul className="flex hw-rise flex-col divide-y divide-secondary rounded-xl border border-secondary">
                    {messages.map((m) => (
                        <li key={m.id}>
                            <button
                                type="button"
                                onClick={() => setOpen(m.id)}
                                className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left transition hover:bg-primary_hover"
                                data-message
                            >
                                {m.kind === "meeting_invite" ? (
                                    <Calendar className="size-5 text-fg-quaternary" />
                                ) : (
                                    <Mail01 className="size-5 text-fg-quaternary" />
                                )}
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-medium text-primary">{m.subject}</span>
                                    <span className="block truncate text-xs text-tertiary">
                                        {m.kind === "meeting_invite" ? "Meeting invite" : PURPOSE_LABELS[m.purpose as Purpose]}, to{" "}
                                        {m.recipients.map((r) => r.name).join(", ") || "no one named"}
                                    </span>
                                </span>
                                <span
                                    className={cx(
                                        "shrink-0 text-xs",
                                        m.delivery === "failed" || m.delivery === "partly_failed" ? "text-error-primary" : "text-tertiary",
                                    )}
                                >
                                    {DELIVERY[m.delivery]}, {fmt(m.occurredOn)}
                                    {m.aiDrafted ? ", AI draft" : ""}
                                </span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}

            <Sheet
                open={!!shown}
                onClose={() => setOpen(null)}
                title={shown?.subject ?? ""}
                description={shown ? `${DELIVERY[shown.delivery]}, ${fmt(shown.occurredOn)}` : undefined}
                width="max-w-xl"
            >
                {shown && (
                    <>
                        <p className="text-sm text-tertiary">
                            To: {shown.recipients.map((r) => `${r.name}${r.delivered === false ? " (not delivered)" : ""}`).join(", ") || "no one named"}
                        </p>
                        <p className="text-sm whitespace-pre-wrap text-secondary">{shown.body}</p>
                    </>
                )}
            </Sheet>

            {mode === "email" && (
                <ComposeSheet
                    projectId={projectId}
                    everyone={everyone}
                    aiAvailable={aiAvailable}
                    preview={preview}
                    onClose={() => setMode(null)}
                    onDone={(t) => (setMode(null), setNotice(t))}
                />
            )}
            {mode === "outside" && (
                <LogSheet
                    projectId={projectId}
                    everyone={everyone}
                    preview={preview}
                    onClose={() => setMode(null)}
                    onDone={(t) => (setMode(null), setNotice(t))}
                />
            )}
            {mode === "meeting" && (
                <MeetingSheet
                    projectId={projectId}
                    everyone={everyone}
                    viewerZone={viewerZone}
                    preview={preview}
                    onClose={() => setMode(null)}
                    onDone={(t) => (setMode(null), setNotice(t))}
                />
            )}
        </div>
    );
};

const PeoplePicker = ({ everyone, picked, set, needEmail }: { everyone: Person[]; picked: Set<string>; set: (s: Set<string>) => void; needEmail: boolean }) => (
    <fieldset className="flex flex-col gap-1.5 text-sm">
        <legend className="mb-1 font-medium text-secondary">To</legend>
        <div className="flex max-h-40 flex-col gap-1.5 overflow-y-auto rounded-lg bg-secondary p-3">
            {everyone.map((p) => (
                <label key={p.key} className={cx("flex items-center gap-2", needEmail && !p.email ? "text-quaternary" : "text-primary")}>
                    <input
                        type="checkbox"
                        disabled={needEmail && !p.email}
                        checked={picked.has(p.key)}
                        onChange={(e) => {
                            const n = new Set(picked);
                            if (e.target.checked) n.add(p.key);
                            else n.delete(p.key);
                            set(n);
                        }}
                    />
                    {p.name}
                    <span className="text-xs text-tertiary">
                        {p.client ? "client side" : "team"}
                        {needEmail && !p.email ? ", no email" : ""}
                    </span>
                </label>
            ))}
        </div>
    </fieldset>
);

const toRecipients = (everyone: Person[], picked: Set<string>): MessageRecipient[] =>
    everyone.filter((p) => picked.has(p.key)).map((p) => ({ userId: p.userId, stakeholderId: p.stakeholderId, name: p.name, email: p.email }));

/** New message (M13.05): draft from project data, by rules or with AI, edit, then send by email or copy. */
const ComposeSheet = ({
    projectId,
    everyone,
    aiAvailable,
    preview,
    onClose,
    onDone,
}: {
    projectId: string;
    everyone: Person[];
    aiAvailable: boolean;
    preview: boolean;
    onClose: () => void;
    onDone: (t: string) => void;
}) => {
    const router = useRouter();
    const [picked, setPicked] = useState<Set<string>>(new Set());
    const [purpose, setPurpose] = useState<Purpose>("status_update");
    const [tone, setTone] = useState<"formal" | "friendly">("friendly");
    const [subject, setSubject] = useState("");
    const [body, setBody] = useState("");
    const [ai, setAi] = useState(false);
    const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const [pending, start] = useTransition();
    const toClient = everyone.some((p) => picked.has(p.key) && p.client);
    const draft = (useAi: boolean) =>
        start(async () => {
            setMsg(null);
            if (preview) {
                setSubject("Flick Connect: status update");
                setBody("Hi all,\n\nFlick Connect is on track.\nComing up: Designs signed off on 19 December.\n\nThanks,\nAsha");
                return;
            }
            const r = await draftMessageAction(projectId, { purpose, tone, toClient, useAi }).catch(() => unreachable);
            if (!r.ok) return setMsg({ tone: "error", text: r.message });
            setSubject(r.subject);
            setBody(r.body);
            setAi(r.ai);
            if (r.note) setMsg({ tone: "error", text: r.note });
        });
    const send = () =>
        start(async () => {
            if (preview) return setMsg({ tone: "error", text: "This is a preview. Nothing is sent." });
            const r = await sendMessageAction(projectId, {
                purpose,
                subject,
                body,
                recipients: toRecipients(everyone, picked),
                channel: "email",
                aiDrafted: ai,
            }).catch(() => unreachable);
            if (!r.ok) return setMsg({ tone: "error", text: r.message });
            onDone(r.message ?? "Sent.");
            router.refresh();
        });
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(`${subject}\n\n${body}`);
            setMsg({ tone: "success", text: "Copied. Use Log a message sent elsewhere once you've sent it." });
        } catch {
            setMsg({ tone: "error", text: "Couldn't copy. Select the text and copy it by hand." });
        }
    };
    return (
        <Sheet
            open
            onClose={onClose}
            width="max-w-2xl"
            title="New message"
            description="Sent from Hourswise in your name; replies go to your inbox. It is kept in this project's log."
            actions={
                <>
                    <Button color="secondary" iconLeading={Copy01} isDisabled={!body.trim()} onClick={copy}>
                        Copy
                    </Button>
                    <Button iconLeading={Mail01} isLoading={pending} isDisabled={!picked.size || !subject.trim() || !body.trim()} onClick={send}>
                        Send email
                    </Button>
                </>
            }
        >
            {msg && <FormAlert tone={msg.tone}>{msg.text}</FormAlert>}
            <PeoplePicker everyone={everyone} picked={picked} set={setPicked} needEmail />
            <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1.5 text-sm">
                    <span className="font-medium text-secondary">Purpose</span>
                    <select className={field} value={purpose} onChange={(e) => setPurpose(e.target.value as Purpose)}>
                        {PURPOSES.map((p) => (
                            <option key={p} value={p}>
                                {PURPOSE_LABELS[p]}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="flex flex-col gap-1.5 text-sm">
                    <span className="font-medium text-secondary">Tone</span>
                    <select className={field} value={tone} onChange={(e) => setTone(e.target.value as "formal" | "friendly")}>
                        <option value="friendly">Friendly</option>
                        <option value="formal">Formal</option>
                    </select>
                </label>
                <Button color="secondary" isDisabled={pending} onClick={() => draft(false)}>
                    Draft from project data
                </Button>
                {aiAvailable && (
                    <Button color="secondary" iconLeading={Stars02} isDisabled={pending} onClick={() => draft(true)} className="hw-gradient-text">
                        Draft with AI
                    </Button>
                )}
            </div>
            {toClient && <p className="text-xs text-tertiary">Going to the client: the draft uses only what clients can see. Read it before you send.</p>}
            <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-secondary">Subject</span>
                <input className={field} value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-secondary">Message{ai ? " (AI draft, check it)" : ""}</span>
                <textarea aria-label="Message" className={area} rows={10} maxLength={20000} value={body} onChange={(e) => setBody(e.target.value)} />
            </label>
        </Sheet>
    );
};

/** Log a message sent outside Hourswise (M13.05): a summary and a date. */
const LogSheet = ({
    projectId,
    everyone,
    preview,
    onClose,
    onDone,
}: {
    projectId: string;
    everyone: Person[];
    preview: boolean;
    onClose: () => void;
    onDone: (t: string) => void;
}) => {
    const router = useRouter();
    const [picked, setPicked] = useState<Set<string>>(new Set());
    const [purpose, setPurpose] = useState<Purpose>("status_update");
    const [subject, setSubject] = useState("");
    const [body, setBody] = useState("");
    const [day, setDay] = useState(new Date().toISOString().slice(0, 10));
    const [error, setError] = useState<string | null>(null);
    const [pending, start] = useTransition();
    const save = () =>
        start(async () => {
            if (preview) return setError("This is a preview. Nothing is saved.");
            const r = await sendMessageAction(projectId, {
                purpose,
                subject,
                body,
                recipients: toRecipients(everyone, picked),
                channel: "outside",
                occurredOn: day,
            }).catch(() => unreachable);
            if (!r.ok) return setError(r.message);
            onDone(r.message ?? "Logged.");
            router.refresh();
        });
    return (
        <Sheet
            open
            onClose={onClose}
            title="Log a message sent elsewhere"
            description="Keep a record of an email, chat or call that happened outside Hourswise."
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button isLoading={pending} isDisabled={!subject.trim() || !body.trim()} onClick={save}>
                        Save to log
                    </Button>
                </>
            }
        >
            {error && <FormAlert>{error}</FormAlert>}
            <PeoplePicker everyone={everyone} picked={picked} set={setPicked} needEmail={false} />
            <div className="flex flex-wrap gap-3">
                <label className="flex flex-col gap-1.5 text-sm">
                    <span className="font-medium text-secondary">Purpose</span>
                    <select className={field} value={purpose} onChange={(e) => setPurpose(e.target.value as Purpose)}>
                        {PURPOSES.map((p) => (
                            <option key={p} value={p}>
                                {PURPOSE_LABELS[p]}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="flex flex-col gap-1.5 text-sm">
                    <span className="font-medium text-secondary">Date</span>
                    <input type="date" className={field} value={day} onChange={(e) => setDay(e.target.value)} />
                </label>
            </div>
            <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-secondary">Subject</span>
                <input className={field} value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-secondary">Summary</span>
                <textarea aria-label="Summary" className={area} rows={4} maxLength={20000} value={body} onChange={(e) => setBody(e.target.value)} />
            </label>
        </Sheet>
    );
};

/** Schedule a meeting (M13.06): up to 5 times that fit everyone's working hours, leave and holidays; send the invite. */
const MeetingSheet = ({
    projectId,
    everyone,
    viewerZone,
    preview,
    onClose,
    onDone,
}: {
    projectId: string;
    everyone: Person[];
    viewerZone: string | null;
    preview: boolean;
    onClose: () => void;
    onDone: (t: string) => void;
}) => {
    const router = useRouter();
    const today = new Date().toISOString().slice(0, 10);
    const inTwoWeeks = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
    const [picked, setPicked] = useState<Set<string>>(new Set());
    const [minutes, setMinutes] = useState(30);
    const [from, setFrom] = useState(today);
    const [to, setTo] = useState(inTwoWeeks);
    const [slots, setSlots] = useState<{ start: number; end: number }[] | null>(null);
    const [chosen, setChosen] = useState<number | null>(null);
    const [title, setTitle] = useState("");
    const [agenda, setAgenda] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [pending, start] = useTransition();
    const ids = () => ({
        userIds: everyone.filter((p) => picked.has(p.key) && p.userId).map((p) => p.userId!),
        stakeholderIds: everyone.filter((p) => picked.has(p.key) && p.stakeholderId).map((p) => p.stakeholderId!),
    });
    const show = (t: number) =>
        new Date(t).toLocaleString(undefined, {
            weekday: "short",
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
            timeZone: viewerZone ?? undefined,
        });
    const find = () =>
        start(async () => {
            setError(null);
            setChosen(null);
            if (preview) {
                const base = Date.UTC(2026, 11, 10, 9, 30);
                return setSlots([0, 1, 2].map((i) => ({ start: base + i * 86_400_000, end: base + i * 86_400_000 + minutes * 60_000 })));
            }
            const r = await meetingSlotsAction(projectId, { ...ids(), minutes, from, to }).catch(() => unreachable);
            if (!r.ok) return setError(r.message);
            setSlots(r.slots);
        });
    const send = () =>
        start(async () => {
            if (preview) return setError("This is a preview. Nothing is sent.");
            if (chosen === null) return;
            const r = await sendInviteAction(projectId, { ...ids(), minutes, start: chosen, title, agenda }).catch(() => unreachable);
            if (!r.ok) return setError(r.message);
            onDone(r.message ?? "Invite sent.");
            router.refresh();
        });
    return (
        <Sheet
            open
            onClose={onClose}
            width="max-w-xl"
            title="Schedule a meeting"
            description="Times inside everyone's working hours, avoiding leave and holidays. Calendars aren't checked yet."
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button isLoading={pending && chosen !== null} isDisabled={chosen === null || !title.trim()} onClick={send}>
                        Send invite
                    </Button>
                </>
            }
        >
            {error && <FormAlert>{error}</FormAlert>}
            <PeoplePicker everyone={everyone} picked={picked} set={(s) => (setPicked(s), setSlots(null))} needEmail={false} />
            <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1.5 text-sm">
                    <span className="font-medium text-secondary">Length</span>
                    <select className={field} value={minutes} onChange={(e) => (setMinutes(Number(e.target.value)), setSlots(null))}>
                        {[15, 30, 45, 60, 90].map((m) => (
                            <option key={m} value={m}>
                                {m} minutes
                            </option>
                        ))}
                    </select>
                </label>
                <label className="flex flex-col gap-1.5 text-sm">
                    <span className="font-medium text-secondary">From</span>
                    <input type="date" className={field} value={from} onChange={(e) => setFrom(e.target.value)} />
                </label>
                <label className="flex flex-col gap-1.5 text-sm">
                    <span className="font-medium text-secondary">To</span>
                    <input type="date" className={field} value={to} onChange={(e) => setTo(e.target.value)} />
                </label>
                <Button color="secondary" isLoading={pending && chosen === null} isDisabled={!picked.size} onClick={find}>
                    Find times
                </Button>
            </div>
            {slots && slots.length === 0 && (
                <p className="text-sm text-warning-primary">No time fits everyone's working hours in that range. Try a wider range or fewer people.</p>
            )}
            {slots && slots.length > 0 && (
                <fieldset className="flex flex-col gap-1.5 text-sm">
                    <legend className="mb-1 font-medium text-secondary">Suggested times, best fit first (your time)</legend>
                    {slots.map((s) => (
                        <label key={s.start} className="flex items-center gap-2 text-primary" data-slot>
                            <input type="radio" name="slot" checked={chosen === s.start} onChange={() => setChosen(s.start)} />
                            {show(s.start)}
                        </label>
                    ))}
                </fieldset>
            )}
            {chosen !== null && (
                <>
                    <label className="flex flex-col gap-1.5 text-sm">
                        <span className="font-medium text-secondary">Title</span>
                        <input className={field} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
                    </label>
                    <label className="flex flex-col gap-1.5 text-sm">
                        <span className="font-medium text-secondary">Agenda (optional)</span>
                        <textarea aria-label="Agenda" className={area} rows={3} maxLength={4000} value={agenda} onChange={(e) => setAgenda(e.target.value)} />
                    </label>
                    <p className="text-xs text-tertiary">
                        Everyone gets a calendar invite by email; the meeting is added to the log so you can add notes after it.
                    </p>
                </>
            )}
        </Sheet>
    );
};
