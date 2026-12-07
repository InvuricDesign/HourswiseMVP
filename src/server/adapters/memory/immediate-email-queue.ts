import { randomUUID } from "node:crypto";
import type { EmailQueue, EmailToQueue, QueuedEmail } from "@/server/ports";
import { type Result, ok } from "@/server/result";

/**
 * Used when the server has no service role key (local development): every email goes out at once,
 * without grouping, and nothing is stored. Delivery status is only in the server log.
 */
export class ImmediateEmailQueue implements EmailQueue {
    readonly durable = false;

    async queue(_companyId: string | null, email: EmailToQueue & { createdBy: string | null }): Promise<Result<QueuedEmail>> {
        return ok({ ...email, id: randomUUID(), sendAfter: new Date(0).toISOString(), status: "pending" });
    }

    async mark() {}

    async due() {
        return [];
    }
}
