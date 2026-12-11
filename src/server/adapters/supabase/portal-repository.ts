import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { PortalAction, PortalMe, PortalPerson, PortalProject, PortalProjectCard, PortalRepository } from "@/server/ports";
import { GENERIC_ERROR, type Result, fail, ok } from "@/server/result";

/** What the portal functions answer when they refuse, in words for the client. */
const REASONS: Record<string, string> = {
    not_found: "We couldn't find that. It may have been withdrawn, or you no longer have access.",
    answered: "This was already answered. Ask the team if something changed.",
    invalid: "Something in the answer isn't right. Check it and try again.",
    reason_needed: "Say why you are rejecting it.",
    not_approver: "Only someone with Approver can approve this.",
    nothing_shared: "Upload a file or paste a link first.",
    bad_link: "Use a full web address, starting with https://",
    not_executive: "Only a Client Executive can give this to someone else.",
    no_access: "That person can't see this project.",
    title_needed: "Say what you'd like to change.",
    dates: "The end date is before the start date.",
    backup_not_approver: "Pick a colleague who is also an Approver.",
    note_needed: "Write a short note first.",
};

type Answer = { ok: boolean; reason?: string } & Record<string, unknown>;

const answer = <T>(data: unknown, error: unknown, pick: (a: Answer) => T): Result<T> => {
    const a = data as Answer | null;
    if (error || !a) return fail("failed", GENERIC_ERROR);
    if (!a.ok) return fail(a.reason ?? "failed", REASONS[a.reason ?? ""] ?? GENERIC_ERROR);
    return ok(pick(a));
};

/** The client portal (Spec D M14). Everything goes through the portal_* database functions, which check access. */
export class SupabasePortalRepository implements PortalRepository {
    constructor(private readonly db: SupabaseClient) {}

    async projects(companyId: string) {
        const { data } = await this.db.rpc("portal_projects", { p_company: companyId });
        return (data as PortalProjectCard[] | null) ?? [];
    }

    async actions(companyId: string, projectId: string | null = null, as: string | null = null) {
        const { data } = await this.db.rpc("portal_actions", { p_company: companyId, p_project: projectId, p_as: as });
        return (data as PortalAction[] | null) ?? [];
    }

    async project(projectId: string, as: string | null = null) {
        const { data } = await this.db.rpc("portal_project", { p_project: projectId, p_as: as });
        return (data as PortalProject | null) ?? null;
    }

    async updates(projectId: string, as: string | null = null) {
        const { data } = await this.db.rpc("portal_updates", { p_project: projectId, p_as: as });
        return (data as { kind: string; text: string; at: string }[] | null) ?? [];
    }

    async people(projectId: string) {
        const { data } = await this.db.rpc("portal_people", { p_project: projectId });
        return (data as PortalPerson[] | null) ?? [];
    }

    async me(companyId: string) {
        const { data } = await this.db.rpc("portal_me", { p_company: companyId });
        return (data as PortalMe | null) ?? null;
    }

    async respond(actionId: string, response: "approved" | "acknowledged" | "rejected", reason: string | null) {
        const { data, error } = await this.db.rpc("portal_respond", { p_action: actionId, p_response: response, p_reason: reason });
        return answer(data, error, () => null);
    }

    async submit(actionId: string, link: string | null, note: string | null, answers: string[] | null) {
        const { data, error } = await this.db.rpc("portal_submit", { p_action: actionId, p_link: link, p_note: note, p_answers: answers });
        return answer(data, error, (a) => ({ waiting: !!a.waiting }));
    }

    async addUpload(actionId: string, file: { fileName: string; path: string; mimeType: string; sizeBytes: number }) {
        const { data, error } = await this.db.rpc("portal_add_upload", {
            p_action: actionId,
            p_file_name: file.fileName,
            p_path: file.path,
            p_mime: file.mimeType,
            p_size: file.sizeBytes,
        });
        return answer(data, error, (a) => ({ documentId: a.documentId as string }));
    }

    async reassign(actionId: string, to: string) {
        const { data, error } = await this.db.rpc("portal_reassign", { p_action: actionId, p_to: to });
        return answer(data, error, () => null);
    }

    async addNote(actionId: string, note: string) {
        const { data, error } = await this.db.rpc("portal_add_note", { p_action: actionId, p_note: note });
        return answer(data, error, () => null);
    }

    async requestChange(
        projectId: string,
        c: { title: string; why: string | null; urgency: "low" | "normal" | "high"; attachments: { path: string; fileName: string }[] },
    ) {
        const { data, error } = await this.db.rpc("portal_request_change", {
            p_project: projectId,
            p_title: c.title,
            p_why: c.why,
            p_urgency: c.urgency,
            p_attachments: c.attachments,
        });
        return answer(data, error, (a) => ({ id: a.id as string, number: a.number as number }));
    }

    async setAway(companyId: string, away: { from: string; until: string; backup: string } | null) {
        const { data, error } = await this.db.rpc("portal_set_away", {
            p_company: companyId,
            p_from: away?.from ?? null,
            p_until: away?.until ?? null,
            p_backup: away?.backup ?? null,
        });
        return answer(data, error, () => null);
    }

    async documentFile(documentId: string, as: string | null = null) {
        const { data } = await this.db.rpc("portal_document_file", { p_document: documentId, p_as: as });
        const row = (data as { path: string; fileName: string } | null) ?? null;
        return row?.path ? row : null;
    }

    async saveClientStatus(projectId: string, level: string, planned: number | null, actual: number | null) {
        await this.db.rpc("save_client_status", { p_project: projectId, p_level: level, p_planned: planned, p_actual: actual });
    }

    async backups(projectId: string, userIds: string[], on: string) {
        if (!userIds.length) return [];
        const { data } = await this.db.rpc("backup_approvers", { p_project: projectId, p_users: userIds, p_on: on });
        return ((data as { user_id: string; backup_user: string }[] | null) ?? []).map((r) => ({ userId: r.user_id, backup: r.backup_user }));
    }
}
