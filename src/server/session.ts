import { cache } from "react";
import { redirect } from "next/navigation";
import "server-only";
import { services } from "@/server/container";

/**
 * The signed in user and their workspace, for pages inside the app.
 * Redirects to log in, email verification or workspace setup when something is missing.
 */
export const requireWorkspace = cache(async () => {
    const svc = await services();
    const user = await svc.auth.currentUser();
    if (!user) redirect("/log-in");
    if (!user.emailVerified) redirect("/verify-email");

    const companies = await svc.workspaces.listMine();
    if (companies.length === 0) redirect("/welcome");

    return { user, company: companies[0], services: svc };
});

/** Signed in and verified, but may not have a workspace yet (workspace setup). */
export const requireVerifiedUser = cache(async () => {
    const svc = await services();
    const user = await svc.auth.currentUser();
    if (!user) redirect("/log-in");
    if (!user.emailVerified) redirect("/verify-email");
    return { user, services: svc };
});
