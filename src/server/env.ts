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
};
