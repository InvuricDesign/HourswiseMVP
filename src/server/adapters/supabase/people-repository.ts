import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { ClientInvite, ClientOrg, ClientPerson, ClientRole, Directory, EmailState, Team, WorkspaceRole } from "@/server/domain/people";
import type { AccessOutcome, ClientInput, ClientRepository, PeopleRepository, SendInvitationInput } from "@/server/ports";
import { GENERIC_ERROR, type Result, fail, ok } from "@/server/result";
import { MAX_LOGO_BYTES } from "./workspace-files";

type Json = Record<string, unknown>;
const LOGO_BUCKET = "workspace-logos";
const LOGO_TYPES: ReadonlyMap<string, string> = new Map([
    ["image/png", "png"],
    ["image/jpeg", "jpg"],
    ["image/svg+xml", "svg"],
]);

/** Every M03 change is a database function that answers { ok, reason, ... }; this turns that into an AccessOutcome. */
async function call<T = Json>(db: SupabaseClient, fn: string, args: Json): Promise<AccessOutcome<T>> {
    const { data, error } = await db.rpc(fn, args);
    if (error) {
        // The table's own one PM rule raises rather than answers.
        if (/last_pm/.test(error.message)) return { ok: false, reason: "last_pm" };
        return { ok: false, reason: "error" };
    }
    const r = (data ?? {}) as Json & { ok?: boolean; reason?: string };
    return r.ok ? { ok: true, data: r as T } : { ok: false, reason: r.reason ?? "error", data: r };
}

const arr = <T>(v: unknown, map: (x: Json) => T): T[] => (Array.isArray(v) ? (v as Json[]).map(map) : []);
const str = (v: unknown) => (typeof v === "string" ? v : null);

/** People, invitations, join requests and project teams (Spec A, M03) over the database functions. */
export class SupabasePeopleRepository implements PeopleRepository {
    constructor(private readonly db: SupabaseClient) {}

    async directory(companyId: string): Promise<Directory | null> {
        const { data, error } = await this.db.rpc("workspace_people", { p_company: companyId });
        if (error || !data) return null;
        const d = data as Json;
        return {
            members: arr(d.members, (m) => ({
                userId: m.user_id as string,
                name: str(m.name),
                email: m.email as string,
                role: m.role as WorkspaceRole,
                status: m.status as "active" | "deactivated",
                lastActiveAt: str(m.last_active_at),
                joinedAt: m.joined_at as string,
                projects: arr(m.projects, (p) => ({ id: p.id as string, name: p.name as string, role: p.role as "pm" | "member" | "client" })),
            })),
            invites: arr(d.invites, (i) => ({
                id: i.id as string,
                email: i.email as string,
                name: str(i.name),
                role: (i.role as WorkspaceRole) ?? null,
                status: i.status as "sent" | "expired",
                expiresAt: i.expires_at as string,
                createdAt: i.created_at as string,
                invitedBy: str(i.invited_by),
                mine: Boolean(i.mine),
                projects: arr(i.projects, (p) => ({ id: p.id as string, name: p.name as string, role: str(p.role) })),
            })),
            requests: arr(d.requests, (r) => ({
                id: r.id as string,
                userId: r.user_id as string,
                name: str(r.name),
                email: r.email as string,
                status: r.status as Directory["requests"][number]["status"],
                createdAt: r.created_at as string,
                decidedAt: str(r.decided_at),
                decidedBy: str(r.decided_by),
            })),
        };
    }

    async emailStates(companyId: string, emails: string[]) {
        const out = new Map<string, { state: EmailState; detail: string | null }>();
        if (emails.length === 0) return out;
        const { data } = await this.db.rpc("invite_email_check", { p_company: companyId, p_emails: emails });
        for (const row of (data ?? []) as { email: string; state: EmailState; detail: string | null }[])
            out.set(row.email, { state: row.state, detail: row.detail });
        return out;
    }

    sendInvitation(i: SendInvitationInput) {
        return call<{ outcome: "invited" | "already_member"; id?: string; added_to_projects?: number }>(this.db, "send_invitation", {
            p_company: i.companyId,
            p_kind: i.kind,
            p_email: i.email,
            p_role: i.role,
            p_client_org: i.clientOrgId,
            p_client_role: i.clientRole,
            p_approver: i.approver,
            p_project_roles: i.projectRoles,
            p_name: i.name,
            p_note: i.note,
            p_token_hash: i.tokenHash,
        });
    }

    renewInvitation(id: string, tokenHash: string) {
        return call<{ email: string; kind: string }>(this.db, "renew_invitation", { p_id: id, p_token_hash: tokenHash });
    }

    revokeInvitation(id: string) {
        return call<{ email: string }>(this.db, "revoke_invitation", { p_id: id });
    }

    answerJoinRequest(id: string, approve: boolean, role: WorkspaceRole, projectRoles: Record<string, "pm" | "member">, reason: string | null) {
        return call<{ user_id: string }>(this.db, "answer_join_request", {
            p_id: id,
            p_approve: approve,
            p_role: role,
            p_project_roles: projectRoles,
            p_reason: reason,
        });
    }

