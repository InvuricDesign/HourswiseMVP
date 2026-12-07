import { z } from "zod";

/**
 * Auth form rules, shared by the browser (instant inline feedback) and the server
 * (the real check). Messages are plain language and shown as is.
 */

export const PASSWORD_RULES = [
    { id: "length", label: "At least 8 characters", missing: "Use at least 8 characters", test: (p: string) => p.length >= 8 },
    { id: "letter", label: "At least one letter", missing: "Add at least one letter", test: (p: string) => /\p{L}/u.test(p) },
    { id: "number", label: "At least one number", missing: "Add at least one number", test: (p: string) => /\d/.test(p) },
] as const;

/** The first rule a password misses, as the message shown under the field (M01.01: "Add at least one number"). */
export const passwordProblem = (p: string): string | null => (p ? (PASSWORD_RULES.find((r) => !r.test(p))?.missing ?? null) : "Enter a password");

/** Emails are trimmed and stored in lowercase (M01.01). */
const email = z.string().trim().toLowerCase().min(1, "Enter your email address").max(254, "Use 254 characters or fewer").email("Enter a valid email address");

const password = z
    .string()
    .max(72, "Use 72 characters or fewer")
    .superRefine((p, ctx) => {
        const problem = passwordProblem(p);
        if (problem) ctx.addIssue({ code: "custom", message: problem });
    });

export const signUpSchema = z.object({
    fullName: z.string().trim().min(1, "Enter your full name").min(2, "Use at least 2 characters").max(80, "Use 80 characters or fewer"),
    email,
    password,
});

export const logInSchema = z.object({
    email,
    password: z.string().min(1, "Enter your password"),
});

export const emailOnlySchema = z.object({ email });

export const resetPasswordSchema = z
    .object({ password, confirm: z.string().min(1, "Confirm your new password") })
    .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords don't match" });

/** Account from an invite: the email comes from the invite and is not typed. */
export const inviteSignUpSchema = z.object({
    fullName: z.string().trim().min(1, "Enter your full name").min(2, "Use at least 2 characters").max(80, "Use 80 characters or fewer"),
    password,
});

/** Single field checks for validation when a field is left (M01.01 step 2). */
export const FIELD_CHECKS: Record<string, (value: string) => string | null> = {
    email: (v) => {
        const r = email.safeParse(v);
        return r.success ? null : r.error.issues[0].message;
    },
    fullName: (v) => (v.trim().length === 0 ? "Enter your full name" : v.trim().length < 2 ? "Use at least 2 characters" : null),
    newPassword: (v) => passwordProblem(v),
};

/** Turn zod issues into { field: firstMessage }. */
export const fieldErrorsOf = (error: z.ZodError): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const issue of error.issues) {
        const key = String(issue.path[0] ?? "form");
        out[key] ??= issue.message;
    }
    return out;
};

/** Only allow same-site relative paths after login. */
export const safeNextPath = (next: unknown, fallback = "/home") =>
    typeof next === "string" && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : fallback;
