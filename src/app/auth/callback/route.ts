import { type NextRequest, NextResponse } from "next/server";
import { safeNextPath } from "@/lib/validation/auth";
import { services } from "@/server/container";

/**
 * Landing point for email links (verification, password reset) and for Microsoft and Google sign in.
 *
 * 1. The provider reports an error: an expired or used email link, or a cancelled or failed sign in.
 * 2. Code exchange works: continue to `next` (usually /start, which routes the person).
 * 3. Code exchange fails for a verification link: the email IS verified (Supabase verifies before
 *    redirecting), but the link was opened in another browser. Ask them to sign in.
 */
export async function GET(request: NextRequest) {
    const { searchParams, origin } = request.nextUrl;
    const next = safeNextPath(searchParams.get("next"), "/start");
    const via = searchParams.get("via");
    const from = safeNextPath(searchParams.get("from"), "/log-in");
    const isReset = next.startsWith("/reset-password");
    const back = (path: string, params: Record<string, string>) => {
        const url = new URL(path, origin);
        Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
        return NextResponse.redirect(url);
    };

    const error = searchParams.get("error");
    if (error || searchParams.get("error_code")) {
        if (via === "microsoft" || via === "google")
            return back(from, { status: error === "access_denied" ? "oauth_cancelled" : "oauth_failed", provider: via });
        return back(isReset ? "/forgot-password" : "/verify-email", { status: "link_invalid" });
    }

    const code = searchParams.get("code");
    if (!code) return back(isReset ? "/forgot-password" : "/verify-email", { status: "link_invalid" });

    const result = await (await services()).auth.completeEmailLink(code);
    if (result.ok) return NextResponse.redirect(new URL(next, origin));

    if (via === "microsoft" || via === "google") return back(from, { status: "oauth_failed", provider: via });
    return isReset ? back("/forgot-password", { status: "other_browser" }) : back("/log-in", { status: "verified" });
}
