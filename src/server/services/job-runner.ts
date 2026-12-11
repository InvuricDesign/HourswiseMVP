import type { EmailQueue, EmailSender, JobsRepository } from "@/server/ports";
import { renderEmailSection } from "@/server/services/email-template";
import { deliverEmail } from "@/server/services/notification-service";

export type JobReport = { job: string; ran: boolean; detail: string };

const SKIPPED = "Skipped: SUPABASE_SERVICE_ROLE_KEY is not set.";

/**
 * Scheduled jobs (Product Definition 11):
 * 1. Send grouped emails whose 15 minute window has closed.
 * 2. Email system notifications that asked for it (join requests, requests for a new invite).
 * 3. Remove accounts never verified within 7 days (Spec A, M01.02).
 * 4. Check-ins: send at each person's time, remind, mark missed, end of day summaries (Spec C M08).
 * 5. Digests: each audience's digest at its time in each person's zone (Spec D M13.02).
 */
export class JobRunner {
    constructor(
        private readonly jobs: JobsRepository | null,
        private readonly queue: EmailQueue,
        private readonly sender: EmailSender,
        private readonly siteUrl: string,
        private readonly now: () => number = Date.now,
        /** Check-ins (Spec C M08): send, remind, mark missed, end of day summaries. */
        private readonly checkIns: { runAll(): Promise<JobReport[]> } | null = null,
        /** Digests (Spec D M13.02): each audience's digest at its time in each person's zone. */
        private readonly digests: { run(): Promise<JobReport> } | null = null,
    ) {}

    async runAll(): Promise<JobReport[]> {
        // System notification emails first, so they can go out in this same run.
        const systemEmails = await this.emailSystemNotifications();
        // Check-ins queue their emails first, so they go out in this same run.
        const checkIns = this.checkIns
            ? await this.checkIns.runAll().catch((e) => [{ job: "check_ins", ran: false, detail: `Failed: ${e instanceof Error ? e.message : "unknown"}` }])
            : [];
        // Digests queue their emails before the send step, so they go out in this same run.
        const digests = this.digests
            ? await this.digests.run().catch((e) => ({ job: "send_digests", ran: false, detail: `Failed: ${e instanceof Error ? e.message : "unknown"}` }))
            : null;
        return [
            systemEmails,
            ...checkIns,
            ...(digests ? [digests] : []),
            await this.sendDueEmails(),
            await this.purgeUnverified(),
            await this.purgeDeletedWorkspaces(),
            await this.purgeOldDrafts(),
            await this.purgeDeletedDocuments(),
            await this.purgeDeletedProjects(),
            await this.purgeOldAssistantMessages(),
        ];
    }

    async sendDueEmails(): Promise<JobReport> {
        if (!this.queue.durable) return { job: "send_due_emails", ran: false, detail: SKIPPED };
        const due = await this.queue.due(50);
        const counts = { sent: 0, logged: 0, failed: 0, waiting: 0 };
        for (const email of due) {
            // The sender name is the workspace name, stored on the email itself.
            counts[await deliverEmail(this.sender, email, email.fromName, (...a) => this.queue.mark(...a), this.now)]++;
        }
        return { job: "send_due_emails", ran: true, detail: `${due.length} due: ${counts.sent} sent, ${counts.logged} logged, ${counts.failed} failed.` };
    }

    async emailSystemNotifications(): Promise<JobReport> {
        const jobs = this.jobs;
        if (!jobs || !this.queue.durable) return { job: "email_system_notifications", ran: false, detail: SKIPPED };
        const pending = await jobs.notificationsNeedingEmail(50);
        for (const n of pending) {
            const section = renderEmailSection({
                workspaceName: n.companyName,
                title: n.title,
                body: n.body,
                actionUrl: `${this.siteUrl.replace(/\/$/, "")}${n.link ?? "/home"}`,
                reason: n.type === "join_request" ? `you're an Admin of ${n.companyName}` : `you invited this person to ${n.companyName}`,
            });
            const queued = await this.queue.queue(n.companyId, {
                toEmail: n.email,
                toUserId: n.userId,
                notificationId: n.id,
                fromName: n.companyName,
                replyTo: null,
                subject: n.title,
                html: section.html,
                textBody: section.text,
                createdBy: null,
            });
            if (queued.ok) await jobs.markNotificationEmailed(n.id);
        }
        return { job: "email_system_notifications", ran: true, detail: `${pending.length} queued.` };
    }

    /** M02.07.S2: 30 days after deletion everything is removed permanently, files included. */
    async purgeDeletedWorkspaces(): Promise<JobReport> {
        if (!this.jobs) return { job: "purge_deleted_workspaces", ran: false, detail: SKIPPED };
        const removed = await this.jobs.purgeDeletedWorkspaces();
        return { job: "purge_deleted_workspaces", ran: true, detail: `${removed} removed.` };
    }

    /** M05.04: project drafts are kept 30 days, then removed with their files. */
    async purgeOldDrafts(): Promise<JobReport> {
        if (!this.jobs) return { job: "purge_old_drafts", ran: false, detail: SKIPPED };
        const removed = await this.jobs.purgeOldDrafts();
        return { job: "purge_old_drafts", ran: true, detail: `${removed} removed.` };
    }

    /** M06.02: deleted documents can be restored for 30 days, then they go with their files. */
    async purgeDeletedDocuments(): Promise<JobReport> {
        if (!this.jobs) return { job: "purge_deleted_documents", ran: false, detail: SKIPPED };
        const removed = await this.jobs.purgeDeletedDocuments();
        return { job: "purge_deleted_documents", ran: true, detail: `${removed} files removed.` };
    }

    /** Spec B M05.10: deleted projects go for good after 30 days, files included. */
    async purgeDeletedProjects(): Promise<JobReport> {
        if (!this.jobs) return { job: "purge_deleted_projects", ran: false, detail: SKIPPED };
        const removed = await this.jobs.purgeDeletedProjects();
        return { job: "purge_deleted_projects", ran: true, detail: `${removed} files removed.` };
    }

    /** Spec B M05.07: assistant history is kept 30 days. */
    async purgeOldAssistantMessages(): Promise<JobReport> {
        if (!this.jobs) return { job: "purge_old_assistant_messages", ran: false, detail: SKIPPED };
        const removed = await this.jobs.purgeOldAssistantMessages();
        return { job: "purge_old_assistant_messages", ran: true, detail: `${removed} removed.` };
    }

    async purgeUnverified(): Promise<JobReport> {
        if (!this.jobs) return { job: "purge_unverified_accounts", ran: false, detail: SKIPPED };
        const removed = await this.jobs.purgeUnverifiedAccounts();
        return { job: "purge_unverified_accounts", ran: true, detail: `${removed} removed.` };
    }
}
