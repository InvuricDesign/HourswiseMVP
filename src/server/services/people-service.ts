import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { CompanyRecord } from "@/server/domain/company";
import { ROLE_LABELS } from "@/server/domain/invitation";
import {
    type ClientRole,
    type Directory,
    type EmailState,
    type Team,
    type WorkspaceRole,
    accessMessage,
    clientAccessSummary,
    emailOutsideClientDomain,
    parseEmailList,
} from "@/server/domain/people";
import type { AuthUser } from "@/server/domain/user";
import type { AccessOutcome, ClientRepository, PeopleRepository } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import type { ChangeHistoryService } from "./change-history-service";
import type { LimitsService } from "./limits-service";
import type { NotificationService } from "./notification-service";

/** A fresh invite link: 43 random characters; only the SHA 256 hash is stored. */
export function makeInviteToken() {
    const token = randomBytes(32).toString("base64url");
    return { token, hash: createHash("sha256").update(token).digest("hex") };
}

const workspaceRole = z.enum(["admin", "member", "leadership"]);
const projectRoles = z.record(z.string().uuid(), z.enum(["pm", "member"])).default({});

export const internalInviteSchema = z.object({
    emails: z.string().max(20000),
    role: workspaceRole.default("member"),
    projectRoles,
    note: z.string().trim().max(1000).optional().default(""),
});

export const clientInviteSchema = z.object({
    clientId: z.string().uuid(),
    name: z.string().trim().min(1, "Enter their name.").max(120, "Use 120 characters or fewer."),
    email: z.string().trim().toLowerCase().email("Enter a valid email address."),
    role: z.enum(["executive", "project_member"]).default("project_member"),
    approver: z.boolean().default(false),
    projectIds: z.array(z.string().uuid()).max(200).default([]),
    note: z.string().trim().max(1000).optional().default(""),
});

export type InviteResult = {
    email: string;
    status: "invited" | "already_member" | "invalid" | "failed";
    message: string;
    /** Copy invite link: shown to the person who sent it (decision of 8 Dec 2026, until email is set up). */
    link?: string;
};

const NOT_FOUND_COPY = "We couldn't find that. Refresh and try again.";

const failFrom = (r: AccessOutcome<unknown>): Result<never> => fail(r.ok ? "error" : r.reason, accessMessage(r.ok ? undefined : r.reason));

const firstName = (name: string | null, email: string) => (name?.trim().split(" ")[0] || email.split("@")[0]) ?? email;

/**
 * People, roles and access (Spec A, M03): inviting internal and client people, join requests,
 * changing roles, deactivating and removing, leaving, and project teams. The database decides
 * who may do what; this service turns its answers into plain messages, history and notifications.
 */
export class PeopleService {
    constructor(
        private readonly people: PeopleRepository,
        private readonly clients: ClientRepository,
        private readonly limits: LimitsService,
        private readonly notifications: NotificationService,
        private readonly history: ChangeHistoryService,
        private readonly siteUrl: string,
    ) {}

    private link(token: string) {
        return `${this.siteUrl.replace(/\/$/, "")}/invite/${token}`;
    }

    private sender(user: AuthUser, company: CompanyRecord) {
        return { companyId: company.id, workspaceName: company.name, replyTo: user.email, actorId: user.id };
    }

    directory(companyId: string): Promise<Directory | null> {
        return this.people.directory(companyId);
    }

    /** As the Admin types: which addresses are invalid, already here, a client user, or already invited (M03.01 edge cases). */
    async checkEmails(companyId: string, text: string): Promise<{ email: string; state: EmailState | "invalid"; detail: string | null }[]> {
        const { valid, invalid } = parseEmailList(text);
        const states = await this.people.emailStates(companyId, valid.slice(0, 200));
        return [
            ...valid.map((email) => ({ email, state: states.get(email)?.state ?? ("new" as const), detail: states.get(email)?.detail ?? null })),
            ...invalid.map((email) => ({ email, state: "invalid" as const, detail: null })),
        ];
    }

    /* -------------------------------- M03.01 Invite internal people -------------------------------- */

