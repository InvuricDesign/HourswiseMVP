import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";
import { WORKSPACE_COOKIE } from "@/lib/cookies";
import { services } from "@/server/container";

/**
 * Where a person goes after signing in or verifying (M01.02 step 4, M01.03.S1). Invite links carry
 * their own way back (next=/invite/...), so here: Welcome when they have no workspace, otherwise their last used
 * workspace Home, or their client portal when they are only a client user.
 */
export async function GET(request: NextRequest) {
    const go = (path: string) => NextResponse.redirect(new URL(path, request.nextUrl.origin));
    const svc = await services();
    const user = await svc.auth.currentUser();
    if (!user) return go("/log-in");
    if (!user.emailVerified) return go(`/verify-email?email=${encodeURIComponent(user.email)}`);

    const store = await cookies();
    const current = await svc.workspaces.current(store.get(WORKSPACE_COOKIE)?.value ?? null);
    if (current.kind === "none") return go("/welcome");
    if (current.kind === "client") return go("/portal");
    return go("/home");
}
