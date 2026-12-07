import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import "server-only";
import { WORKSPACE_COOKIE } from "@/lib/cookies";
import { services } from "@/server/container";
import { WorkspaceConfig, canCreateProjects } from "@/server/domain/company";

/**
 * The signed in user and their current workspace, for pages inside the app.
 * Redirects to sign in, email verification, workspace setup or the client portal when that fits better.
 */
export const requireWorkspace = cache(async () => {
    const svc = await services();
    const user = await svc.auth.currentUser();
    if (!user) redirect("/log-in");
    if (!user.emailVerified) redirect(`/verify-email?email=${encodeURIComponent(user.email)}`);

    const current = await svc.workspaces.current((await cookies()).get(WORKSPACE_COOKIE)?.value ?? null);
    if (current.kind === "none") redirect("/welcome");
    if (current.kind === "deleted") redirect(`/workspace-deleted/${current.membership.companyId}`);
    if (current.kind === "client") redirect("/portal");

    const membership = current.memberships.find((m) => m.companyId === current.company.id);
    const config = WorkspaceConfig.fromStored(current.company.settings);
    const isPm = current.company.role === "member" ? await svc.people.isPm(current.company.id) : false;
    // Last active for the People directory (M03.08), after the page is sent; at most every 15 minutes.
    after(() => svc.people.touch(current.company.id).catch(() => undefined));
    return {
        user,
        company: current.company,
        membership,
        memberships: current.memberships,
        config,
        canCreateProjects: canCreateProjects(current.company.role, user.id, config.projects),
        /** Admins, Internal Leadership, and Team Members who lead a project see Clients, People and Reports. */
        seesPeople: current.company.role !== "member" || isPm,
        isPm,
        services: svc,
    };
});

/** A client user's portal (Spec D builds it out; M01.11 adds the first visit). */
export const requirePortal = cache(async () => {
    const svc = await services();
    const user = await svc.auth.currentUser();
    if (!user) redirect("/log-in");
    if (!user.emailVerified) redirect(`/verify-email?email=${encodeURIComponent(user.email)}`);

    const current = await svc.workspaces.current((await cookies()).get(WORKSPACE_COOKIE)?.value ?? null);
    if (current.kind === "none") redirect("/welcome");
    if (current.kind === "deleted") redirect(`/workspace-deleted/${current.membership.companyId}`);
    if (current.kind === "internal") redirect("/home");
    return { user, membership: current.membership, memberships: current.memberships, services: svc };
});

/** Signed in and verified, but may not have a workspace yet (workspace setup). */
export const requireVerifiedUser = cache(async () => {
    const svc = await services();
    const user = await svc.auth.currentUser();
    if (!user) redirect("/log-in");
    if (!user.emailVerified) redirect(`/verify-email?email=${encodeURIComponent(user.email)}`);
    return { user, services: svc };
});
