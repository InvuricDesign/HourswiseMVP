import { type NextRequest, NextResponse } from "next/server";
import { services } from "@/server/container";

/** Starts "Continue with Microsoft". Off until NEXT_PUBLIC_ENABLE_MICROSOFT_SIGN_IN is true. */
export async function GET(request: NextRequest) {
    const result = await (await services()).auth.startMicrosoftSignIn();
    if (!result.ok) return NextResponse.redirect(`${request.nextUrl.origin}/log-in`);
    return NextResponse.redirect(result.data.url);
}
