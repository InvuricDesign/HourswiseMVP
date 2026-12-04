import { z } from "zod";

/**
 * Auth form rules, shared by the browser (instant inline feedback) and the server
 * (the real check). Messages are plain language and shown as is.
 */

export const PASSWORD_RULES = [
    { id: "length", label: "At least 8 characters", test: (p: string) => p.length >= 8 },
    { id: "letter", label: "At least one letter", test: (p: string) => /[A-Za-z]/.test(p) },
    { id: "number", label: "At least one number", test: (p: string) => /\d/.test(p) },
] as const;

const email = z.string().trim().min(1, "Enter your email.").email("Enter a valid email, like name@company.com.").max(254);

const password = z
    .string()
    .min(1, "Enter a password.")
    .max(72, "Use 72 characters or fewer.")
    .refine((p) => PASSWORD_RULES.every((r) => r.test(p)), "Use at least 8 characters with a letter and a number.");

export const signUpSchema = z.object({
    fullName: z.string().trim().min(2, "Enter your full name.").max(80, "Use 80 characters or fewer."),
    email,
    password,
});

export const logInSchema = z.object({
    email,
    password: z.string().min(1, "Enter your password."),
});

export const emailOnlySchema = z.object({ email });

export const resetPasswordSchema = z
    .object({ password, confirm: z.string().min(1, "Confirm your new password.") })
    .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords don't match." });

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
