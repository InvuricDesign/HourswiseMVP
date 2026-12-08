"use client";

import { useEffect, useState, useTransition } from "react";
import { Stars02 } from "@untitledui/icons";
import { broadcastChangeAction, broadcastDraftAction, clientSummaryAction, sendChangeAction } from "@/app/(app)/change-actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { Sheet } from "@/components/hourswise/people/people-kit";
import { cx } from "@/utils/cx";

export const field =
    "h-10 w-full rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand disabled:bg-secondary disabled:text-secondary disabled:shadow-none";
export const area =
    "min-h-24 w-full rounded-lg bg-primary px-3 py-2 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand disabled:bg-secondary disabled:text-secondary disabled:shadow-none";
const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again." };
const PREVIEW = "This is a preview. Nothing is saved.";

export const AiButton = ({ onClick, busy, children }: { onClick: () => void; busy: boolean; children: React.ReactNode }) => (
    <button
        type="button"
        onClick={onClick}
        disabled={busy}
        className="inline-flex items-center gap-1.5 rounded-lg hw-gradient px-3 py-1.5 text-sm font-semibold text-white shadow-xs transition hover:opacity-90 disabled:opacity-60"
    >
        <Stars02 className="size-4" /> {children}
    </button>
);

type Person = { userId: string; name: string; role: "pm" | "member" | "client"; approver?: boolean };

