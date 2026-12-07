import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { JobsRepository, QueuedEmail } from "@/server/ports";
import { toQueuedEmail } from "./notification-repository";

/** Uses the privileged client: only ever called by scheduled jobs. */
export class SupabaseJobsRepository implements JobsRepository {
    constructor(private readonly db: SupabaseClient) {}

    async dueEmails(limit: number): Promise<QueuedEmail[]> {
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

    async markEmail(id: string, status: "sent" | "logged" | "bounced" | "failed", providerId: string | null, error: string | null) {
        await this.db
            .from("email_messages")
            .update({ status, provider_id: providerId, error, sent_at: status === "sent" || status === "logged" ? new Date().toISOString() : null })
            .eq("id", id)
            .eq("status", "pending");
    }
}
