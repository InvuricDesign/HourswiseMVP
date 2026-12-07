import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { EmailToQueue, NotificationInput, NotificationRecord, NotificationRepository, QueuedEmail } from "@/server/ports";
import { GENERIC_ERROR, type Result, fail, ok } from "@/server/result";

type NotificationRow = {
    id: string;
    user_id: string;
    project_id: string | null;
    type: string;
    title: string;
    body: string | null;
    link: string | null;
    in_app: boolean;
    read_at: string | null;
    created_at: string;
};

type EmailRow = {
    id: string;
    to_email: string;
    to_user_id: string | null;
    notification_id: string | null;
    from_name: string;
    reply_to: string | null;
    subject: string;
    html: string;
    text_body: string;
    group_key: string | null;
    send_after: string;
    status: string;
};

export const toNotification = (r: NotificationRow): NotificationRecord => ({
    id: r.id,
    userId: r.user_id,
    projectId: r.project_id,
    type: r.type,
    title: r.title,
    body: r.body,
    link: r.link,
    inApp: r.in_app,
    readAt: r.read_at,
    createdAt: r.created_at,
});

export const toQueuedEmail = (r: EmailRow): QueuedEmail => ({
    id: r.id,
    toEmail: r.to_email,
    toUserId: r.to_user_id,
    notificationId: r.notification_id,
    fromName: r.from_name,
    replyTo: r.reply_to,
    subject: r.subject,
    html: r.html,
    textBody: r.text_body,
    groupKey: r.group_key,
    sendAfter: r.send_after,
    status: r.status,
});

export class SupabaseNotificationRepository implements NotificationRepository {
    constructor(private readonly db: SupabaseClient) {}

    async create(companyId: string, items: NotificationInput[]): Promise<NotificationRecord[]> {
        if (items.length === 0) return [];
        const payload = items.map((i) => ({
            user_id: i.userId,
            type: i.type,
            title: i.title,
            body: i.body ?? null,
            link: i.link ?? null,
            project_id: i.projectId ?? null,
            in_app: i.inApp ?? true,
        }));
        const { data, error } = await this.db.rpc("create_notifications", { target_company: companyId, items: payload });
        if (error || !data) return [];
        return (data as NotificationRow[]).map(toNotification);
    }

    async recipientEmails(companyId: string, userIds: string[]) {
        if (userIds.length === 0) return [];
        const { data, error } = await this.db.rpc("recipient_emails", { target_company: companyId, user_ids: userIds });
        if (error || !data) return [];
        return (data as { user_id: string; email: string; full_name: string | null }[]).map((r) => ({
            userId: r.user_id,
            email: r.email,
            fullName: r.full_name,
        }));
    }

    async queueEmail(companyId: string | null, email: EmailToQueue): Promise<Result<QueuedEmail>> {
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
            },
        });
        if (error || !data) return fail("email_queue_failed", GENERIC_ERROR);
        return ok(toQueuedEmail(data as EmailRow));
    }

    async markEmail(id: string, status: "sent" | "logged" | "bounced" | "failed", providerId: string | null, error: string | null) {
        await this.db
            .from("email_messages")
            .update({ status, provider_id: providerId, error, sent_at: status === "sent" || status === "logged" ? new Date().toISOString() : null })
            .eq("id", id);
    }

    async inbox(companyId: string, limit: number): Promise<NotificationRecord[]> {
        const { data, error } = await this.db
            .from("notifications")
            .select("id, user_id, project_id, type, title, body, link, in_app, read_at, created_at")
            .eq("company_id", companyId)
            .eq("in_app", true)
            .order("created_at", { ascending: false })
            .limit(limit);
        if (error || !data) return [];
        return (data as NotificationRow[]).map(toNotification);
    }

    async unreadCount(companyId: string): Promise<number> {
        const { count, error } = await this.db
            .from("notifications")
            .select("id", { count: "exact", head: true })
            .eq("company_id", companyId)
            .eq("in_app", true)
            .is("read_at", null);
        return error ? 0 : (count ?? 0);
    }

    async markRead(companyId: string, ids: string[] | "all") {
        let query = this.db.from("notifications").update({ read_at: new Date().toISOString() }).eq("company_id", companyId).is("read_at", null);
        if (ids !== "all") {
            if (ids.length === 0) return;
            query = query.in("id", ids);
        }
        await query;
    }
}