    setRole(companyId: string, userId: string, role: WorkspaceRole) {
        return call<{ from: string; to: string }>(this.db, "set_member_role", { p_company: companyId, p_user: userId, p_role: role });
    }

    setActive(companyId: string, userId: string, active: boolean) {
        return call(this.db, "set_member_active", { p_company: companyId, p_user: userId, p_active: active });
    }

    async footprint(companyId: string, userId: string) {
        const { data } = await this.db.rpc("member_footprint", { p_company: companyId, p_user: userId });
        return (
            (data ?? []) as { project_id: string; project_name: string; project_role: string; only_pm: boolean; open_tasks: number; open_actions: number }[]
        ).map((r) => ({
            projectId: r.project_id,
            projectName: r.project_name,
            role: r.project_role,
            onlyPm: r.only_pm,
            openTasks: Number(r.open_tasks) || 0,
            openActions: Number(r.open_actions) || 0,
        }));
    }

    remove(companyId: string, userId: string, newPms: Record<string, string>, newOwners: Record<string, string> = {}) {
        return call<{ new_pms: number; tasks_moved: number; tasks_unassigned: number }>(this.db, "remove_member", {
            p_company: companyId,
            p_user: userId,
            p_new_pms: newPms,
            p_new_owners: newOwners,
        });
    }

    async touch(companyId: string) {
        await this.db.rpc("touch_membership", { p_company: companyId });
    }

    async isPm(companyId: string) {
        const { data } = await this.db.rpc("is_pm_in", { target_company: companyId });
        return data === true;
    }

    async team(projectId: string): Promise<Team | null> {
        const { data, error } = await this.db.rpc("project_team", { p_project: projectId });
        if (error || !data) return null;
        const d = data as Json;
        return {
            canManage: Boolean(d.can_manage),
            members: arr(d.members, (m) => ({
                userId: m.user_id as string,
                name: str(m.name),
                email: m.email as string,
                role: m.role as "pm" | "member" | "client",
                clientRole: (m.client_role as ClientRole) ?? null,
                approver: Boolean(m.approver),
                membershipId: str(m.membership_id),
                active: Boolean(m.active),
                canEditPlan: Boolean(m.can_edit_plan),
            })),
            candidates: arr(d.candidates, (c) => ({
                userId: c.user_id as string,
                name: c.name as string,
                email: c.email as string,
                kind: c.kind as "internal" | "client",
                role: c.role as string,
                approver: Boolean(c.approver),
            })),
        };
    }

    addToProject(projectId: string, userId: string, role: "pm" | "member" | "client") {
        return call(this.db, "add_project_member", { p_project: projectId, p_user: userId, p_role: role });
    }

    setProjectRole(projectId: string, userId: string, role: "pm" | "member") {
        return call<{ from: string }>(this.db, "set_project_role", { p_project: projectId, p_user: userId, p_role: role });
    }

    setPlanEditor(projectId: string, userId: string, allowed: boolean) {
        return call<null>(this.db, "set_plan_editor", { target_project: projectId, target_user: userId, allowed });
    }

    removeFromProject(projectId: string, userId: string) {
        return call<{ role: string }>(this.db, "remove_project_member", { p_project: projectId, p_user: userId });
    }

    async adminIds(companyId: string) {
        const { data } = await this.db.from("company_members").select("user_id").eq("company_id", companyId).eq("role", "admin").eq("status", "active");
        return ((data ?? []) as { user_id: string }[]).map((r) => r.user_id);
    }
}

type OrgRow = {
    id: string;
    name: string;
    website: string | null;
    domain: string | null;
    logo_path: string | null;
    internal_notes: string | null;
    holidays: { day: string; name: string }[] | null;
    archived_at: string | null;
    projects: { id: string; name: string; status: string }[] | null;
    client_memberships: { status: string }[] | null;
};

/** Client organisations and their people (Spec A, M03.03 to M03.05). */
export class SupabaseClientRepository implements ClientRepository {
    constructor(private readonly db: SupabaseClient) {}

    private toOrg(r: OrgRow): ClientOrg {
        return {
            id: r.id,
            name: r.name,
            website: r.website,
            domain: r.domain,
            logoUrl: r.logo_path ? this.db.storage.from(LOGO_BUCKET).getPublicUrl(r.logo_path).data.publicUrl : null,
            internalNotes: r.internal_notes,
            holidays: Array.isArray(r.holidays) ? r.holidays : [],
            archivedAt: r.archived_at,
            projects: (r.projects ?? []).sort((a, b) => a.name.localeCompare(b.name)),
            peopleCount: (r.client_memberships ?? []).filter((m) => m.status === "active").length,
        };
    }

    // One joined query: organisations with their projects and people counts.
    private select = "id, name, website, domain, logo_path, internal_notes, holidays, archived_at, projects(id, name, status), client_memberships(status)";

    async list(companyId: string): Promise<ClientOrg[]> {
        const { data, error } = await this.db.from("client_organisations").select(this.select).eq("company_id", companyId).order("name");
        if (error || !data) return [];
        return (data as unknown as OrgRow[]).map((r) => this.toOrg(r));
    }

