import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";

/** M01.03.S2: a session lasts until 14 days without activity. */
const IDLE_LIMIT_MS = 14 * 24 * 3600 * 1000;
const SEEN_COOKIE = "hw_seen";
const SEEN_REFRESH_MS = 3600 * 1000;

/**
 * Used only by src/proxy.ts. Refreshes the auth session cookie on every request
 * and reports whether someone is signed in. Part of the backend adapter: swap with the backend.
 */
export async function refreshSession(request: NextRequest) {
    let response = NextResponse.next({ request });

    const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
        cookies: {
            getAll() {
                return request.cookies.getAll();
            },
            setAll(cookiesToSet) {
                cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
                response = NextResponse.next({ request });
                cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
            },
        },
    });

    const { data } = await supabase.auth.getUser();
    if (!data.user) return { response, isSignedIn: false, expired: false };

    const now = Date.now();
    const seen = Number(request.cookies.get(SEEN_COOKIE)?.value) || 0;
    if (seen && now - seen > IDLE_LIMIT_MS) {
        await supabase.auth.signOut({ scope: "local" });
        response.cookies.delete(SEEN_COOKIE);
        return { response, isSignedIn: false, expired: true };
    }
    if (!seen || now - seen > SEEN_REFRESH_MS) {
        response.cookies.set(SEEN_COOKIE, String(now), {
            httpOnly: true,
            sameSite: "lax",
            secure: process.env.NODE_ENV === "production",
            path: "/",
            maxAge: 400 * 24 * 3600,
        });
    }
    return { response, isSignedIn: true, expired: false };
}
