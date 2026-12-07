import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import "server-only";
import { serverEnv } from "@/server/env";

/**
 * The ONLY place the app creates a Supabase client (used by src/server/container.ts).
 * Screens never import this; they call services, so replacing Supabase means writing
 * new adapters, not touching the UI.
 */
export async function getSupabase() {
    const cookieStore = await cookies();

    return createServerClient(serverEnv.supabaseUrl, serverEnv.supabasePublishableKey, {
        cookies: {
            getAll() {
                return cookieStore.getAll();
            },
            setAll(cookiesToSet) {
                try {
                    cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
                } catch {
                    // Called from a Server Component, where cookies are read only. The proxy refreshes the session instead.
                }
            },
        },
    });
}

/**
 * Privileged client for scheduled jobs only (sending queued email). It bypasses row level
 * security, so it is never used for a person's request. Null when the key isn't set.
 */
export function getServiceSupabase() {
    const key = serverEnv.supabaseServiceRoleKey;
    if (!key) return null;
    return createClient(serverEnv.supabaseUrl, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
