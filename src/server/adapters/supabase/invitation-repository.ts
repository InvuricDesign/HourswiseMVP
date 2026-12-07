import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { Invitation, InvitationOutcome, JoinRequest } from "@/server/domain/invitation";
import type { InvitationRepository, JoinRequestRepository } from "@/server/ports";
import { GENERIC_ERROR, type Result, fail, ok } from "@/server/result";

const NOT_FOUND: Invitation = {
    status: "not_found",
    kind: "internal",
    email: "",
    role: null,
    clientRole: null,
    workspaceId: null,
    workspaceName: null,
    workspaceLogo: null,
    clientOrgName: null,
    inviterName: null,
    projects: [],
    hasAccount: false,
};

export class SupabaseInvitationRepository implements InvitationRepository {
    constructor(private readonly db: SupabaseClient) {}

    async preview(token: string): Promise<Invitation> {
        const { data, error } = await this.db.rpc("invitation_preview", { p_token: token });
        if (error || !data) return NOT_FOUND;
        const r = data as Record<string, unknown>;
        return {
            status: r.status as Invitation["status"],
            kind: (r.kind as Invitation["kind"]) ?? "internal",
            email: (r.email as string) ?? "",
            role: (r.role as Invitation["role"]) ?? null,
            clientRole: (r.client_role as Invitation["clientRole"]) ?? null,
            workspaceId: (r.workspace_id as string) ?? null,
            workspaceName: (r.workspace_name as string) ?? null,
            workspaceLogo: (r.workspace_logo as string) ?? null,
            clientOrgName: (r.client_org_name as string) ?? null,
            inviterName: (r.inviter_name as string) ?? null,
            projects: (r.projects as string[]) ?? [],
            hasAccount: Boolean(r.has_account),
        };
    }

    async confirmInvitedEmail(token: string): Promise<boolean> {
        const { data, error } = await this.db.rpc("confirm_invited_email", { p_token: token });
        return !error && data === true;
    }

    async accept(token: string): Promise<InvitationOutcome> {
        const { data, error } = await this.db.rpc("accept_invitation", { p_token: token });
        if (error || !data) return { ok: false, reason: "error" };
        const r = data as { ok: boolean; reason?: string; kind?: "internal" | "client"; company_id?: string; already?: boolean };
        return r.ok
            ? { ok: true, kind: r.kind ?? "internal", companyId: r.company_id ?? "", already: Boolean(r.already) }
            : { ok: false, reason: r.reason ?? "error" };
    }

    async respond(token: string, action: "decline" | "ask_again") {
        const { data, error } = await this.db.rpc("respond_to_invitation", { p_token: token, p_action: action });
        if (error || !data) return { ok: false, reason: "error" };
        return data as { ok: boolean; reason?: string };
    }
}

export class SupabaseJoinRequestRepository implements JoinRequestRepository {
    constructor(private readonly db: SupabaseClient) {}

    async request(companyId: string): Promise<Result<{ id: string; already: boolean }>> {
        const { data, error } = await this.db.rpc("request_to_join", { p_company: companyId });
        if (error || !data) return fail("request_failed", GENERIC_ERROR);
        const r = data as { ok: boolean; reason?: string; id?: string; already?: boolean };
        if (!r.ok) {
            if (r.reason === "already_member") return fail("already_member", "You're already part of this workspace.");
            if (r.reason === "not_verified") return fail("not_verified", "Verify your email first.");
            return fail("request_failed", "We couldn't send your request. Try again.");
        }
        return ok({ id: r.id ?? "", already: Boolean(r.already) });
    }

    async cancel(id: string): Promise<boolean> {
        const { data, error } = await this.db.rpc("cancel_join_request", { p_id: id });
        return !error && data === true;
    }

    async mine(): Promise<JoinRequest[]> {
        const { data, error } = await this.db.rpc("my_join_requests");
        if (error || !data) return [];
        type Row = {
            id: string;
            company_id: string;
            company_name: string;
            status: JoinRequest["status"];
            created_at: string;
            expires_at: string;
            decided_at: string | null;
            admins: string[];
            decline_reason: string | null;
        };
        return (data as Row[]).map((r) => ({
            id: r.id,
            companyId: r.company_id,
            companyName: r.company_name,
            status: r.status,
            createdAt: r.created_at,
            expiresAt: r.expires_at,
            decidedAt: r.decided_at,
            admins: r.admins ?? [],
            declineReason: r.decline_reason ?? null,
        }));
    }
}