    async get(companyId: string, id: string): Promise<ClientOrg | null> {
        const { data } = await this.db.from("client_organisations").select(this.select).eq("company_id", companyId).eq("id", id).maybeSingle();
        return data ? this.toOrg(data as unknown as OrgRow) : null;
    }

    async create(companyId: string, userId: string, input: ClientInput): Promise<Result<{ id: string }>> {
        const { data, error } = await this.db
            .from("client_organisations")
            .insert({
                company_id: companyId,
                name: input.name,
                website: input.website,
                domain: input.domain,
                internal_notes: input.internalNotes,
                holidays: input.holidays,
                created_by: userId,
            })
            .select("id")
            .single();
        if (error?.code === "23505") return fail("duplicate", "A client with this name already exists.", { name: "A client with this name already exists." });
        if (error?.code === "42501") return fail("not_allowed", "Only Admins and PMs can add clients.");
        if (error || !data) return fail("db_error", GENERIC_ERROR);
        return ok({ id: (data as { id: string }).id });
    }

    async update(id: string, patch: Partial<ClientInput> & { logoPath?: string | null }): Promise<Result<null>> {
        const row: Json = {};
        if (patch.name !== undefined) row.name = patch.name;
        if (patch.website !== undefined) row.website = patch.website;
        if (patch.domain !== undefined) row.domain = patch.domain;
        if (patch.internalNotes !== undefined) row.internal_notes = patch.internalNotes;
        if (patch.holidays !== undefined) row.holidays = patch.holidays;
        if (patch.logoPath !== undefined) row.logo_path = patch.logoPath;
        const { data, error } = await this.db.from("client_organisations").update(row).eq("id", id).select("id");
        if (error?.code === "23505") return fail("duplicate", "A client with this name already exists.", { name: "A client with this name already exists." });
        if (error) return fail("db_error", GENERIC_ERROR);
        if (!data?.length) return fail("not_allowed", "Only Admins and PMs can change clients.");
        return ok(null);
    }

    async people(id: string) {
        const { data, error } = await this.db.rpc("client_people", { p_org: id });
        if (error || !data) return null;
        const d = data as Json;
        return {
            canManage: Boolean(d.can_manage),
            people: arr(d.people, (p): ClientPerson => ({
                membershipId: p.membership_id as string,
                userId: p.user_id as string,
                name: str(p.name),
                email: p.email as string,
                role: p.role as ClientRole,
                approver: Boolean(p.approver),
                joinedAt: p.joined_at as string,
                projects: arr(p.projects, (x) => ({ id: x.id as string, name: x.name as string })),
            })),
            invites: arr(d.invites, (i): ClientInvite => ({
                id: i.id as string,
                email: i.email as string,
                name: str(i.name),
                role: i.role as ClientRole,
                approver: Boolean(i.approver),
                status: i.status as "sent" | "expired",
                createdAt: i.created_at as string,
                mine: Boolean(i.mine),
                canManage: Boolean(i.can_manage),
                projects: arr(i.projects, (x) => ({ id: x.id as string, name: x.name as string })),
            })),
        };
    }

    setPerson(membershipId: string, role: ClientRole | null, approver: boolean | null) {
        return call<{ company_id: string; user_id: string; from_role: string; from_approver: boolean }>(this.db, "set_client_user", {
            p_membership: membershipId,
            p_role: role,
            p_approver: approver,
        });
    }

    removePerson(membershipId: string) {
        return call<{ user_id: string }>(this.db, "remove_client_user", { p_membership: membershipId });
    }

    async setArchived(id: string, archived: boolean) {
        const r = await call<{ projects?: { id: string; name: string }[] }>(this.db, "set_client_archived", { p_org: id, p_archived: archived });
        return r;
    }

    async portalProjects(companyId: string) {
        const { data } = await this.db.rpc("my_portal_projects", { p_company: companyId });
        return ((data ?? []) as { id: string; name: string; status: string; start_date: string | null; end_date: string | null }[]).map((p) => ({
            id: p.id,
            name: p.name,
            status: p.status,
            startDate: p.start_date,
            endDate: p.end_date,
        }));
    }

    async uploadLogo(companyId: string, clientId: string, file: File): Promise<Result<{ path: string; url: string }>> {
        const ext = LOGO_TYPES.get(file.type);
        if (!ext) return fail("unsupported_type", "Use a PNG, JPG or SVG image.");
        if (file.size > MAX_LOGO_BYTES) return fail("too_large", "Use an image of 2 MB or less.");
        if (file.size === 0) return fail("empty_file", "That image is empty.");
        const path = `${companyId}/clients/${clientId}-${Date.now()}.${ext}`;
        const { error } = await this.db.storage.from(LOGO_BUCKET).upload(path, file, { contentType: file.type, upsert: false, cacheControl: "31536000" });
        if (error) return fail("upload_failed", "We couldn't upload the logo. Try again.");
        return ok({ path, url: this.db.storage.from(LOGO_BUCKET).getPublicUrl(path).data.publicUrl });
    }
}
