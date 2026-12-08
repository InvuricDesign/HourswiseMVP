"use client";

import { useState, useTransition } from "react";
import { Plus, UserPlus01, Users01 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { setClientPersonAction } from "@/app/(app)/clients/actions";
import { addTeamMemberAction, removeTeamMemberAction, setPlanEditorAction, setTeamRoleAction } from "@/app/(app)/projects/[id]/team/actions";
import { Button } from "@/components/base/buttons/button";
import { Toggle } from "@/components/base/toggle/toggle";
import { ClientInviteDialog } from "@/components/hourswise/clients/client-invite-dialog";
import { FormAlert } from "@/components/hourswise/forms";
import { InviteDialog } from "@/components/hourswise/people/invite-dialog";
import { PersonCell, Pill, ROLE_NAMES, Select, Sheet } from "@/components/hourswise/people/people-kit";

type Member = {
    userId: string;
    name: string | null;
    email: string;
    role: "pm" | "member" | "client";
    clientRole: "executive" | "project_member" | null;
    approver: boolean;
    membershipId: string | null;
    active: boolean;
    canEditPlan: boolean;
};
type Candidate = { userId: string; name: string; email: string; kind: "internal" | "client"; role: string; approver?: boolean };

export type TeamScreenProps = {
    me: string;
    project: { id: string; name: string; kind: "client" | "internal" };
    client: { id: string; name: string; domain: string | null; archived: boolean } | null;
    canManage: boolean;
    isAdmin: boolean;
    members: Member[];
    candidates: Candidate[];
    /** Contacts found in the project's documents that aren't invited yet (Spec B suggests them). */
    suggestions: { name: string; email: string | null; role: string | null }[];
    preview?: boolean;
};

/** Project Team (Spec A, M03.06): who is on the project, their project role, and the client's people with Approver. */
export const TeamScreen = ({ me, project, client, canManage, isAdmin, members, candidates, suggestions, preview = false }: TeamScreenProps) => {
    const router = useRouter();
    const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
    const [adding, setAdding] = useState(false);
    const [invitingInternal, setInvitingInternal] = useState(false);
    const [invitingClient, setInvitingClient] = useState<{ name: string; email: string | null } | null | false>(false);
    const [removing, setRemoving] = useState<Member | null>(null);
    const [pending, start] = useTransition();

    const run = (fn: () => Promise<{ ok: boolean; message?: string }>, after?: () => void) =>
        !preview &&
        start(async () => {
            const r = await fn().catch(() => ({ ok: false, message: "We couldn't reach Hourswise. Try again." }));
            setNotice({ ok: r.ok, text: r.message ?? (r.ok ? "Saved." : "Something went wrong. Try again.") });
            if (r.ok) {
                after?.();
                router.refresh();
            }
        });

    const internal = members.filter((m) => m.role !== "client");
    const clients = members.filter((m) => m.role === "client");
    const pms = internal.filter((m) => m.role === "pm").length;
    const noApprover = project.kind === "client" && canManage && clients.length > 0 && !clients.some((c) => c.approver);

    return (
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-8 pb-16 lg:px-8">
            <div className="flex hw-rise flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">Team</h1>
                    <p className="text-md text-tertiary">Only people on the project can own tasks, get check-ins and be assigned actions.</p>
                </div>
                {canManage && (
                    <div className="flex flex-wrap gap-2">
                        <Button size="sm" color="secondary" iconLeading={UserPlus01} onClick={() => setInvitingInternal(true)}>
                            Invite teammate
                        </Button>
                        {client && !client.archived && (
                            <Button size="sm" color="secondary" iconLeading={UserPlus01} onClick={() => setInvitingClient(null)}>
                                Invite from {client.name}
                            </Button>
                        )}
                        <Button size="sm" iconLeading={Plus} onClick={() => setAdding(true)} isDisabled={candidates.length === 0}>
                            Add people
                        </Button>
                    </div>
                )}
            </div>

            {notice && <FormAlert tone={notice.ok ? "success" : "error"}>{notice.text}</FormAlert>}
            {noApprover && (
                <FormAlert tone="info" title={`No one at ${client?.name ?? "the client"} can approve yet`}>
                    Make someone an Approver below so approval requests have someone to go to.
                </FormAlert>
            )}

            <section className="flex hw-rise flex-col gap-3 rounded-xl border border-secondary p-5" aria-label="Internal team">
                <h2 className="font-display text-md font-semibold text-primary">Internal team</h2>
                <ul className="divide-y divide-secondary rounded-xl border border-secondary">
                    {internal.map((m) => {
                        const onlyPm = m.role === "pm" && pms <= 1;
                        return (
                            <li key={m.userId} className="flex flex-wrap items-center gap-3 px-4 py-3">
                                <span className="min-w-0 flex-1">
                                    <PersonCell name={m.name} email={m.email} muted={!m.active}>
                                        {m.userId === me ? "You" : !m.active ? "No longer in the workspace" : undefined}
                                    </PersonCell>
                                </span>
                                {canManage ? (
                                    <>
                                        <select
                                            aria-label={`Project role for ${m.name ?? m.email}`}
                                            value={m.role}
                                            disabled={pending || onlyPm}
                                            title={onlyPm ? "A project always needs a PM. Make someone else PM first." : undefined}
                                            onChange={(e) => run(() => setTeamRoleAction(project.id, m.userId, e.target.value as "pm" | "member"))}
                                            className="h-8 rounded-md bg-primary px-2 text-sm text-secondary ring-1 ring-primary ring-inset disabled:text-tertiary"
                                        >
                                            <option value="pm">PM</option>
                                            <option value="member">Team Member</option>
                                        </select>
                                        {m.role === "member" ? (
                                            <Toggle
                                                size="sm"
                                                label="Can edit the plan"
                                                isSelected={m.canEditPlan}
                                                isDisabled={pending}
                                                onChange={(allowed) => run(() => setPlanEditorAction(project.id, m.userId, allowed))}
                                            />
                                        ) : (
                                            <span className="text-sm text-tertiary">Edits the plan</span>
                                        )}
                                        <Button size="sm" color="tertiary" isDisabled={onlyPm} onClick={() => setRemoving(m)}>
                                            Remove
                                        </Button>
                                    </>
                                ) : (
                                    <>
                                        {m.role === "member" && m.canEditPlan && <Pill tone="neutral">Can edit the plan</Pill>}
                                        <Pill tone={m.role === "pm" ? "brand" : "neutral"}>{ROLE_NAMES[m.role]}</Pill>
                                    </>
                                )}
                            </li>
                        );
                    })}
                </ul>
                {isAdmin && !internal.some((m) => m.userId === me) && (
                    <p className="text-sm text-tertiary">Admins and Internal Leadership see every project without being on its team.</p>
                )}
            </section>

            {project.kind === "client" && (
                <section className="flex hw-rise flex-col gap-3 rounded-xl border border-secondary p-5" aria-label="Client people">
                    <h2 className="font-display text-md font-semibold text-primary">{client ? `People from ${client.name}` : "Client people"}</h2>
                    {clients.length === 0 ? (
                        <p className="text-sm text-tertiary">
                            No one from the client is on this project yet. Client Executives see it automatically once invited.
                        </p>
                    ) : (
                        <ul className="divide-y divide-secondary rounded-xl border border-secondary">
                            {clients.map((m) => (
                                <li key={m.userId} className="flex flex-wrap items-center gap-3 px-4 py-3">
                                    <span className="min-w-0 flex-1">
                                        <PersonCell name={m.name} email={m.email} muted={!m.active}>
                                            {m.clientRole ? ROLE_NAMES[m.clientRole] : "Client"}
                                        </PersonCell>
                                    </span>
                                    {canManage && m.membershipId ? (
                                        <>
                                            <Toggle
                                                size="sm"
                                                label="Approver"
                                                isSelected={m.approver}
                                                isDisabled={pending}
                                                onChange={(approver) => client && run(() => setClientPersonAction(client.id, m.membershipId!, { approver }))}
                                            />
                                            <Button size="sm" color="tertiary" onClick={() => setRemoving(m)}>
                                                Remove
                                            </Button>
                                        </>
                                    ) : (
                                        m.approver && <Pill tone="success">Approver</Pill>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                    {canManage && client && !client.archived && suggestions.length > 0 && (
                        <div className="flex flex-col gap-2">
                            <p className="text-sm font-medium text-secondary">Found in your documents</p>
                            <ul className="divide-y divide-secondary rounded-xl border border-dashed border-secondary">
                                {suggestions.map((s) => (
                                    <li key={`${s.name}-${s.email}`} className="flex items-center gap-3 px-4 py-2.5">
                                        <span className="min-w-0 flex-1 text-sm">
                                            <span className="font-medium text-primary">{s.name}</span>
                                            <span className="text-tertiary">
                                                {[s.role, s.email].filter(Boolean).length ? `, ${[s.role, s.email].filter(Boolean).join(", ")}` : ""}
                                            </span>
                                        </span>
                                        <Button size="sm" color="link-color" onClick={() => setInvitingClient({ name: s.name, email: s.email })}>
                                            Invite
                                        </Button>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </section>
            )}

            {adding && (
                <AddPeople
                    candidates={candidates}
                    pending={pending}
                    onClose={() => setAdding(false)}
                    onAdd={(userId, role) =>
                        run(
                            () => addTeamMemberAction(project.id, userId, role),
                            () => setAdding(false),
                        )
                    }
                />
            )}
            <InviteDialog
                open={invitingInternal}
                onClose={() => setInvitingInternal(false)}
                projects={[{ id: project.id, name: project.name }]}
                isAdmin={isAdmin}
                lockedProjectId={project.id}
                preview={preview}
            />
            {client && (
                <ClientInviteDialog
                    open={invitingClient !== false}
                    onClose={() => setInvitingClient(false)}
                    client={client}
                    projects={[{ id: project.id, name: project.name }]}
                    lockedProjectId={project.id}
                    prefill={invitingClient || null}
                    preview={preview}
                />
            )}
            <Sheet
                open={removing !== null}
                onClose={() => setRemoving(null)}
                title={`Remove ${removing?.name ?? removing?.email ?? ""} from ${project.name}?`}
                description={
                    removing?.role === "client"
                        ? "They stop seeing this project in the portal. Their other projects are not affected."
                        : "They stop seeing this project unless they're an Admin or Internal Leadership. Tasks they own are flagged once tasks have owners (Spec B)."
                }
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
                                    () => removeTeamMemberAction(project.id, removing.userId),
                                    () => setRemoving(null),
                                )
                            }
                        >
                            Remove
                        </Button>
                    </>
                }
            />
        </div>
    );
};

const AddPeople = ({
    candidates,
    pending,
    onClose,
    onAdd,
}: {
    candidates: Candidate[];
    pending: boolean;
    onClose: () => void;
    onAdd: (userId: string, role: "pm" | "member" | "client") => void;
}) => {
    const [userId, setUserId] = useState("");
    const [role, setRole] = useState<"pm" | "member">("member");
    const picked = candidates.find((c) => c.userId === userId);
    const isClient = picked?.kind === "client";
    const isLeader = picked?.role === "leadership";
    return (
        <Sheet
            open
            onClose={onClose}
            title="Add people"
            description="Pick someone already in the workspace, or from this client. To add someone new, invite them."
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button
                        iconLeading={Users01}
                        isDisabled={!picked}
                        isLoading={pending}
                        showTextWhileLoading
                        onClick={() => picked && onAdd(picked.userId, isClient ? "client" : isLeader ? "member" : role)}
                    >
                        Add to project
                    </Button>
                </>
            }
        >
            <Select
                label="Person"
                value={userId}
                onChange={setUserId}
                options={[
                    { value: "", label: "Choose a person" },
                    ...candidates.map((c) => ({
                        value: c.userId,
                        label: `${c.name}${c.kind === "client" ? ` (client, ${ROLE_NAMES[c.role] ?? "client"})` : c.role === "leadership" ? " (Internal Leadership)" : ""}`,
                    })),
                ]}
            />
            {picked && !isClient && (
                <Select
                    label="Project role"
                    value={isLeader ? "member" : role}
                    onChange={(v) => setRole(v as "pm" | "member")}
                    disabled={isLeader}
                    hint={isLeader ? "Internal Leadership is read only and can't be a PM." : undefined}
                    options={[
                        { value: "member", label: "Team Member" },
                        { value: "pm", label: "PM" },
                    ]}
                />
            )}
        </Sheet>
    );
};
