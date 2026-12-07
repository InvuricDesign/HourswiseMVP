import type { EmailQueue, EmailSender, NotificationRecord, NotificationRepository, QueuedEmail } from "@/server/ports";
import { renderEmailSection, wrapEmail } from "@/server/services/email-template";

/** Who is sending: the workspace and the person whose action caused the notification. */
export type NotificationSender = {
    companyId: string;
    workspaceName: string;
    /** Replies go to the PM (Product Definition 8.2). */
    replyTo: string | null;
    /** The person whose action caused it; null for the system. */
    actorId?: string | null;
};

export type NotificationEvent = {
    type: string;
    recipients: string[];
    projectId?: string | null;
    title: string;
    body?: string | null;
    /** App path of the exact item, such as /projects/123/plan. */
    link: string;
    actionLabel?: string;
    /** Completes "You're receiving this because ...". */
    reason: string;
    /** A second link in the email (app path or full address). */
    secondary?: { label: string; link: string };
    inApp: boolean;
    email: boolean;
    /** Subject when several emails for one project are grouped. */
    groupSubject?: string;
};

export type NotifyOutcome = { notified: number; emailed: number; failed: number };

/**
 * The one notification service (Product Definition 8.2): in app notifications (the bell)
 * and email, with burst grouping and delivery status. Never throws.
 */
export class NotificationService {
    constructor(
        private readonly repo: NotificationRepository,
        private readonly queue: EmailQueue,
        private readonly sender: EmailSender,
        private readonly siteUrl: string,
        private readonly now: () => number = Date.now,
    ) {}

    get emailMode() {
        return this.sender.kind;
    }

    async notify(from: NotificationSender, event: NotificationEvent): Promise<NotifyOutcome> {
        const recipients = [...new Set(event.recipients)];
        if (recipients.length === 0) return { notified: 0, emailed: 0, failed: 0 };

        // Recipients outside the workspace are dropped by the database, never notified.
        const created = await this.repo.create(
            from.companyId,
            recipients.map((userId) => ({
                userId,
                type: event.type,
                title: event.title,
                body: event.body,
                link: event.link,
                projectId: event.projectId,
                inApp: event.inApp,
            })),
        );
        if (!event.email || created.length === 0) return { notified: created.length, emailed: 0, failed: 0 };

        const byUser = new Map<string, NotificationRecord>(created.map((n) => [n.userId, n]));
        const addresses = await this.repo.recipientEmails(from.companyId, [...byUser.keys()]);
        const section = renderEmailSection({
            workspaceName: from.workspaceName,
            title: event.title,
            body: event.body,
            actionLabel: event.actionLabel,
            actionUrl: this.absolute(event.link),
            reason: event.reason,
        });

        let emailed = 0;
        let failed = 0;
        for (const person of addresses) {
            const queued = await this.queue.queue(from.companyId, {
                createdBy: from.actorId ?? null,
                toEmail: person.email,
                toUserId: person.userId,
                notificationId: byUser.get(person.userId)?.id ?? null,
                fromName: from.workspaceName,
                replyTo: from.replyTo,
                subject: event.title,
                groupSubject: event.groupSubject ?? (event.projectId ? `Several updates in ${from.workspaceName}` : null),
                html: section.html,
                textBody: section.text,
                groupKey: event.projectId ? `${person.userId}:${event.projectId}` : null,
            });
            if (!queued.ok) {
                failed++;
                continue;
            }
            const sent = await this.sendIfDue(queued.data, from.workspaceName);
            if (sent === "failed") failed++;
            else emailed++;
        }
        return { notified: created.length, emailed, failed };
    }

    /** An email to an address that may not have an account yet (invitations). */
    async emailAddress(
        from: NotificationSender | { companyId: null; workspaceName: string; replyTo: string | null; actorId?: string | null },
        to: string,
        content: Omit<NotificationEvent, "recipients" | "inApp" | "email" | "type">,
    ) {
        const section = renderEmailSection({
            workspaceName: from.workspaceName,
            title: content.title,
            body: content.body,
            actionLabel: content.actionLabel,
            actionUrl: this.absolute(content.link),
            reason: content.reason,
            secondary: content.secondary ? { label: content.secondary.label, url: this.absolute(content.secondary.link) } : undefined,
        });
        const queued = await this.queue.queue(from.companyId, {
            createdBy: from.actorId ?? null,
            toEmail: to,
            fromName: from.workspaceName,
            replyTo: from.replyTo,
            subject: content.title,
            html: section.html,
            textBody: section.text,
        });
        if (!queued.ok) return "failed" as const;
        return this.sendIfDue(queued.data, from.workspaceName);
    }

    inbox(companyId: string, limit = 30) {
        return this.repo.inbox(companyId, limit);
    }

    unreadCount(companyId: string) {
        return this.repo.unreadCount(companyId);
    }

    markRead(companyId: string, ids: string[] | "all") {
        return this.repo.markRead(companyId, ids);
    }

    /** Sends a queued email now if its time has come; grouped emails still waiting are left for the job. */
    sendIfDue(email: QueuedEmail, workspaceName: string) {
        return deliverEmail(this.sender, email, workspaceName, (...a) => this.queue.mark(...a), this.now);
    }

    private absolute(link: string) {
        if (/^https?:\/\//.test(link)) return link;
        return `${this.siteUrl.replace(/\/$/, "")}${link.startsWith("/") ? "" : "/"}${link}`;
    }
}

export type MarkEmail = (id: string, status: "sent" | "logged" | "bounced" | "failed", providerId: string | null, error: string | null) => Promise<void>;

/** Delivers one queued email and records the outcome, so a failure is never assumed delivered. */
export async function deliverEmail(
    sender: EmailSender,
    email: QueuedEmail,
    workspaceName: string,
    mark: MarkEmail,
    now: () => number = Date.now,
): Promise<"sent" | "logged" | "waiting" | "failed"> {
    if (email.status !== "pending") return "waiting";
    if (new Date(email.sendAfter).getTime() > now()) return "waiting";
    const result = await sender.send({
        to: email.toEmail,
        fromName: email.fromName,
        replyTo: email.replyTo ?? null,
        subject: email.subject,
        html: wrapEmail(workspaceName, email.html),
        text: email.textBody,
    });
    if (!result.ok) {
        await mark(email.id, result.error.code === "rejected" ? "bounced" : "failed", null, result.error.message.slice(0, 500));
        return "failed";
    }
    const status = sender.kind === "log" ? "logged" : "sent";
    await mark(email.id, status, result.data.providerId, null);
    return status;
}
