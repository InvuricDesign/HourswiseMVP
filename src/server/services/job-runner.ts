import type { EmailSender, JobsRepository } from "@/server/ports";
import { deliverEmail } from "@/server/services/notification-service";

export type JobReport = { job: string; ran: boolean; detail: string };

/**
 * Scheduled jobs (Product Definition 11). Today: send grouped emails whose 15 minute window
 * has closed. Later modules add check-in reminders, overdue client actions and digests here.
 */
export class JobRunner {
    constructor(
        private readonly jobs: JobsRepository | null,
        private readonly sender: EmailSender,
        private readonly now: () => number = Date.now,
    ) {}

    async runAll(): Promise<JobReport[]> {
        return [await this.sendDueEmails()];
    }

    async sendDueEmails(): Promise<JobReport> {
        const jobs = this.jobs;
        if (!jobs) return { job: "send_due_emails", ran: false, detail: "Skipped: SUPABASE_SERVICE_ROLE_KEY is not set." };
        const due = await jobs.dueEmails(50);
        const counts = { sent: 0, logged: 0, failed: 0, waiting: 0 };
        for (const email of due) {
            // The sender name is the workspace name, stored on the email itself.
            const outcome = await deliverEmail(this.sender, email, email.fromName, (...a) => jobs.markEmail(...a), this.now);
            counts[outcome]++;
        }
        return { job: "send_due_emails", ran: true, detail: `${due.length} due: ${counts.sent} sent, ${counts.logged} logged, ${counts.failed} failed.` };
    }
}