    async inviteInternal(user: AuthUser, company: CompanyRecord, input: unknown, projectNames: Map<string, string>): Promise<Result<InviteResult[]>> {
        const parsed = internalInviteSchema.safeParse(input);
        if (!parsed.success) return fail("invalid", "Check the highlighted fields.");
        const { valid, invalid } = parseEmailList(parsed.data.emails);
        if (valid.length === 0)
            return fail("no_emails", invalid.length ? "None of these look like email addresses." : "Enter at least one email address.", {
                emails: "Enter at least one valid email address.",
            });
        if (valid.length > 50) return fail("too_many", "Invite up to 50 people at a time.", { emails: "Invite up to 50 people at a time." });
        if (company.role === "leadership") return fail("not_allowed", accessMessage("not_allowed"));

        // Team members are a plan limit (M19.01), unlimited on Free; checked on every invite.
        const states = await this.people.emailStates(company.id, valid);
        const newcomers = valid.filter((e) => !["member"].includes(states.get(e)?.state ?? "new")).length;
        if (newcomers > 0) {
            const seats = await this.limits.check(company.id, "internal_members", newcomers);
            if (!seats.allowed) return fail("limit", seats.message ?? "Your plan has no seats left.");
        }

        const results: InviteResult[] = invalid.map((email) => ({ email, status: "invalid", message: "This doesn't look like an email address." }));
        const invitedNames: string[] = [];
        const projectList = Object.keys(parsed.data.projectRoles)
            .map((id) => projectNames.get(id))
            .filter((n): n is string => Boolean(n));

        for (const email of valid) {
            const { token, hash } = makeInviteToken();
            const r = await this.people.sendInvitation({
                companyId: company.id,
                kind: "internal",
                email,
                role: parsed.data.role,
                clientOrgId: null,
                clientRole: null,
                approver: false,
                projectRoles: parsed.data.projectRoles,
                name: null,
                note: parsed.data.note || null,
                tokenHash: hash,
            });
            if (!r.ok) {
                results.push({ email, status: "failed", message: accessMessage(r.reason) });
                continue;
            }
            if (r.data.outcome === "already_member") {
                const who = states.get(email)?.detail ?? email;
                const added = r.data.added_to_projects ?? 0;
                results.push({
                    email,
                    status: "already_member",
                    message: added ? `${who} is already in the workspace, so we added them to the project instead.` : `${who} is already in the workspace.`,
                });
                continue;
            }
            await this.notifications.emailAddress(this.sender(user, company), email, {
                title: `${user.fullName ?? user.email} invited you to ${company.name} on Hourswise`,
                body: [
                    `You're invited as ${ROLE_LABELS[parsed.data.role] ?? "Team Member"}${projectList.length ? ` on ${projectList.join(", ")}` : ""}.`,
                    parsed.data.note ? `"${parsed.data.note}"` : null,
                    "The link works for 7 days.",
                ]
                    .filter(Boolean)
                    .join(" "),
                actionLabel: "Accept invite",
                link: `/invite/${token}`,
                reason: `${user.fullName ?? user.email} at ${company.name} invited you`,
            });
            if (r.data.id)
                await this.history.recordEvent({ companyId: company.id, projectId: null, changedBy: user.id }, "invitation", r.data.id, "created", {
                    email,
                    role: parsed.data.role,
                });
            invitedNames.push(email);
            results.push({ email, status: "invited", message: "Invited.", link: this.link(token) });
        }

        // A PM inviting: Admins are told (M03.01, confirmed).
        if (company.role !== "admin" && invitedNames.length) {
            const admins = await this.people.adminIds(company.id);
            await this.notifications.notify(this.sender(user, company), {
                type: "pm_invited",
                recipients: admins,
                title: `${user.fullName ?? user.email} invited ${invitedNames.length === 1 ? invitedNames[0] : `${invitedNames.length} people`}`,
                body: projectList.length ? `As Team Members on ${projectList.join(", ")}.` : null,
                link: "/people",
                reason: "you're an Admin of this workspace",
                inApp: true,
                email: false,
            });
        }
        return ok(results);
    }

    /* -------------------------------- M03.04 Invite client users -------------------------------- */

