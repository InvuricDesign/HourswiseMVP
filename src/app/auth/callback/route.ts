import { type NextRequest, NextResponse } from "next/server";
import { safeNextPath } from "@/lib/validation/auth";
import { services } from "@/server/container";

/**
 * Landing point for email links (verification and password reset).
 *
 * Cases:
 * 1. Supabase reports the link expired or was already used (error_code in the URL): show the expired state.
 * 2. Code exchange works: continue to `next`.
 * 3. Code exchange fails for a verification link: the email IS confirmed (Supabase confirms before
 *    redirecting), but the link was opened in a different browser. Ask them to log in.
 * 4. Code exchange fails for a reset link: the reset page shows its expired state.
 */
export async function GET(request: NextRequest) {
    const { searchParams, origin } = request.nextUrl;
    const next = safeNextPath(searchParams.get("next"), "/home");
    const isReset = next.startsWith("/reset-password");

    if (searchParams.get("error_code") || searchParams.get("error")) {
        return NextResponse.redirect(`${origin}${isReset ? "/forgot-password?status=link_invalid" : "/verify-email?status=link_invalid"}`);
    }

    const code = searchParams.get("code");
    if (!code) return NextResponse.redirect(`${origin}/verify-email?status=link_invalid`);

    const result = await (await services()).auth.completeEmailLink(code);
    if (result.ok) return NextResponse.redirect(`${origin}${next}`);

    return NextResponse.redirect(`${origin}${isReset ? "/forgot-password?status=other_browser" : "/log-in?status=verified"}`);
}