/** Send to client (M11.04): Acknowledge or Approve, who answers, by when, whether the cost shows, and the client facing summary. */
export const SendDialog = ({
    open,
    onClose,
    changeId,
    kinds,
    clients,
    canSeeBudget,
    hasCost,
    aiAvailable,
    version,
    preview,
    onDone,
}: {
    open: boolean;
    onClose: () => void;
    changeId: string;
    kinds: ("acknowledge" | "approve")[];
    clients: Person[];
    canSeeBudget: boolean;
    hasCost: boolean;
    aiAvailable: boolean;
    version: number;
    preview: boolean;
    onDone: (message: string) => void;
}) => {
    const [kind, setKind] = useState(kinds[0]);
    const pickable = (k: "acknowledge" | "approve") => clients.filter((c) => k === "acknowledge" || c.approver);
    const [recipients, setRecipients] = useState<string[]>(
        pickable(kinds[0])
            .map((c) => c.userId)
            .slice(0, 1),
    );
    const [due, setDue] = useState("");
    const [showCost, setShowCost] = useState(false);
    const [summary, setSummary] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [aiNote, setAiNote] = useState<string | null>(null);
    const [pending, start] = useTransition();
    const draft = (useAi: boolean, cost = showCost) =>
        start(async () => {
            if (preview)
                return setSummary(
                    "We would like to agree a change to the project: Add payment testing.\n\nWhy: The PCI review needs it.\n\nNew dates:\n- Go live: 25 Jan (was 18 Jan)",
                );
            const r = await clientSummaryAction(changeId, cost, useAi).catch(() => unreachable);
            if (r.ok) {
                setSummary(r.text);
                setAiNote(r.ai ? "Drafted with AI. Check it before sending." : null);
            } else setAiNote(r.message);
        });
    useEffect(() => {
        if (open && !summary) draft(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);
    const send = () =>
        start(async () => {
            if (preview) return setError(PREVIEW);
            const r = await sendChangeAction(changeId, { kind, recipients, dueOn: due || null, showCost, summary }).catch(() => unreachable);
            if (!r.ok) return setError(r.message);
            onDone(r.message ?? "Sent.");
        });
    return (
        <Sheet
            open={open}
            onClose={onClose}
            title="Send to the client"
            description={`They see only this summary, never the internal impact notes. This is version ${version}.`}
            width="max-w-xl"
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button isLoading={pending} onClick={send} isDisabled={!clients.length}>
                        Send
                    </Button>
                </>
            }
        >
            {error && <FormAlert tone="error">{error}</FormAlert>}
            {!clients.length && (
                <FormAlert tone="info">
                    No client users are on this project yet. Invite one from the project's Team, or record their agreement with Apply now.
                </FormAlert>
            )}
            <fieldset className="flex flex-col gap-2">
                <legend className="mb-1.5 text-sm font-medium text-secondary">What they do</legend>
                {kinds.map((k) => (
                    <label key={k} className="flex items-start gap-2 text-sm">
                        <input
                            type="radio"
                            name="send-kind"
                            checked={kind === k}
                            onChange={() => {
                                setKind(k);
                                setRecipients((r) => r.filter((id) => pickable(k).some((c) => c.userId === id)));
                            }}
                            className="mt-1"
                        />
                        <span>
                            <span className="font-semibold text-primary">{k === "approve" ? "Approve" : "Acknowledge"}</span>
                            <span className="block text-tertiary">
                                {k === "approve" ? "They approve or decline it. Nothing is applied until they approve." : "They confirm they have seen it."}
                            </span>
                        </span>
                    </label>
                ))}
            </fieldset>
            <fieldset className="flex flex-col gap-1.5">
                <legend className="mb-1.5 text-sm font-medium text-secondary">Who answers</legend>
                {clients.map((c) => (
                    <label
                        key={c.userId}
                        className={cx("flex items-center gap-2 text-sm", kind === "approve" && !c.approver ? "text-quaternary" : "text-primary")}
                    >
                        <input
                            type="checkbox"
                            disabled={kind === "approve" && !c.approver}
                            checked={recipients.includes(c.userId)}
                            onChange={(e) => setRecipients((r) => (e.target.checked ? [...r, c.userId] : r.filter((x) => x !== c.userId)))}
                        />
                        {c.name}
                        {kind === "approve" && !c.approver && <span className="text-xs">Not an approver</span>}
                    </label>
                ))}
            </fieldset>
            <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-secondary">Answer by (optional)</span>
                <input type="date" className={field} value={due} onChange={(e) => setDue(e.target.value)} />
            </label>
            {canSeeBudget && hasCost && (
                <label className="flex items-center gap-2 text-sm text-primary">
                    <input
                        type="checkbox"
                        checked={showCost}
                        onChange={(e) => {
                            setShowCost(e.target.checked);
                            draft(false, e.target.checked);
                        }}
                    />
                    Show the cost change to the client
                </label>
            )}
            <div className="flex flex-col gap-1.5 text-sm">
                <span className="flex items-center justify-between gap-2">
                    <label htmlFor="client-summary" className="font-medium text-secondary">
                        What the client sees
                    </label>
                    {aiAvailable && (
                        <AiButton busy={pending} onClick={() => draft(true)}>
                            Draft with AI
                        </AiButton>
                    )}
                </span>
                <textarea id="client-summary" className={cx(area, "min-h-48")} value={summary} maxLength={5000} onChange={(e) => setSummary(e.target.value)} />
                {aiNote && <span className="text-xs text-tertiary">{aiNote}</span>}
                <span className="text-xs text-tertiary">
                    They get it in their client portal and by email, and answer there. If they agree by email or on a call instead, record it with Apply now.
                </span>
            </div>
        </Sheet>
    );
};

/** Apply now (M11.05): agreed outside Hourswise. Who, how, when, and an optional attachment such as the email as a PDF. */
export const ApplyNowDialog = ({
    open,
    onClose,
    people,
    today,
    busy,
    error,
    onSubmit,
}: {
    open: boolean;
    onClose: () => void;
    people: Person[];
    today: string;
    busy: boolean;
    error: string | null;
    onSubmit: (form: FormData) => void;
}) => {
    const [who, setWho] = useState(people.find((p) => p.role === "client")?.userId ?? "");
    return (
        <Sheet
            open={open}
            onClose={onClose}
            title="Apply now"
            description="Agreed outside Hourswise, by email, a call or in a meeting. The plan changes, a new baseline is saved, and how it was agreed is recorded."
            width="max-w-xl"
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button isLoading={busy} type="submit" form="apply-now-form">
                        Apply now
                    </Button>
                </>
            }
        >
            <form
                id="apply-now-form"
                className="flex flex-col gap-4"
                onSubmit={(e) => {
                    e.preventDefault();
                    onSubmit(new FormData(e.currentTarget));
                }}
            >
                {error && <FormAlert tone="error">{error}</FormAlert>}
                <label className="flex flex-col gap-1.5 text-sm">
                    <span className="font-medium text-secondary">Who agreed</span>
                    <select name="agreedByUser" className={field} value={who} onChange={(e) => setWho(e.target.value)}>
                        <option value="">Someone else (type below)</option>
                        {people.map((p) => (
                            <option key={p.userId} value={p.userId}>
                                {p.name}
                                {p.role === "client" ? " (client)" : ""}
                            </option>
                        ))}
                    </select>
                    {!who && <input name="agreedByName" className={field} placeholder="Name" aria-label="Name of who agreed" maxLength={160} />}
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                    <label className="flex flex-col gap-1.5 text-sm">
                        <span className="font-medium text-secondary">How</span>
                        <select name="agreedHow" className={field} defaultValue="">
                            <option value="" disabled>
                                Pick one
                            </option>
                            <option value="email">Email</option>
                            <option value="call">Call</option>
                            <option value="meeting">Meeting</option>
                            <option value="other">Other</option>
                        </select>
                    </label>
                    <label className="flex flex-col gap-1.5 text-sm">
                        <span className="font-medium text-secondary">When</span>
                        <input type="date" name="agreedOn" className={field} defaultValue={today} />
                    </label>
                </div>
                <label className="flex flex-col gap-1.5 text-sm">
                    <span className="font-medium text-secondary">Attachment (optional)</span>
                    <input type="file" name="attachment" className="text-sm text-secondary" />
                    <span className="text-xs text-tertiary">Such as the email saved as a PDF.</span>
                </label>
            </form>
        </Sheet>
    );
};