    async inviteClient(
        user: AuthUser,
        company: CompanyRecord,
        input: unknown,
        acknowledgedDomain = false,
    ): Promise<Result<InviteResult & { warning?: string }>> {
        const parsed = clientInviteSchema.safeParse(input);
        if (!parsed.success) {
            const errors: Record<string, string> = {};
            for (const i of parsed.error.issues) errors[String(i.path[0] ?? "form")] ??= i.message;
            return fail("invalid", "Check the highlighted fields.", errors);
        }
        const d = parsed.data;
        const client = await this.clients.get(company.id, d.clientId);
        if (!client || client.archivedAt) return fail("invalid_client", accessMessage("invalid_client"));
        if (d.role === "project_member" && d.projectIds.length === 0)
            return fail("projects_required", accessMessage("projects_required"), { projectIds: accessMessage("projects_required") });

        // A different domain only warns, never blocks (M03.04).
        if (!acknowledgedDomain && emailOutsideClientDomain(d.email, client.domain)) {
            return fail("domain_warning", `This email isn't from ${client.domain}. Continue?`);
        }

        // Client users are a plan limit (M19.01), unlimited on Free; checked on every client invite.
        const room = await this.limits.check(company.id, "client_users", 1);
        if (!room.allowed) return fail("limit", room.message ?? "Your plan has no room for more client users.");

        const { token, hash } = makeInviteToken();
        const r = await this.people.sendInvitation({
            companyId: company.id,
            kind: "client",
            email: d.email,
            role: null,
            clientOrgId: client.id,
            clientRole: d.role,
            approver: d.approver,
            projectRoles: Object.fromEntries(d.projectIds.map((id) => [id, "client" as const])),
            name: d.name,
            note: d.note || null,
            tokenHash: hash,
        });
        if (!r.ok) return failFrom(r);
        if (r.data.outcome === "already_member") {
            return ok({
                email: d.email,
                status: "already_member",
                message: `${d.name} already has access to ${client.name}${r.data.added_to_projects ? ", so we added the projects you picked" : ""}.`,
            });
        }

        const projectNames = client.projects.filter((p) => d.projectIds.includes(p.id)).map((p) => p.name);
        await this.notifications.emailAddress(this.sender(user, company), d.email, {
            title: `${user.fullName ?? user.email} at ${company.name} invited you to follow your projects`,
            body: [
                clientAccessSummary({ name: d.name, clientName: client.name, role: d.role, approver: d.approver, projects: projectNames }),
                d.note ? `"${d.note}"` : null,
                "The link works for 7 days.",
            ]
                .filter(Boolean)
                .join(" "),
            actionLabel: "Accept invite",
            link: `/invite/${token}`,
            reason: `${company.name} works with ${client.name} and invited you`,
        });
        if (r.data.id)
            await this.history.recordEvent({ companyId: company.id, projectId: null, changedBy: user.id }, "invitation", r.data.id, "created", {
                email: d.email,
                clientRole: d.role,
                approver: d.approver,
            });
        return ok({ email: d.email, status: "invited", message: `Invited ${firstName(d.name, d.email)}.`, link: this.link(token) });
    }

    /* ------------------------------ Resend, Copy invite link, Revoke ------------------------------ */

    /** Resend emails a fresh 7 day link; Copy invite link makes the same fresh link without emailing. The old link stops working. */
    async renew(user: AuthUser, company: CompanyRecord, inviteId: string, sendEmail: boolean): Promise<Result<{ link: string; email: string }>> {
        const { token, hash } = makeInviteToken();
        const r = await this.people.renewInvitation(inviteId, hash);
        if (!r.ok) return fail(r.reason, r.reason === "not_found" ? NOT_FOUND_COPY : accessMessage(r.reason));
        if (sendEmail) {
            await this.notifications.emailAddress(this.sender(user, company), r.data.email, {
                title: `${user.fullName ?? user.email} invited you to ${company.name} on Hourswise`,
                body: "Here's a fresh invite link. It works for 7 days.",
                actionLabel: "Accept invite",
                link: `/invite/${token}`,
                reason: `${user.fullName ?? user.email} at ${company.name} invited you`,
            });
        }
        return ok({ link: this.link(token), email: r.data.email });
    }

    async revoke(user: AuthUser, company: CompanyRecord, inviteId: string): Promise<Result<{ email: string }>> {
        const r = await this.people.revokeInvitation(inviteId);
        if (!r.ok) return fail(r.reason, r.reason === "not_found" ? NOT_FOUND_COPY : accessMessage(r.reason));
        await this.history.recordEvent({ companyId: company.id, projectId: null, changedBy: user.id }, "invitation", inviteId, "revoked", r.data.email);
        return ok({ email: r.data.email });
    }

    /* -------------------------------- M03.02 Join requests -------------------------------- */

