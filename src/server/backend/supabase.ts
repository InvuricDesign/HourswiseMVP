import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { serverEnv } from "@/server/env";

/**
 * The ONLY place the app creates a Supabase client.
 * Screens and components never import this. They call services in src/server/*,
 * so replacing Supabase (Azure, AWS) means rewriting src/server/backend and the services, not the UI.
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