type DraftRecipient = { userId: string; name: string; role: "pm" | "member" | "client"; selected: boolean; own: string[] };

/** Change Broadcast (M11.06): a drafted message; each internal person's copy lists their own work with old and new dates. */
export const BroadcastDialog = ({
    open,
    onClose,
    changeId,
    aiAvailable,
    preview,
    sample,
    onDone,
}: {
    open: boolean;
    onClose: () => void;
    changeId: string;
    aiAvailable: boolean;
    preview: boolean;
    sample?: { message: string; recipients: DraftRecipient[] };
    onDone: (message: string) => void;
}) => {
    const [message, setMessage] = useState(sample?.message ?? "");
    const [recipients, setRecipients] = useState<DraftRecipient[]>(sample?.recipients ?? []);
    const [chosen, setChosen] = useState<string[]>(sample ? sample.recipients.filter((r) => r.selected).map((r) => r.userId) : []);
    const [note, setNote] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [pending, start] = useTransition();
    const load = (useAi: boolean) =>
        start(async () => {
            if (preview) return;
            const r = await broadcastDraftAction(changeId, useAi).catch(() => unreachable);
            if (!r.ok) return setError(r.message);
            setMessage(r.message);
            setNote(r.aiNote ?? (useAi ? "Drafted with AI. Check it before sending." : null));
            setRecipients(r.recipients);
            if (!useAi) setChosen(r.recipients.filter((p) => p.selected).map((p) => p.userId));
        });
    useEffect(() => {
        if (open && !preview && !recipients.length) load(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);
    const send = () =>
        start(async () => {
            if (preview) return setError(PREVIEW);
            const r = await broadcastChangeAction(changeId, { recipients: chosen, message }).catch(() => unreachable);
            if (!r.ok) return setError(r.message);
            onDone(r.message ?? "Sent.");
        });
    return (
        <Sheet
            open={open}
            onClose={onClose}
            title="Tell everyone affected"
            description="Sent in Hourswise and by email. Each person on the team also sees their own changed work."
            width="max-w-2xl"
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        Skip
                    </Button>
                    <Button isLoading={pending} onClick={send} isDisabled={!chosen.length}>
                        Send to {chosen.length} {chosen.length === 1 ? "person" : "people"}
                    </Button>
                </>
            }
        >
            {error && <FormAlert tone="error">{error}</FormAlert>}
            <div className="flex flex-col gap-1.5 text-sm">
                <span className="flex items-center justify-between gap-2">
                    <label htmlFor="broadcast-message" className="font-medium text-secondary">
                        Message
                    </label>
                    {aiAvailable && (
                        <AiButton busy={pending} onClick={() => load(true)}>
                            Draft with AI
                        </AiButton>
                    )}
                </span>
                <textarea
                    id="broadcast-message"
                    className={cx(area, "min-h-40")}
                    value={message}
                    maxLength={5000}
                    onChange={(e) => setMessage(e.target.value)}
                />
                {note && <span className="text-xs text-tertiary">{note}</span>}
            </div>
            <fieldset className="flex flex-col gap-2">
                <legend className="mb-1.5 text-sm font-medium text-secondary">Who gets it</legend>
                {recipients.map((p) => (
                    <label key={p.userId} className="flex items-start gap-2 rounded-lg p-2 text-sm ring-1 ring-secondary ring-inset" data-recipient={p.name}>
                        <input
                            type="checkbox"
                            className="mt-1"
                            checked={chosen.includes(p.userId)}
                            onChange={(e) => setChosen((c) => (e.target.checked ? [...c, p.userId] : c.filter((x) => x !== p.userId)))}
                        />
                        <span className="min-w-0">
                            <span className="font-semibold text-primary">
                                {p.name}
                                {p.role === "client" ? " (client)" : ""}
                            </span>
                            {p.own.length > 0 && (
                                <ul className="mt-1 flex flex-col gap-0.5 text-tertiary">
                                    {p.own.map((l) => (
                                        <li key={l}>{l}</li>
                                    ))}
                                </ul>
                            )}
                        </span>
                    </label>
                ))}
                {!recipients.length && !pending && <p className="text-sm text-tertiary">No one else is on the project yet.</p>}
            </fieldset>
        </Sheet>
    );
};