    async answerRequest(
        user: AuthUser,
        company: CompanyRecord,
        input: { id: string; approve: boolean; role?: WorkspaceRole; projectRoles?: Record<string, "pm" | "member">; reason?: string; email?: string },
    ): Promise<Result<null>> {
        const role = workspaceRole.safeParse(input.role ?? "member");
        const roles = projectRoles.safeParse(input.projectRoles ?? {});
        if (!role.success || !roles.success) return fail("invalid", "Pick a role.");
        const reason = (input.reason ?? "").trim().slice(0, 500) || null;
        const r = await this.people.answerJoinRequest(input.id, input.approve, role.data, roles.data, reason);
        if (!r.ok) {
            if (r.reason === "answered") {
                const by = (r.data?.by as string | undefined) ?? "Another Admin";
                return fail("answered", `${by} already ${r.data?.status === "declined" ? "declined" : "answered"} this request.`);
            }
            return failFrom(r);
        }
        await this.history.recordEvent(
            { companyId: company.id, projectId: null, changedBy: user.id },
            "member",
            r.data.user_id,
            input.approve ? "join_approved" : "join_declined",
            input.approve ? role.data : reason,
        );
        if (!input.approve && input.email) {
            await this.notifications.emailAddress(this.sender(user, company), input.email, {
                title: `Your request to join ${company.name} was declined`,
                body: reason ? `${user.fullName ?? "An Admin"} wrote: "${reason}"` : "You can set up your own workspace instead.",
                actionLabel: "Open Hourswise",
                link: "/welcome",
                reason: `you asked to join ${company.name}`,
            });
        }
        return ok(null);
    }

    /* ------------------------- M03.07 Change role, deactivate, remove, leave ------------------------- */

    async changeRole(user: AuthUser, company: CompanyRecord, userId: string, role: unknown): Promise<Result<null>> {
        const parsed = workspaceRole.safeParse(role);
        if (!parsed.success) return fail("invalid_role", accessMessage("invalid_role"));
        const r = await this.people.setRole(company.id, userId, parsed.data);
        if (!r.ok) return failFrom(r);
        await this.history.recordPatch(
            { companyId: company.id, projectId: null, changedBy: user.id },
            "member",
            userId,
            { role: r.data.from },
            { role: parsed.data },
        );
        if (r.data.from !== parsed.data && userId !== user.id) {
            await this.notifications.notify(this.sender(user, company), {
                type: "role_changed",
                recipients: [userId],
                title: `You're now ${ROLE_LABELS[parsed.data]} in ${company.name}`,
                link: "/home",
                reason: "your role changed",
                inApp: true,
                email: false,
            });
        }
        return ok(null);
    }

    async setActive(user: AuthUser, company: CompanyRecord, userId: string, active: boolean): Promise<Result<null>> {
        const r = await this.people.setActive(company.id, userId, active);
        if (!r.ok) return failFrom(r);
        await this.history.recordPatch(
            { companyId: company.id, projectId: null, changedBy: user.id },
            "member",
            userId,
            { status: active ? "deactivated" : "active" },
            { status: active ? "active" : "deactivated" },
        );
        return ok(null);
    }

    /** What a person leaves behind (M03.07): projects, open tasks and actions, and who on each project could take them. */
    async footprint(companyId: string, userId: string) {
        const rows = await this.people.footprint(companyId, userId);
        return Promise.all(
            rows.map(async (r) => {
                if (!r.openTasks && !r.openActions) return { ...r, owners: [] as { userId: string; name: string }[] };
                const team = await this.people.team(r.projectId).catch(() => null);
                const owners = (team?.members ?? [])
                    .filter((m) => m.role !== "client" && m.active && m.userId !== userId)
                    .map((m) => ({ userId: m.userId, name: m.name ?? m.email }));
                return { ...r, owners };
            }),
        );
    }

    /** Remove (Admin) or leave (the person): a new PM is required for each project they lead alone. */
    async remove(
        user: AuthUser,
        company: CompanyRecord,
        userId: string,
        newPms: Record<string, string>,
        newOwners: Record<string, string> = {},
    ): Promise<Result<{ newPms: number; tasksMoved: number; tasksUnassigned: number }>> {
        const ids = (o: Record<string, string>) =>
            Object.fromEntries(Object.entries(o ?? {}).filter(([k, v]) => /^[0-9a-f-]{36}$/i.test(k) && /^[0-9a-f-]{36}$/i.test(v)));
        const clean = ids(newPms);
        const r = await this.people.remove(company.id, userId, clean, ids(newOwners));
        if (!r.ok) {
            if (r.reason === "needs_pm") {
                const names = ((r.data?.projects as { name: string }[] | undefined) ?? []).map((p) => p.name);
                return fail("needs_pm", `Pick a new PM for ${names.join(", ")}.`);
            }
            return failFrom(r);
        }
        await this.history.recordPatch(
            { companyId: company.id, projectId: null, changedBy: user.id },
            "member",
            userId,
            { status: "active" },
            { status: userId === user.id ? "left" : "removed" },
        );
        return ok({ newPms: r.data.new_pms, tasksMoved: r.data.tasks_moved ?? 0, tasksUnassigned: r.data.tasks_unassigned ?? 0 });
    }

