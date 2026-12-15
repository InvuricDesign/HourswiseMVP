"use client";

import { useEffect, useState, useTransition } from "react";
import { ChevronDown, DotsHorizontal, SearchLg, UserPlus01 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { Button as AriaButton } from "react-aria-components";
import {
    answerRequestAction,
    changeRoleAction,
    footprintAction,
    removeMemberAction,
    renewInviteAction,
    revokeInviteAction,
    setActiveAction,
} from "@/app/(app)/people/actions";
import { Button } from "@/components/base/buttons/button";
import { Dropdown } from "@/components/base/dropdown/dropdown";
import { Input } from "@/components/base/input/input";
import { TextArea } from "@/components/base/textarea/textarea";
import { PageFrame } from "@/components/hourswise/app-shell";
import { FormAlert } from "@/components/hourswise/forms";
import { LocalTime } from "@/components/hourswise/local-time";
import { InviteDialog } from "@/components/hourswise/people/invite-dialog";
import { CopyLink, PersonCell, Pill, ROLE_NAMES, Select, Sheet, when } from "@/components/hourswise/people/people-kit";
import { DAY_SHORT } from "@/lib/dates";
import { cx } from "@/utils/cx";

type Member = {
    userId: string;
    name: string | null;
    email: string;
    role: "admin" | "member" | "leadership";
    status: "active" | "deactivated";
    lastActiveAt: string | null;
    projects: { id: string; name: string; role: string }[];
};
type Invite = {
    id: string;
    email: string;
    name: string | null;
    role: string | null;
    status: "sent" | "expired";
    expiresAt: string;
    invitedBy: string | null;
    mine: boolean;
    projects: { id: string; name: string; role: string | null }[];
};
type Request = {
    id: string;
    userId: string;
    name: string | null;
    email: string;
    status: string;
    createdAt: string;
    decidedAt: string | null;
    decidedBy: string | null;
};

export type PeopleScreenProps = {
    me: string;
    isAdmin: boolean;
    canInvite: boolean;
    members: Member[];
    invites: Invite[];
    requests: Request[];
    /** Projects the viewer may invite into or assign. */
    projects: { id: string; name: string }[];
    openInvite?: boolean;
    /** Design gallery: no actions run. */
    preview?: boolean;
};

const STATUS_FILTERS = [
    { value: "all", label: "All statuses" },
    { value: "active", label: "Active" },
    { value: "invited", label: "Invited" },
    { value: "deactivated", label: "Deactivated" },
];
const ROLE_FILTERS = [
    { value: "all", label: "All roles" },
    { value: "admin", label: "Admin" },
    { value: "member", label: "Team Member" },
    { value: "leadership", label: "Internal Leadership" },
];

/** People directory (Spec A, M03.08) with join requests (M03.02), invites (M03.01) and changes (M03.07). */
export const PeopleScreen = ({ me, isAdmin, canInvite, members, invites, requests, projects, openInvite = false, preview = false }: PeopleScreenProps) => {
    const router = useRouter();
    const [inviting, setInviting] = useState(openInvite);
    const [q, setQ] = useState("");
    const [status, setStatus] = useState("all");
    const [role, setRole] = useState("all");
    const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
    const [pending, start] = useTransition();
    const [dialog, setDialog] = useState<
        | { kind: "role"; member: Member }
        | { kind: "deactivate"; member: Member }
        | { kind: "remove"; member: Member }
        | { kind: "request"; request: Request; approve: boolean }
        | null
    >(null);

    const run = (fn: () => Promise<{ ok: boolean; message?: string }>, after?: () => void) =>
        preview
            ? undefined
            : start(async () => {
                  const r = await fn().catch(() => ({ ok: false, message: "We couldn't reach Hourswise. Try again." }));
                  setNotice({ ok: r.ok, text: r.message ?? (r.ok ? "Done." : "Something went wrong. Try again.") });
                  if (r.ok) {
                      after?.();
                      router.refresh();
                  }
              });

    const term = q.trim().toLowerCase();
    const matches = (name: string | null, email: string) => !term || (name ?? "").toLowerCase().includes(term) || email.toLowerCase().includes(term);
    const shownMembers = members.filter((m) => matches(m.name, m.email) && (status === "all" || status === m.status) && (role === "all" || role === m.role));
    const shownInvites = invites.filter((i) => matches(i.name, i.email) && (status === "all" || status === "invited") && (role === "all" || role === i.role));
    const pendingRequests = requests.filter((r) => r.status === "pending");
    const answered = requests.filter((r) => r.status !== "pending");
    const activeAdmins = members.filter((m) => m.role === "admin" && m.status === "active").length;

    return (
        <PageFrame
            title="People"
            description="Everyone in your workspace, their role and their projects. Client people are listed under each client."
            actions={
                <>
                    <Button size="sm" color="secondary" href="/people/workload">
                        Workload
                    </Button>
                    {canInvite && (
                        <Button size="sm" iconLeading={UserPlus01} onClick={() => setInviting(true)}>
                            Invite people
                        </Button>
                    )}
                </>
            }
        >
            {notice && (
                <FormAlert
                    tone={notice.ok ? "success" : "error"}
                    action={
                        notice.ok ? undefined : (
                            <Button size="sm" color="link-gray" onClick={() => setNotice(null)}>
                                Dismiss
                            </Button>
                        )
                    }
                >
                    {notice.text}
                </FormAlert>
            )}

            {isAdmin && pendingRequests.length > 0 && (
                <section className="flex hw-rise flex-col gap-3 rounded-xl border border-brand bg-brand-primary_alt p-5" aria-label="Requests to join">
                    <h2 className="font-display text-md font-semibold text-primary">
                        {pendingRequests.length === 1 ? "1 person wants to join" : `${pendingRequests.length} people want to join`}
                    </h2>
                    <ul className="divide-y divide-secondary rounded-xl border border-secondary bg-primary">
                        {pendingRequests.map((r) => (
                            <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                                <span className="min-w-0 basis-full sm:flex-1 sm:basis-auto">
                                    <PersonCell name={r.name} email={r.email}>
                                        Asked {when(r.createdAt).toLowerCase()}
                                    </PersonCell>
                                </span>
                                <Button size="sm" color="secondary" onClick={() => setDialog({ kind: "request", request: r, approve: false })}>
                                    Decline
                                </Button>
                                <Button size="sm" onClick={() => setDialog({ kind: "request", request: r, approve: true })}>
                                    Approve
                                </Button>
                            </li>
                        ))}
                    </ul>
                </section>
            )}

            <div className="flex hw-rise flex-col gap-3 sm:flex-row sm:items-end">
                <div className="sm:w-80">
                    <Input icon={SearchLg} placeholder="Search by name or email" aria-label="Search people" value={q} onChange={setQ} />
                </div>
                <Select value={role} onChange={setRole} options={ROLE_FILTERS} className="sm:w-52" />
                <Select value={status} onChange={setStatus} options={STATUS_FILTERS} className="sm:w-44" />
            </div>

            <div className="hw-rise overflow-x-auto rounded-xl border border-secondary">
                <table className="w-full min-w-[720px] text-left text-sm">
                    <thead className="border-b border-secondary bg-secondary text-xs font-medium text-tertiary">
                        <tr>
                            <th className="px-5 py-3 font-medium">Name</th>
                            <th className="px-5 py-3 font-medium">Workspace role</th>
                            <th className="px-5 py-3 font-medium">Projects</th>
                            <th className="px-5 py-3 font-medium">Status</th>
                            <th className="px-5 py-3 font-medium">Last active</th>
                            <th className="w-12 px-3 py-3">
                                <span className="sr-only">Actions</span>
                            </th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-secondary">
                        {shownInvites.map((i) => (
                            <tr key={i.id}>
                                <td className="px-5 py-3">
                                    <PersonCell name={i.name} email={i.email} muted>
                                        Invited by {i.invitedBy ?? "someone"}
                                    </PersonCell>
                                </td>
                                <td className="px-5 py-3 text-secondary">{ROLE_NAMES[i.role ?? "member"]}</td>
                                <td className="px-5 py-3 text-tertiary">{i.projects.map((p) => p.name).join(", ") || "None yet"}</td>
                                <td className="px-5 py-3">
                                    {i.status === "expired" ? <Pill tone="warning">Invite expired</Pill> : <Pill tone="brand">Invited</Pill>}
                                </td>
                                <td className="px-5 py-3 text-tertiary">
                                    {i.status === "expired" ? (
                                        "Link expired"
                                    ) : (
                                        <>
                                            Link works until <LocalTime iso={i.expiresAt} options={DAY_SHORT} />
                                        </>
                                    )}
                                </td>
                                <td className="px-3 py-3 text-right">
                                    <InviteMenu invite={i} preview={preview} onNotice={setNotice} onChanged={() => router.refresh()} />
                                </td>
                            </tr>
                        ))}
                        {shownMembers.map((m) => {
                            const isMe = m.userId === me;
                            const lastAdmin = m.role === "admin" && activeAdmins <= 1;
                            return (
                                <tr key={m.userId} className={cx(m.status === "deactivated" && "bg-secondary_subtle")}>
                                    <td className="px-5 py-3">
                                        <PersonCell name={m.name} email={m.email} muted={m.status === "deactivated"}>
                                            {isMe ? "You" : undefined}
                                        </PersonCell>
                                    </td>
                                    <td className="px-5 py-3 text-secondary">{ROLE_NAMES[m.role]}</td>
                                    <td className="px-5 py-3">
                                        <ProjectsCell projects={m.projects} />
                                    </td>
                                    <td className="px-5 py-3">
                                        {m.status === "active" ? <Pill tone="success">Active</Pill> : <Pill tone="muted">Deactivated</Pill>}
                                    </td>
                                    <td className="px-5 py-3 text-tertiary">{when(m.lastActiveAt)}</td>
                                    <td className="px-3 py-3 text-right">
                                        {isAdmin && !isMe && (
                                            <Dropdown.Root>
                                                <AriaButton
                                                    aria-label={`Actions for ${m.name ?? m.email}`}
                                                    className="rounded-md p-1.5 text-fg-quaternary outline-focus-ring transition hover:bg-primary_hover hover:text-fg-quaternary_hover"
                                                >
                                                    <DotsHorizontal className="size-5" />
                                                </AriaButton>
                                                <Dropdown.Popover placement="bottom end" className="w-52">
                                                    <Dropdown.Menu
                                                        onAction={(key) => {
                                                            if (key === "role") setDialog({ kind: "role", member: m });
                                                            if (key === "deactivate") setDialog({ kind: "deactivate", member: m });
                                                            if (key === "reactivate") run(() => setActiveAction(m.userId, true));
                                                            if (key === "remove") setDialog({ kind: "remove", member: m });
                                                        }}
                                                        disabledKeys={lastAdmin ? ["deactivate", "remove"] : []}
                                                    >
                                                        <Dropdown.Item id="role" label="Change role" />
                                                        {m.status === "active" ? (
                                                            <Dropdown.Item id="deactivate" label="Deactivate" />
                                                        ) : (
                                                            <Dropdown.Item id="reactivate" label="Reactivate" />
                                                        )}
                                                        <Dropdown.Item id="remove" label="Remove from workspace" />
                                                    </Dropdown.Menu>
                                                </Dropdown.Popover>
                                            </Dropdown.Root>
                                        )}
                                    </td>
                                </tr>
                            );
                        })}
                        {shownMembers.length + shownInvites.length === 0 && (
                            <tr>
                                <td colSpan={6} className="px-5 py-10 text-center text-sm text-tertiary">
                                    No one matches. Try another name or clear the filters.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            {isAdmin && answered.length > 0 && (
                <p className="text-sm text-tertiary">
                    Recently answered:{" "}
                    {answered.map((r) => `${r.name ?? r.email} ${r.status === "approved" ? "approved" : r.status} by ${r.decidedBy ?? "an Admin"}`).join("; ")}.
                </p>
            )}

            <InviteDialog open={inviting} onClose={() => setInviting(false)} projects={projects} isAdmin={isAdmin} preview={preview} />

            {dialog?.kind === "role" && (
                <RoleDialog
                    member={dialog.member}
                    lastAdmin={dialog.member.role === "admin" && activeAdmins <= 1}
                    pending={pending}
                    onClose={() => setDialog(null)}
                    onSave={(r) =>
                        run(
                            () => changeRoleAction(dialog.member.userId, r),
                            () => setDialog(null),
                        )
                    }
                />
            )}
            {dialog?.kind === "deactivate" && (
                <Sheet
                    open
                    onClose={() => setDialog(null)}
                    title={`Deactivate ${dialog.member.name ?? dialog.member.email}?`}
                    description="They can no longer sign in to this workspace. Their name stays on history, tasks and records, and their other workspaces are not affected. You can reactivate them later."
                    actions={
                        <>
                            <Button color="secondary" onClick={() => setDialog(null)}>
                                Cancel
                            </Button>
                            <Button
                                color="primary-destructive"
                                isLoading={pending}
                                showTextWhileLoading
                                onClick={() =>
                                    run(
                                        () => setActiveAction(dialog.member.userId, false),
                                        () => setDialog(null),
                                    )
                                }
                            >
                                Deactivate
                            </Button>
                        </>
                    }
                />
            )}
            {dialog?.kind === "remove" && (
                <RemoveDialog
                    member={dialog.member}
                    candidates={members.filter((x) => x.status === "active" && x.role !== "leadership" && x.userId !== dialog.member.userId)}
                    preview={preview}
                    onClose={() => setDialog(null)}
                    onDone={(text) => {
                        setDialog(null);
                        setNotice({ ok: true, text });
                        router.refresh();
                    }}
                />
            )}
            {dialog?.kind === "request" && (
                <RequestDialog
                    request={dialog.request}
                    approve={dialog.approve}
                    projects={projects}
                    pending={pending}
                    onClose={() => setDialog(null)}
                    onSend={(input) =>
                        run(
                            () => answerRequestAction({ id: dialog.request.id, email: dialog.request.email, ...input }),
                            () => setDialog(null),
                        )
                    }
                />
            )}
        </PageFrame>
    );
};

/** Projects (count, expandable). */
const ProjectsCell = ({ projects }: { projects: { id: string; name: string; role: string }[] }) => {
    const [open, setOpen] = useState(false);
    if (projects.length === 0) return <span className="text-tertiary">None</span>;
    return (
        <div className="flex flex-col gap-1">
            <button
                onClick={() => setOpen((o) => !o)}
                className="inline-flex items-center gap-1 text-left text-secondary transition hover:text-primary"
                aria-expanded={open}
            >
                {projects.length} {projects.length === 1 ? "project" : "projects"}
                <ChevronDown className={cx("size-4 text-fg-quaternary transition", open && "rotate-180")} />
            </button>
            {open && (
                <ul className="flex flex-col gap-0.5 text-xs text-tertiary">
                    {projects.map((p) => (
                        <li key={p.id}>
                            <a href={`/projects/${p.id}`} className="hover:text-secondary hover:underline">
                                {p.name}
                            </a>
                            {p.role === "pm" ? " (PM)" : ""}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
};

const InviteMenu = ({
    invite,
    preview,
    onNotice,
    onChanged,
}: {
    invite: Invite;
    preview: boolean;
    onNotice: (n: { ok: boolean; text: string }) => void;
    onChanged: () => void;
}) => {
    const [link, setLink] = useState<string | null>(null);
    const [pending, start] = useTransition();
    const act = (key: string) =>
        !preview &&
        start(async () => {
            if (key === "revoke") {
                const r = await revokeInviteAction(invite.id);
                onNotice({ ok: r.ok, text: r.ok ? (r.message ?? "Revoked.") : r.message });
                if (r.ok) onChanged();
                return;
            }
            const r = await renewInviteAction(invite.id, key === "resend");
            if (!r.ok) return onNotice({ ok: false, text: r.message });
            setLink(r.link);
            onNotice({
                ok: true,
                text:
                    key === "resend"
                        ? `A fresh invite went to ${invite.email}. The old link no longer works.`
                        : "A fresh link is ready to copy. The old link no longer works.",
            });
            onChanged();
        });
    return (
        <span className="inline-flex items-center gap-2">
            {link && <CopyLink link={link} label="Copy" />}
            <Dropdown.Root>
                <AriaButton
                    aria-label={`Actions for invite to ${invite.email}`}
                    isDisabled={pending}
                    className="rounded-md p-1.5 text-fg-quaternary outline-focus-ring transition hover:bg-primary_hover hover:text-fg-quaternary_hover"
                >
                    <DotsHorizontal className="size-5" />
                </AriaButton>
                <Dropdown.Popover placement="bottom end" className="w-56">
                    <Dropdown.Menu onAction={(k) => act(String(k))}>
                        <Dropdown.Item id="copy" label="Copy invite link" />
                        <Dropdown.Item id="resend" label="Resend" />
                        <Dropdown.Item id="revoke" label="Revoke" />
                    </Dropdown.Menu>
                </Dropdown.Popover>
            </Dropdown.Root>
        </span>
    );
};

const RoleDialog = ({
    member,
    lastAdmin,
    pending,
    onClose,
    onSave,
}: {
    member: Member;
    lastAdmin: boolean;
    pending: boolean;
    onClose: () => void;
    onSave: (role: string) => void;
}) => {
    const [role, setRole] = useState<string>(member.role);
    return (
        <Sheet
            open
            onClose={onClose}
            title={`Change ${member.name ?? member.email}'s role`}
            description={lastAdmin ? "This is the only Admin. Make someone else Admin first; a workspace always needs one." : "Their projects stay the same."}
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button
                        isDisabled={role === member.role || (lastAdmin && role !== "admin")}
                        isLoading={pending}
                        showTextWhileLoading
                        onClick={() => onSave(role)}
                    >
                        Save role
                    </Button>
                </>
            }
        >
            <Select
                label="Workspace role"
                value={role}
                onChange={setRole}
                options={[
                    { value: "admin", label: "Admin: everything, including Settings" },
                    { value: "member", label: "Team Member: their projects; PM where they lead" },
                    { value: "leadership", label: "Internal Leadership: sees every project, read only" },
                ]}
            />
        </Sheet>
    );
};

/** Remove (M03.07): see what they leave behind, pick a new PM for each project they lead alone. */
const RemoveDialog = ({
    member,
    candidates,
    preview,
    onClose,
    onDone,
}: {
    member: Member;
    candidates: Member[];
    preview: boolean;
    onClose: () => void;
    onDone: (text: string) => void;
}) => {
    const [footprint, setFootprint] = useState<
        | {
              projectId: string;
              projectName: string;
              role: string;
              onlyPm: boolean;
              openTasks: number;
              openActions: number;
              owners: { userId: string; name: string }[];
          }[]
        | null
    >(null);
    const [picks, setPicks] = useState<Record<string, string>>({});
    const [owners, setOwners] = useState<Record<string, string>>({});
    const [error, setError] = useState<string | null>(null);
    const [pending, start] = useTransition();

    useEffect(() => {
        if (preview)
            return setFootprint(
                member.projects.map((p, i) => ({
                    projectId: p.id,
                    projectName: p.name,
                    role: p.role,
                    onlyPm: p.role === "pm",
                    openTasks: i === 0 ? 4 : 0,
                    openActions: i === 0 ? 1 : 0,
                    owners: candidates.slice(0, 3).map((c) => ({ userId: c.userId, name: c.name ?? c.email })),
                })),
            );
        let live = true;
        footprintAction(member.userId)
            .then((f) => live && setFootprint(f))
            .catch(() => live && setFootprint([]));
        return () => {
            live = false;
        };
    }, [member, preview, candidates]);

    const lonely = (footprint ?? []).filter((f) => f.onlyPm);
    const ready = footprint !== null && lonely.every((f) => picks[f.projectId]);
    const led = (footprint ?? []).filter((f) => f.role === "pm").length;

    return (
        <Sheet
            open
            onClose={onClose}
            title={`Remove ${member.name ?? member.email}?`}
            description="They leave every project and can no longer reach this workspace. Nothing they did is deleted; history keeps their name."
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button
                        color="primary-destructive"
                        isDisabled={!ready}
                        isLoading={pending}
                        showTextWhileLoading
                        onClick={() =>
                            !preview &&
                            start(async () => {
                                const r = await removeMemberAction(member.userId, picks, owners).catch(() => ({
                                    ok: false as const,
                                    message: "We couldn't reach Hourswise. Try again.",
                                }));
                                if (r.ok) onDone(r.message ?? "Removed.");
                                else setError(r.message);
                            })
                        }
                    >
                        Remove
                    </Button>
                </>
            }
        >
            {error && <FormAlert>{error}</FormAlert>}
            {footprint === null ? (
                <p className="text-sm text-tertiary">Checking what they own…</p>
            ) : (
                <>
                    <p className="rounded-lg bg-secondary px-3 py-2 text-sm text-secondary">
                        {footprint.length === 0
                            ? "Not on any project."
                            : `On ${footprint.length} ${footprint.length === 1 ? "project" : "projects"}${led ? `, PM of ${led}` : ""}.`}{" "}
                    </p>
                    {lonely.map((f) => (
                        <Select
                            key={f.projectId}
                            label={`New PM for ${f.projectName}`}
                            value={picks[f.projectId] ?? ""}
                            onChange={(v) => setPicks((x) => ({ ...x, [f.projectId]: v }))}
                            options={[{ value: "", label: "Choose a person" }, ...candidates.map((c) => ({ value: c.userId, label: c.name ?? c.email }))]}
                            hint={candidates.length === 0 ? "No one else can lead it yet. Invite someone first." : "A project always needs a PM."}
                        />
                    ))}
                    {footprint
                        .filter((f) => f.openTasks > 0 || f.openActions > 0)
                        .map((f) => {
                            const newPm = picks[f.projectId];
                            const choices = [...f.owners];
                            if (newPm && !choices.some((c) => c.userId === newPm)) {
                                const c = candidates.find((x) => x.userId === newPm);
                                if (c) choices.unshift({ userId: c.userId, name: c.name ?? c.email });
                            }
                            const count = [
                                f.openTasks ? `${f.openTasks} open ${f.openTasks === 1 ? "task" : "tasks"}` : null,
                                f.openActions ? `${f.openActions} ${f.openActions === 1 ? "action" : "actions"}` : null,
                            ]
                                .filter(Boolean)
                                .join(", ");
                            return (
                                <Select
                                    key={`o${f.projectId}`}
                                    label={`${count} on ${f.projectName}: give them to`}
                                    value={owners[f.projectId] ?? ""}
                                    onChange={(v) => setOwners((x) => ({ ...x, [f.projectId]: v }))}
                                    options={[{ value: "", label: "Leave unassigned" }, ...choices.map((c) => ({ value: c.userId, label: c.name }))]}
                                    hint="Unassigned work shows in the PM's Needs your attention."
                                />
                            );
                        })}
                </>
            )}
        </Sheet>
    );
};

const RequestDialog = ({
    request,
    approve,
    projects,
    pending,
    onClose,
    onSend,
}: {
    request: Request;
    approve: boolean;
    projects: { id: string; name: string }[];
    pending: boolean;
    onClose: () => void;
    onSend: (input: { approve: boolean; role?: string; projectRoles?: Record<string, "pm" | "member">; reason?: string }) => void;
}) => {
    const [role, setRole] = useState("member");
    const [picked, setPicked] = useState<Record<string, "pm" | "member">>({});
    const [reason, setReason] = useState("");
    const who = request.name ?? request.email;
    return (
        <Sheet
            open
            onClose={onClose}
            title={approve ? `Approve ${who}` : `Decline ${who}`}
            description={
                approve
                    ? "They join as soon as you approve, with the role and projects you pick."
                    : "They'll see your reason. They can still set up their own workspace."
            }
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button
                        color={approve ? "primary" : "primary-destructive"}
                        isLoading={pending}
                        showTextWhileLoading
                        onClick={() => onSend(approve ? { approve, role, projectRoles: picked } : { approve, reason })}
                    >
                        {approve ? "Approve" : "Decline"}
                    </Button>
                </>
            }
        >
            {approve ? (
                <>
                    <Select
                        label="Workspace role"
                        value={role}
                        onChange={setRole}
                        options={[
                            { value: "member", label: "Team Member" },
                            { value: "admin", label: "Admin" },
                            { value: "leadership", label: "Internal Leadership (read only)" },
                        ]}
                    />
                    {projects.length > 0 && (
                        <fieldset className="flex flex-col gap-1.5">
                            <legend className="mb-1.5 text-sm font-medium text-secondary">Projects (optional)</legend>
                            <ul className="max-h-48 divide-y divide-secondary overflow-y-auto rounded-xl border border-secondary">
                                {projects.map((p) => (
                                    <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                                        <label className="flex flex-1 cursor-pointer items-center gap-3">
                                            <input
                                                type="checkbox"
                                                checked={p.id in picked}
                                                onChange={() =>
                                                    setPicked((x) => {
                                                        const n = { ...x };
                                                        if (p.id in n) delete n[p.id];
                                                        else n[p.id] = "member";
                                                        return n;
                                                    })
                                                }
                                                className="size-4 accent-[var(--color-brand-600)]"
                                            />
                                            <span className="text-sm text-primary">{p.name}</span>
                                        </label>
                                        {p.id in picked && (
                                            <select
                                                aria-label={`Role on ${p.name}`}
                                                value={picked[p.id]}
                                                onChange={(e) => setPicked((x) => ({ ...x, [p.id]: e.target.value as "pm" | "member" }))}
                                                className="h-8 rounded-md bg-primary px-2 text-sm ring-1 ring-primary ring-inset"
                                            >
                                                <option value="member">Team Member</option>
                                                <option value="pm">PM</option>
                                            </select>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        </fieldset>
                    )}
                </>
            ) : (
                <TextArea
                    label="Reason (optional)"
                    placeholder="This workspace is only for the delivery team."
                    value={reason}
                    onChange={setReason}
                    rows={3}
                    maxLength={500}
                />
            )}
        </Sheet>
    );
};
