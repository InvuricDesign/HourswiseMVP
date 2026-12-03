import { type NextRequest, NextResponse } from "next/server";
import { completeEmailLink } from "@/server/auth/service";

/** Landing point for email verification and password reset links. */
export async function GET(request: NextRequest) {
    const { searchParams, origin } = request.nextUrl;
    const code = searchParams.get("code");
    const next = searchParams.get("next") ?? "/home";
    const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/home";

    if (!code) {
        return NextResponse.redirect(`${origin}/verify-email?status=link_invalid`);
    }

    const result = await completeEmailLink(code);
    if (!result.ok) {
        return NextResponse.redirect(`${origin}/verify-email?status=link_invalid`);
    }

    return NextResponse.redirect(`${origin}${safeNext}`);
}
