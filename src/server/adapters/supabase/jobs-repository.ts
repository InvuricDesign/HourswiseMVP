import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { EmailQueue, EmailStatus, EmailToQueue, JobsRepository, QueuedEmail, SystemNotificationEmail } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import { toQueuedEmail } from "./notification-repository";

/** The email queue in the database. Uses the privileged client: only the server ever writes here. */
export class SupabaseEmailQueue implements EmailQueue {
    readonly durable = true;

    constructor(private readonly db: SupabaseClient) {}

    async queue(companyId: string | null, email: EmailToQueue & { createdBy: string | null }): Promise<Result<QueuedEmail>> {
        const { data, error } = await this.db.rpc("queue_email", {
            target_company: companyId,
            message: {
                to_email: email.toEmail,
                to_user_id: email.toUserId ?? null,
                notification_id: email.notificationId ?? null,
                from_name: email.fromName,
                reply_to: email.replyTo ?? null,
                subject: email.subject,
                group_subject: email.groupSubject ?? null,
                html: email.html,
                text_body: email.textBody,
                group_key: email.groupKey ?? null,
                created_by: email.createdBy,
            },
        });
        if (error || !data) return fail("email_queue_failed", "We couldn't send the email. Try again.");
        return ok(toQueuedEmail(data as Parameters<typeof toQueuedEmail>[0]));
    }

    async mark(id: string, status: EmailStatus, providerId: string | null, error: string | null) {
        await this.db
            .from("email_messages")
            .update({ status, provider_id: providerId, error, sent_at: status === "sent" || status === "logged" ? new Date().toISOString() : null })
            .eq("id", id)
            .eq("status", "pending");
    }

    async due(limit: number): Promise<QueuedEmail[]> {
        const { data, error } = await this.db
            .from("email_messages")
            .select("*")
            .eq("status", "pending")
            .lte("send_after", new Date().toISOString())
            .order("send_after", { ascending: true })
            .limit(limit);
        if (error || !data) return [];
        return (data as Parameters<typeof toQueuedEmail>[0][]).map(toQueuedEmail);
    }
}

export class SupabaseJobsRepository implements JobsRepository {
    constructor(private readonly db: SupabaseClient) {}

    async notificationsNeedingEmail(limit: number): Promise<SystemNotificationEmail[]> {
        const { data, error } = await this.db.rpc("notifications_needing_email", { p_limit: limit });
        if (error || !data) return [];
        type Row = {
            id: string;
            company_id: string;
            company_name: string;
            user_id: string;
            email: string;
            title: string;
            body: string | null;
            link: string | null;
            type: string;
        };
        return (data as Row[]).map((r) => ({
            id: r.id,
            companyId: r.company_id,
            companyName: r.company_name,
            userId: r.user_id,
            email: r.email,
            title: r.title,
            body: r.body,
            link: r.link,
            type: r.type,
        }));
    }

    async markNotificationEmailed(id: string) {
        await this.db.rpc("mark_notification_emailed", { p_id: id });
    }

    async purgeDeletedWorkspaces(): Promise<number> {
        const { data, error } = await this.db.rpc("purge_deleted_workspaces");
        if (error || !Array.isArray(data)) return 0;
        // Files are kept per workspace folder in each bucket; remove them too.
        for (const companyId of data as string[]) {
            for (const bucket of ["project-documents", "workspace-logos", "workspace-exports"]) {
                const files = await this.listAll(bucket, companyId);
                for (let i = 0; i < files.length; i += 100) await this.db.storage.from(bucket).remove(files.slice(i, i + 100));
            }
        }
        return data.length;
    }

    async purgeOldDrafts(): Promise<number> {
        const { data, error } = await this.db.rpc("purge_old_setup_drafts");
        if (error || !Array.isArray(data)) return 0;
        for (const d of data as { company_id: string; draft_id: string }[]) {
            const files = await this.listAll("project-documents", `${d.company_id}/drafts/${d.draft_id}`);
            // Only drafts never created reach here: Create removes the draft row and the files stay with the project.
            if (files.length) await this.db.storage.from("project-documents").remove(files);
        }
        return data.length;
    }

    async purgeDeletedDocuments(): Promise<number> {
        const { data, error } = await this.db.rpc("purge_deleted_documents");
        if (error || !Array.isArray(data)) return 0;
        const paths = (data as { storage_path: string }[]).map((r) => r.storage_path);
        for (let i = 0; i < paths.length; i += 100) await this.db.storage.from("project-documents").remove(paths.slice(i, i + 100));
        return paths.length;
    }

    async purgeDeletedProjects(): Promise<number> {
        const { data, error } = await this.db.rpc("purge_deleted_projects");
        if (error || !Array.isArray(data)) return 0;
        const paths = (data as { storage_path: string }[]).map((r) => r.storage_path);
        for (let i = 0; i < paths.length; i += 100) await this.db.storage.from("project-documents").remove(paths.slice(i, i + 100));
        return paths.length;
    }

    async purgeOldAssistantMessages(): Promise<number> {
        const { data, error } = await this.db.rpc("purge_old_assistant_messages");
        return error || typeof data !== "number" ? 0 : data;
    }

    /** Every file under a folder, walking sub folders. */
    private async listAll(bucket: string, prefix: string): Promise<string[]> {
        const out: string[] = [];
        const { data } = await this.db.storage.from(bucket).list(prefix, { limit: 1000 });
        for (const entry of data ?? []) {
            const path = `${prefix}/${entry.name}`;
            if (entry.id) out.push(path);
            else out.push(...(await this.listAll(bucket, path)));
        }
        return out;
    }

    async purgeUnverifiedAccounts(): Promise<number> {
        const { data, error } = await this.db.rpc("purge_unverified_accounts");
        return error ? 0 : Number(data) || 0;
    }
}
