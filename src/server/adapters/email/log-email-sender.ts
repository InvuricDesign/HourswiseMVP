import "server-only";
import type { EmailSender, OutgoingEmail } from "@/server/ports";
import { type Result, ok } from "@/server/result";

/** Development stand in: records the email (status "logged") and prints a line, sends nothing. */
export class LogEmailSender implements EmailSender {
    readonly kind = "log" as const;

    async send(email: OutgoingEmail): Promise<Result<{ providerId: string | null }>> {
        if (process.env.NODE_ENV !== "test") console.info(`[email logged] to ${email.to}: ${email.subject}`);
        return ok({ providerId: null });
    }
}
