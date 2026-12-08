import "server-only";
import type { EmailSender, OutgoingEmail } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";

/** Sends email through Resend's HTTP API (no SDK needed). */
export class ResendEmailSender implements EmailSender {
    readonly kind = "provider" as const;

    constructor(
        private readonly apiKey: string,
        private readonly fromAddress: string,
    ) {}

    async send(email: OutgoingEmail): Promise<Result<{ providerId: string | null }>> {
        try {
            const response = await fetch("https://api.resend.com/emails", {
                method: "POST",
                headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
                body: JSON.stringify({
                    from: `${email.fromName.replace(/[<>"]/g, "")} <${this.fromAddress}>`,
                    to: [email.to],
                    reply_to: email.replyTo ?? undefined,
                    subject: email.subject,
                    html: email.html,
                    text: email.text,
                    attachments: email.attachments?.map((a) => ({
                        filename: a.filename,
                        content: a.encoding === "base64" ? a.content : Buffer.from(a.content, "utf8").toString("base64"),
                        content_type: a.contentType,
                    })),
                }),
                signal: AbortSignal.timeout(15_000),
            });
            const body = (await response.json().catch(() => ({}))) as { id?: string; message?: string };
            if (!response.ok) return fail(response.status === 422 ? "rejected" : "send_failed", body.message ?? `Email provider returned ${response.status}`);
            return ok({ providerId: body.id ?? null });
        } catch (err) {
            return fail("send_failed", err instanceof Error ? err.message : "Email provider unreachable");
        }
    }
}
