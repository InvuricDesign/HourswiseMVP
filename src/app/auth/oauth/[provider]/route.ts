import { type NextRequest, NextResponse } from "next/server";
import { safeNextPath } from "@/lib/validation/auth";
import { services } from "@/server/container";

/**
 * Starts Continue with Microsoft or Google (M01.05). Each is off until its app registration exists
 * (NEXT_PUBLIC_ENABLE_MICROSOFT_SIGN_IN, NEXT_PUBLIC_ENABLE_GOOGLE_SIGN_IN).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
    const { provider } = await params;
    const { searchParams, origin } = request.nextUrl;
    const from = safeNextPath(searchParams.get("from"), "/log-in");
    if (provider !== "microsoft" && provider !== "google") return NextResponse.redirect(`${origin}${from}`);

    const next = safeNextPath(searchParams.get("next"), "/home");
    const result = await (await services()).auth.startOAuth(provider, next, from);
    if (!result.ok) {
        const back = new URL(from, origin);
        back.searchParams.set("status", "oauth_unavailable");
        back.searchParams.set("provider", provider);
        return NextResponse.redirect(back);
    }
    return NextResponse.redirect(result.data.url);
}