    touch(companyId: string) {
        return this.people.touch(companyId);
    }

    isPm(companyId: string) {
        return this.people.isPm(companyId);
    }

    /* --------------------------------- M03.06 Project team --------------------------------- */

    team(projectId: string): Promise<Team | null> {
        return this.people.team(projectId);
    }

    async addToProject(
        user: AuthUser,
        company: CompanyRecord,
        project: { id: string; name: string },
        userId: string,
        role: "pm" | "member" | "client",
    ): Promise<Result<null>> {
        const r = await this.people.addToProject(project.id, userId, role);
        if (!r.ok) return failFrom(r);
        await this.history.recordEvent({ companyId: company.id, projectId: project.id, changedBy: user.id }, "project_member", userId, "created", role);
        if (userId !== user.id) {
            await this.notifications.notify(this.sender(user, company), {
                type: "added_to_project",
                recipients: [userId],
                projectId: project.id,
                title: `${user.fullName ?? user.email} added you to ${project.name}`,
                body: role === "pm" ? "You're a PM on this project." : null,
                link: `/projects/${project.id}`,
                reason: "you were added to a project",
                inApp: true,
                email: role !== "client",
            });
        }
        return ok(null);
    }

    async setProjectRole(user: AuthUser, company: CompanyRecord, projectId: string, userId: string, role: "pm" | "member"): Promise<Result<null>> {
        const r = await this.people.setProjectRole(projectId, userId, role);
        if (!r.ok) return failFrom(r);
        await this.history.recordPatch({ companyId: company.id, projectId, changedBy: user.id }, "project_member", userId, { role: r.data.from }, { role });
        return ok(null);
    }

    /** The PM lets a Team Member edit the plan, or takes it back (Team page). */
    async setPlanEditor(user: AuthUser, company: CompanyRecord, projectId: string, userId: string, allowed: boolean): Promise<Result<null>> {
        const r = await this.people.setPlanEditor(projectId, userId, allowed);
        if (!r.ok && r.reason === "not_member")
            return fail("not_member", "Only Team Members on this project can be given that permission. PMs edit the plan already.");
        if (!r.ok) return failFrom(r);
        await this.history.recordPatch(
            { companyId: company.id, projectId, changedBy: user.id },
            "project_member",
            userId,
            { canEditPlan: !allowed },
            { canEditPlan: allowed },
        );
        return ok(null);
    }

    async removeFromProject(user: AuthUser, company: CompanyRecord, projectId: string, userId: string): Promise<Result<null>> {
        const r = await this.people.removeFromProject(projectId, userId);
        if (!r.ok) return failFrom(r);
        await this.history.recordEvent({ companyId: company.id, projectId, changedBy: user.id }, "project_member", userId, "deleted", r.data.role);
        return ok(null);
    }

    /* ------------------------------- Client people (M03.04, M03.05) ------------------------------- */

    async setClientPerson(
        user: AuthUser,
        company: CompanyRecord,
        membershipId: string,
        change: { role?: ClientRole; approver?: boolean },
    ): Promise<Result<null>> {
        const r = await this.clients.setPerson(membershipId, change.role ?? null, change.approver ?? null);
        if (!r.ok) return failFrom(r);
        await this.history.recordPatch(
            { companyId: company.id, projectId: null, changedBy: user.id },
            "client_user",
            r.data.user_id,
            { role: r.data.from_role, approver: r.data.from_approver },
            { role: change.role ?? r.data.from_role, approver: change.approver ?? r.data.from_approver },
        );
        return ok(null);
    }

    async removeClientPerson(user: AuthUser, company: CompanyRecord, membershipId: string): Promise<Result<null>> {
        const r = await this.clients.removePerson(membershipId);
        if (!r.ok) return failFrom(r);
        await this.history.recordEvent({ companyId: company.id, projectId: null, changedBy: user.id }, "client_user", r.data.user_id, "deleted", membershipId);
        return ok(null);
    }
}
