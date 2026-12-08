"use client";

import { useState, useTransition } from "react";
import { Plus, Trash01, Users01 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { removeStakeholderAction, saveStakeholderAction, setStakeholderNoteAction } from "@/app/(app)/governance-actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { TimeZonesPanel, type WindowView } from "@/components/hourswise/governance/time-zones";
import { Sheet } from "@/components/hourswise/people/people-kit";
import { timeZoneList } from "@/lib/time-zones";
import type { Stakeholder } from "@/server/ports";
import type { StakeholdersView } from "@/server/services/governance-service";

const field = "h-10 w-full rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again." };
type Draft = { id: string | null; name: string; email: string; organisation: string; role: string; note: string; timezone: string };
const blank: Draft = { id: null, name: "", email: "", organisation: "", role: "", note: "", timezone: "" };

/**
 * Communication, Stakeholders tab (M13.04): everyone involved, with and without a login, and a note on each person's
 * part in decisions. External contacts can get shared reports and meeting invites, and be invited as client users later.
 */
export const StakeholdersTab = ({
    projectId,
    view,
    window = null,
    preview = false,
}: {
    projectId: string;
    view: StakeholdersView;
    window?: WindowView | null;
    preview?: boolean;
}) => {
    const router = useRouter();
    const [draft, setDraft] = useState<Draft | null>(null);
    const [noteFor, setNoteFor] = useState<{ userId: string; name: string; note: string } | null>(null);
    const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const [pending, start] = useTransition();
    const run = (fn: () => Promise<{ ok: boolean; message?: string }>, after?: () => void) =>
        start(async () => {
            if (preview) return setMsg({ tone: "error", text: "This is a preview. Nothing is saved." });
            const r = await fn().catch(() => unreachable);
            setMsg({ tone: r.ok ? "success" : "error", text: r.message ?? "Saved." });
            if (r.ok) {
                after?.();
                router.refresh();
            }
        });
    const edit = (c: Stakeholder) =>
        setDraft({
            id: c.id,
            name: c.name,
            email: c.email ?? "",
            organisation: c.organisation ?? "",
            role: c.role ?? "",
            note: c.note ?? "",
            timezone: c.timezone ?? "",
        });
    const team = view.people.filter((p) => p.side === "team");
    const clients = view.people.filter((p) => p.side === "client");

    const Group = ({ title, rows }: { title: string; rows: StakeholdersView["people"] }) =>
        rows.length ? (
            <section className="flex hw-rise flex-col gap-2" aria-label={title}>
                <h2 className="font-display text-md font-semibold text-primary">{title}</h2>
                <ul className="divide-y divide-secondary rounded-xl border border-secondary">
                    {rows.map((p) => (
                        <li key={p.userId} className="flex flex-wrap items-center gap-3 px-4 py-3" data-stakeholder>
                            <span className="min-w-0 flex-1">
                                <span className="block text-sm font-medium text-primary">{p.name}</span>
                                <span className="block text-xs text-tertiary">
                                    {p.role}
                                    {p.approver ? ", Approver" : ""}
                                    {p.email ? `, ${p.email}` : ""}
                                </span>
                                {p.note && <span className="mt-0.5 block text-sm text-secondary">{p.note}</span>}
                            </span>
                            {view.canManage && (
                                <button
                                    type="button"
                                    className="text-sm font-semibold text-tertiary hover:text-secondary"
                                    onClick={() => setNoteFor({ userId: p.userId, name: p.name, note: p.note ?? "" })}
                                >
                                    {p.note ? "Edit note" : "Add note"}
                                </button>
                            )}
                        </li>
                    ))}
                </ul>
            </section>
        ) : null;

    return (
        <div className="flex flex-col gap-6">
            {msg && <FormAlert tone={msg.tone}>{msg.text}</FormAlert>}
            {window && <TimeZonesPanel view={window} />}
            <Group title="Team" rows={team} />
            <Group title="Client users" rows={clients} />
            <section className="flex hw-rise flex-col gap-2" aria-labelledby="contacts">
                <div className="flex flex-wrap items-center gap-3">
                    <h2 id="contacts" className="flex-1 font-display text-md font-semibold text-primary">
                        Contacts without a login
                    </h2>
                    {view.canManage && (
                        <Button size="sm" color="secondary" iconLeading={Plus} onClick={() => setDraft({ ...blank })}>
                            Add contact
                        </Button>
                    )}
                </div>
                {view.contacts.length === 0 ? (
                    <div className="flex items-start gap-3 rounded-xl border border-dashed border-secondary p-5">
                        <Users01 className="mt-0.5 size-5 text-fg-quaternary" />
                        <p className="text-sm text-tertiary">
                            People who should hear about the project but don't use Hourswise, like a sponsor or a finance contact. They can get reports and
                            meeting invites by email.
                        </p>
                    </div>
                ) : (
                    <ul className="divide-y divide-secondary rounded-xl border border-secondary">
                        {view.contacts.map((c) => (
                            <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3" data-contact>
                                <span className="min-w-0 flex-1">
                                    <span className="block text-sm font-medium text-primary">{c.name}</span>
                                    <span className="block text-xs text-tertiary">
                                        {[c.role, c.organisation, c.email, c.timezone].filter(Boolean).join(", ") || "No details yet"}
                                    </span>
                                    {c.note && <span className="mt-0.5 block text-sm text-secondary">{c.note}</span>}
                                </span>
                                {view.canManage && (
                                    <>
                                        <button type="button" className="text-sm font-semibold text-tertiary hover:text-secondary" onClick={() => edit(c)}>
                                            Edit
                                        </button>
                                        <button
                                            type="button"
                                            aria-label={`Remove ${c.name}`}
                                            className="text-quaternary hover:text-secondary"
                                            onClick={() => run(() => removeStakeholderAction(c.id))}
                                        >
                                            <Trash01 className="size-4" />
                                        </button>
                                    </>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
                {view.canManage && view.contacts.some((c) => c.email) && (
                    <p className="text-xs text-quaternary">To give a contact a login, invite them as a client user from the project's Team page.</p>
                )}
            </section>

            <Sheet
                open={!!draft}
                onClose={() => setDraft(null)}
                title={draft?.id ? "Edit contact" : "Add contact"}
                description="Someone involved who doesn't log in to Hourswise."
                actions={
                    <>
                        <Button color="secondary" onClick={() => setDraft(null)}>
                            Cancel
                        </Button>
                        <Button
                            isLoading={pending}
                            isDisabled={!draft?.name.trim()}
                            onClick={() =>
                                draft &&
                                run(
                                    () =>
                                        saveStakeholderAction(
                                            projectId,
                                            {
                                                name: draft.name,
                                                email: draft.email.trim() || null,
                                                organisation: draft.organisation.trim() || null,
                                                role: draft.role.trim() || null,
                                                note: draft.note.trim() || null,
                                                timezone: draft.timezone || null,
                                            },
                                            draft.id,
                                        ),
                                    () => setDraft(null),
                                )
                            }
                        >
                            Save
                        </Button>
                    </>
                }
            >
                {draft && (
                    <>
                        {(
                            [
                                ["name", "Name"],
                                ["email", "Email"],
                                ["organisation", "Organisation"],
                                ["role", "Role"],
                            ] as const
                        ).map(([k, label]) => (
                            <label key={k} className="flex flex-col gap-1.5 text-sm">
                                <span className="font-medium text-secondary">{label}</span>
                                <input
                                    className={field}
                                    value={draft[k]}
                                    maxLength={k === "email" ? 254 : 160}
                                    onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
                                />
                            </label>
                        ))}
                        <label className="flex flex-col gap-1.5 text-sm">
                            <span className="font-medium text-secondary">Time zone</span>
                            <select className={field} value={draft.timezone} onChange={(e) => setDraft({ ...draft, timezone: e.target.value })}>
                                <option value="">The client's time zone</option>
                                {timeZoneList(draft.timezone).map((z) => (
                                    <option key={z} value={z}>
                                        {z}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="flex flex-col gap-1.5 text-sm">
                            <span className="font-medium text-secondary">Their part in decisions</span>
                            <input
                                className={field}
                                placeholder="For example: Signs off budget"
                                value={draft.note}
                                maxLength={500}
                                onChange={(e) => setDraft({ ...draft, note: e.target.value })}
                            />
                        </label>
                    </>
                )}
            </Sheet>

            <Sheet
                open={!!noteFor}
                onClose={() => setNoteFor(null)}
                title={noteFor ? `Note on ${noteFor.name}` : ""}
                description="Their part in decisions, for example Signs off budget. The team sees it; clients don't."
                actions={
                    <>
                        <Button color="secondary" onClick={() => setNoteFor(null)}>
                            Cancel
                        </Button>
                        <Button
                            isLoading={pending}
                            onClick={() =>
                                noteFor &&
                                run(
                                    () => setStakeholderNoteAction(projectId, noteFor.userId, noteFor.note),
                                    () => setNoteFor(null),
                                )
                            }
                        >
                            Save
                        </Button>
                    </>
                }
            >
                {noteFor && (
                    <input
                        aria-label="Note"
                        className={field}
                        maxLength={500}
                        value={noteFor.note}
                        onChange={(e) => setNoteFor({ ...noteFor, note: e.target.value })}
                    />
                )}
            </Sheet>
        </div>
    );
};
