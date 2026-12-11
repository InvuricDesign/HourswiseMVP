import { type NextRequest, NextResponse } from "next/server";
import { refreshSession } from "@/server/adapters/supabase/session";

/** Pages a signed out visitor may open. Everything else requires a session. */
const PUBLIC_PATHS = [
    "/log-in",
    "/sign-up",
    "/verify-email",
    "/forgot-password",
    "/reset-password",
    "/auth/callback",
    "/auth/oauth",
    "/invite",
    "/check-in",
    "/digests",
];

/** Pages a signed in user should not see (they go to the app instead). */
const SIGNED_OUT_ONLY = ["/log-in", "/sign-up", "/forgot-password"];

const matches = (pathname: string, paths: string[]) => paths.some((p) => pathname === p || pathname.startsWith(`${p}/`));

export async function proxy(request: NextRequest) {
    const { pathname } = request.nextUrl;

    // Design review gallery, development only.
    if (pathname.startsWith("/dev")) {
        return process.env.NODE_ENV === "development" ? NextResponse.next() : NextResponse.rewrite(new URL("/not-found", request.url));
    }

    // Scheduled jobs carry their own secret; no session involved.
    if (pathname.startsWith("/api/jobs/")) return NextResponse.next();

    const { response, isSignedIn, expired } = await refreshSession(request);

    if (!isSignedIn && !matches(pathname, PUBLIC_PATHS)) {
        const url = request.nextUrl.clone();
        const next = pathname === "/" ? "" : `${pathname}${request.nextUrl.search}`;
        url.pathname = "/log-in";
        url.search = "";
        if (next) url.searchParams.set("next", next);
        if (expired) url.searchParams.set("status", "expired");
        const redirect = NextResponse.redirect(url);
        response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
        return redirect;
    }

    if (isSignedIn && (pathname === "/" || matches(pathname, SIGNED_OUT_ONLY))) {
        const url = request.nextUrl.clone();
        url.pathname = "/start";
        url.search = "";
        return NextResponse.redirect(url);
    }

    return response;
}

export const config = {
    matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
