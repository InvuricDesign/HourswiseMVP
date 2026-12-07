"use client";

import { useRef, useState, useTransition } from "react";
import { Archive, DotsHorizontal, Edit03, Image01, Lock01, UserPlus01 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { Button as AriaButton } from "react-aria-components";
import {
    archiveClientAction,
    removeClientPersonAction,
    renewClientInviteAction,
    revokeClientInviteAction,
    setClientPersonAction,
    uploadClientLogoAction,
} from "@/app/(app)/clients/actions";
import { Button } from "@/components/base/buttons/button";
import { Dropdown } from "@/components/base/dropdown/dropdown";
import { Toggle } from "@/components/base/toggle/toggle";
import { ClientForm } from "@/components/hourswise/clients/client-form";
import { ClientInviteDialog } from "@/components/hourswise/clients/client-invite-dialog";
import { ClientLogo } from "@/components/hourswise/clients/clients-screen";
import { FormAlert } from "@/components/hourswise/forms";
import { CopyLink, PersonCell, Pill, ROLE_NAMES, Sheet } from "@/components/hourswise/people/people-kit";
import { TopBarTools } from "@/components/hourswise/top-bar-tools";

type Person = {
    membershipId: string;
    userId: string;
    name: string | null;
    email: string;
    role: "executive" | "project_member";
    approver: boolean;
    projects: { id: string; name: string }[];
};
type Invite = {
    id: string;
    email: string;
    name: string | null;
    role: "executive" | "project_member";
    approver: boolean;
    status: "sent" | "expired";
    canManage: boolean;
    projects: { id: string; name: string }[];
};

export type ClientPageProps = {
    client: {
        id: string;
        name: string;
        website: string | null;
        domain: string | null;
        logoUrl: string | null;
        internalNotes: string | null;
        holidays: { day: string; name: string }[];
        archived: boolean;
        projects: { id: string; name: string; status: string }[];
    };
    people: Person[];
    invites: Invite[];
    /** Admins, and PMs of one of this client's projects, manage its people. */
    canManagePeople: boolean;
    /** Admins and PMs edit and archive clients; Internal Leadership is read only. */
    canEdit: boolean;
    /** This client's projects the viewer manages (for invites). */
    myProjects: { id: string; name: string }[];
    preview?: boolean;
};

const STATUS: Record<string, string> = { setup: "Setting up", planning: "Planning", active: "Active", on_hold: "On hold", closed: "Closed" };

/** A client organisation (Spec A, M03.03 to M03.05): details, its people and its projects. */
export const ClientPage = ({ client, people, invites, canManagePeople, canEdit, myProjects, preview = false }: ClientPageProps) => {
    const router = useRouter();
    const [editing, setEditing] = useState(false);
    const [inviting, setInviting] = useState(false);
    const [archiving, setArchiving] = useState(false);
    const [removing, setRemoving] = useState<Person | null>(null);
    const [notice, setNotice] = useState<{ ok: boolean; text: string; link?: string } | null>(null);
    const [pending, start] = useTransition();
    const logoRef = useRef<HTMLInputElement>(null);

    const run = (fn: () => Promise<{ ok: boolean; message?: string; link?: string }>, after?: () => void) =>
        !preview &&
        start(async () => {
            const r = await fn().catch(() => ({ ok: false, message: "We couldn't reach Hourswise. Try again." }));
            setNotice({ ok: r.ok, text: r.message ?? (r.ok ? "Saved." : "Something went wrong. Try again."), link: "link" in r ? r.link : undefined });
            if (r.ok) {
                after?.();
                router.refresh();
            }
        });

    const active = client.projects.filter((p) => p.status !== "closed");
    const noApprover = canManagePeople && people.length > 0 && !people.some((p) => p.approver);

    return (
        <>
            <header className="flex h-14 items-center justify-between gap-4 border-b border-secondary px-4 lg:px-8">
                <nav className="flex min-w-0 items-center gap-2 text-sm" aria-label="Breadcrumb">
                    <a href="/clients" className="font-medium text-tertiary transition hover:text-secondary">
                        Clients
                    </a>
                    <span className="text-quaternary">/</span>
                    <span className="truncate font-medium text-secondary">{client.name}</span>
                </nav>
                <TopBarTools />
            </header>
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 pt-10 pb-16 lg:px-8">
                <div className="flex hw-rise flex-wrap items-center gap-4">
                    <ClientLogo name={client.name} logoUrl={client.logoUrl} size="lg" />
                    <div className="min-w-0 flex-1">
                        <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">{client.name}</h1>
                        <p className="text-md text-tertiary">
                            {client.website ? client.website.replace(/^https?:\/\//, "") : "No website"} · {active.length} active{" "}
                            {active.length === 1 ? "project" : "projects"} · {people.length} {people.length === 1 ? "person" : "people"}
                        </p>
                    </div>
                    {client.archived && <Pill tone="muted">Archived</Pill>}
                    {canEdit && (
                        <div className="flex gap-2">
                            {canManagePeople && !client.archived && (
                                <Button size="sm" iconLeading={UserPlus01} onClick={() => setInviting(true)}>
                                    Invite client user
                                </Button>
                            )}
                            <Dropdown.Root>
                                <AriaButton
                                    aria-label="More client actions"
                                    className="flex h-9 items-center rounded-lg px-2 text-fg-quaternary ring-1 ring-primary transition ring-inset hover:bg-primary_hover"
                                >
                                    <DotsHorizontal className="size-5" />
                                </AriaButton>
                                <Dropdown.Popover placement="bottom end" className="w-52">
                                    <Dropdown.Menu
                                        onAction={(k) => {
                                            if (k === "edit") setEditing(true);
                                            if (k === "logo") logoRef.current?.click();
                                            if (k === "archive") setArchiving(true);
                                            if (k === "restore") run(() => archiveClientAction(client.id, false));
                                        }}
                                    >
                                        <Dropdown.Item id="edit" label="Edit details" icon={Edit03} />
                                        <Dropdown.Item id="logo" label={client.logoUrl ? "Replace logo" : "Upload logo"} icon={Image01} />
                                        {client.archived ? (
                                            <Dropdown.Item id="restore" label="Restore client" icon={Archive} />
                                        ) : (
                                            <Dropdown.Item id="archive" label="Archive client" icon={Archive} />
                                        )}
                                    </Dropdown.Menu>
                                </Dropdown.Popover>
                            </Dropdown.Root>
                            <input
                                ref={logoRef}
                                type="file"
                                accept="image/png,image/jpeg,image/svg+xml"
                                hidden
                                onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (!f) return;
                                    const form = new FormData();
                                    form.set("logo", f);
                                    run(() => uploadClientLogoAction(client.id, form));
                                    e.target.value = "";
                                }}
                            />
                        </div>
                    )}
                </div>

                {notice && (
                    <FormAlert tone={notice.ok ? "success" : "error"} action={notice.link ? <CopyLink link={notice.link} /> : undefined}>
                        {notice.text}
                    </FormAlert>
                )}
                {client.archived && (
                    <FormAlert tone="info">
                        This client is archived. Its people can't reach the portal and no one new can be invited. Restore it to work with them again.
                    </FormAlert>
                )}
                {noApprover && (
                    <FormAlert tone="info" title={`No one at ${client.name} can approve yet`}>
                        Make someone an Approver so approval requests have someone to go to.
                    </FormAlert>
                )}

                <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
                    <div className="flex flex-col gap-6">
                        <section className="flex hw-rise flex-col gap-4 rounded-xl border border-secondary p-5" aria-label="People">
                            <h2 className="font-display text-md font-semibold text-primary">People</h2>
                            {people.length + invites.length === 0 ? (
                                <p className="text-sm text-tertiary">
                                    No one from {client.name} yet.{" "}
                                    {canManagePeople && !client.archived ? "Invite the people you work with; each sees only their projects." : ""}
                                </p>
                            ) : (
                                <ul className="divide-y divide-secondary rounded-xl border border-secondary">
                                    {invites.map((i) => (
                                        <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                                            <span className="min-w-0 flex-1">
                                                <PersonCell name={i.name} email={i.email} muted>
                                                    {ROLE_NAMES[i.role]}
                                                    {i.projects.length ? `, ${i.projects.map((p) => p.name).join(", ")}` : ""}
                                                </PersonCell>
                                            </span>
                                            {i.status === "expired" ? <Pill tone="warning">Invite expired</Pill> : <Pill tone="brand">Invited</Pill>}
                                            {i.canManage && (
                                                <Dropdown.Root>
                                                    <AriaButton
                                                        aria-label={`Actions for invite to ${i.email}`}
                                                        className="rounded-md p-1.5 text-fg-quaternary transition hover:bg-primary_hover"
                                                    >
                                                        <DotsHorizontal className="size-5" />
                                                    </AriaButton>
                                                    <Dropdown.Popover placement="bottom end" className="w-52">
                                                        <Dropdown.Menu
                                                            onAction={(k) => {
                                                                if (k === "copy") run(() => renewClientInviteAction(client.id, i.id, false));
                                                                if (k === "resend") run(() => renewClientInviteAction(client.id, i.id, true));
                                                                if (k === "revoke") run(() => revokeClientInviteAction(client.id, i.id));
                                                            }}
                                                        >
                                                            <Dropdown.Item id="copy" label="Copy invite link" />
                                                            <Dropdown.Item id="resend" label="Resend" />
                                                            <Dropdown.Item id="revoke" label="Revoke" />
                                                        </Dropdown.Menu>
                                                    </Dropdown.Popover>
                                                </Dropdown.Root>
                                            )}
                                        </li>
                                    ))}
                                    {people.map((p) => (
                                        <li key={p.membershipId} className="flex flex-wrap items-center gap-3 px-4 py-3">
                                            <span className="min-w-0 flex-1">
                                                <PersonCell name={p.name} email={p.email}>
                                                    {p.role === "executive"
                                                        ? `Client Executive, every ${client.name} project`
                                                        : p.projects.map((x) => x.name).join(", ") || "No projects yet"}
                                                </PersonCell>
                                            </span>
                                            {canManagePeople ? (
                                                <>
                                                    <select
                                                        aria-label={`Client role for ${p.name ?? p.email}`}
                                                        value={p.role}
                                                        disabled={pending}
                                                        onChange={(e) =>
                                                            run(() =>
                                                                setClientPersonAction(client.id, p.membershipId, { role: e.target.value as Person["role"] }),
                                                            )
                                                        }
                                                        className="h-8 rounded-md bg-primary px-2 text-sm text-secondary ring-1 ring-primary ring-inset"
                                                    >
                                                        <option value="project_member">Project Member</option>
                                                        <option value="executive">Executive</option>
                                                    </select>
                                                    <Toggle
                                                        size="sm"
                                                        label="Approver"
                                                        isSelected={p.approver}
                                                        isDisabled={pending}
                                                        onChange={(approver) => run(() => setClientPersonAction(client.id, p.membershipId, { approver }))}
                                                    />
                                                    <Button size="sm" color="tertiary" onClick={() => setRemoving(p)}>
                                                        Remove
                                                    </Button>
                                                </>
                                            ) : (
                                                <>
                                                    <Pill>{ROLE_NAMES[p.role]}</Pill>
                                                    {p.approver && <Pill tone="success">Approver</Pill>}
                                                </>
                                            )}
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </section>

                        <section className="flex hw-rise flex-col gap-4 rounded-xl border border-secondary p-5" aria-label="Projects">
                            <h2 className="font-display text-md font-semibold text-primary">Projects</h2>
                            {client.projects.length === 0 ? (
                                <p className="text-sm text-tertiary">No projects for {client.name} yet.</p>
                            ) : (
                                <ul className="divide-y divide-secondary rounded-xl border border-secondary">
                                    {client.projects.map((p) => (
                                        <li key={p.id}>
                                            <a
                                                href={`/projects/${p.id}`}
                                                className="flex items-center justify-between gap-3 px-4 py-3 text-sm transition hover:bg-primary_hover"
                                            >
                                                <span className="font-medium text-primary">{p.name}</span>
                                                <Pill tone={p.status === "closed" ? "muted" : "neutral"}>{STATUS[p.status] ?? p.status}</Pill>
                                            </a>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </section>
                    </div>

                    <aside className="flex hw-rise flex-col gap-4 rounded-xl border border-secondary p-5" aria-label="Details">
                        <h2 className="font-display text-md font-semibold text-primary">Details</h2>
                        <div className="flex flex-col gap-1">
                            <span className="flex items-center gap-1.5 text-sm font-medium text-secondary">
                                <Lock01 className="size-4 text-fg-quaternary" /> Internal notes
                            </span>
                            <p className="text-sm whitespace-pre-wrap text-tertiary">{client.internalNotes || "None. Notes are never shown to the client."}</p>
                        </div>
                        <div className="flex flex-col gap-1">
                            <span className="text-sm font-medium text-secondary">Client holidays</span>
                            {client.holidays.length === 0 ? (
                                <p className="text-sm text-tertiary">None added. Due dates for this client's actions count every working day.</p>
                            ) : (
                                <ul className="flex flex-col gap-0.5 text-sm text-tertiary">
                                    {client.holidays.slice(0, 8).map((h) => (
                                        <li key={h.day}>
                                            {new Date(`${h.day}T00:00:00Z`).toLocaleDateString("en-GB", {
                                                day: "numeric",
                                                month: "short",
                                                year: "numeric",
                                                timeZone: "UTC",
                                            })}
                                            : {h.name}
                                        </li>
                                    ))}
                                    {client.holidays.length > 8 && <li>and {client.holidays.length - 8} more</li>}
                                </ul>
                            )}
                        </div>
                    </aside>
                </div>
            </div>

            {canEdit && (
                <ClientForm
                    open={editing}
                    onClose={() => setEditing(false)}
                    clientId={client.id}
                    initial={{ name: client.name, website: client.website ?? "", internalNotes: client.internalNotes ?? "", holidays: client.holidays }}
                />
            )}
            {canManagePeople && (
                <ClientInviteDialog open={inviting} onClose={() => setInviting(false)} client={client} projects={myProjects} preview={preview} />
            )}
            <Sheet
                open={archiving}
                onClose={() => setArchiving(false)}
                title={`Archive ${client.name}?`}
                description={
                    active.length
                        ? `${client.name} still has active projects: ${active.map((p) => p.name).join(", ")}. Close them first.`
                        : "Its people lose portal access. Projects and history stay. You can restore it any time."
                }
                actions={
                    <>
                        <Button color="secondary" onClick={() => setArchiving(false)}>
                            Cancel
                        </Button>
                        <Button
                            color="primary-destructive"
                            isDisabled={active.length > 0}
                            isLoading={pending}
                            showTextWhileLoading
                            onClick={() =>
                                run(
                                    () => archiveClientAction(client.id, true),
                                    () => setArchiving(false),
                                )
                            }
                        >
                            Archive
                        </Button>
                    </>
                }
            />
            <Sheet
                open={removing !== null}
                onClose={() => setRemoving(null)}
                title={`Remove ${removing?.name ?? removing?.email ?? ""}?`}
                description="Their portal access ends now and they leave this client's projects. Anything waiting on them is flagged to the PM once client actions exist (Spec D)."
                actions={
                    <>
                        <Button color="secondary" onClick={() => setRemoving(null)}>
                            Cancel
                        </Button>
                        <Button
                            color="primary-destructive"
                            isLoading={pending}
                            showTextWhileLoading
                            onClick={() =>
                                removing &&
                                run(
                                    () => removeClientPersonAction(client.id, removing.membershipId),
                                    () => setRemoving(null),
                                )
                            }
                        >
                            Remove
                        </Button>
                    </>
                }
            />
        </>
    );
};
