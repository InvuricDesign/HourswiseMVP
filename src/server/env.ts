import "server-only";

/**
 * Server side configuration. Read env vars here and nowhere else on the server,
 * so moving off Supabase later means changing one place.
 */
function required(name: string): string {
    const value = process.env[name];
    if (!value) {
        throw new Error(`Missing environment variable ${name}. Copy .env.example to .env.local and fill it in.`);
    }
    return value;
}

export const serverEnv = {
    get supabaseUrl() {
        return required("NEXT_PUBLIC_SUPABASE_URL");
    },
    get supabasePublishableKey() {
        return required("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
    },
    get siteUrl() {
        return process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
    },
    /** Optional: when missing, AI features report "unavailable" instead of crashing. */
    get anthropicApiKey() {
        return process.env.ANTHROPIC_API_KEY || null;
    },
    get anthropicModel() {
        return process.env.ANTHROPIC_MODEL || null;
    },
    /** Server only. Lets scheduled jobs send queued email. Optional in development. */
    get supabaseServiceRoleKey() {
        return process.env.SUPABASE_SERVICE_ROLE_KEY || null;
    },
    /** Resend API key. When missing, email is recorded as "logged" instead of sent. */
    get resendApiKey() {
        return process.env.RESEND_API_KEY || null;
    },
    get emailFromAddress() {
        return process.env.EMAIL_FROM_ADDRESS || "notify@notify.hourswise.com";
    },
    /** Server only. Signs check-in email links (M08.03); falls back to the service role key. */
    get checkInLinkSecret() {
        return process.env.CHECK_IN_LINK_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || null;
    },
    /** Where Request an upgrade and Contact support go (decision 7 Dec 2026). */
    get supportEmail() {
        return process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@hourswise.com";
    },
    /** Shared secret the scheduler sends to /api/jobs/run. */
    get jobsSecret() {
        return process.env.JOBS_SECRET || null;
    },
};
