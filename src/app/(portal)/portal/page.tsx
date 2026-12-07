import type { Metadata } from "next";
import { PortalHomePlaceholder, PortalWelcome } from "@/components/hourswise/portal/portal-first-visit";
import { ROLE_LABELS } from "@/server/domain/invitation";
import { requirePortal } from "@/server/session";
import { signOutAction, switchWorkspaceAction } from "../../(app)/actions";

export const metadata: Metadata = { title: "Project portal" };

/**
 * Client portal (Spec D, M14 builds it out). M01.11: the first visit shows the vendor's welcome once,
 * then the portal home.
 */
export default async function PortalPage() {
    const { user, membership, memberships, services } = await requirePortal();
    const vendor = { name: membership.companyName, logoUrl: membership.logoUrl };
    if (!membership.welcomed) return <PortalWelcome vendor={vendor} />;
    const projects = await services.clients.portalProjects(membership.companyId);
    return (
        <PortalHomePlaceholder
            projects={projects}
            vendor={vendor}
            user={{ name: user.fullName ?? user.email, role: ROLE_LABELS[membership.role] ?? "Client", org: membership.clientOrgName }}
            otherWorkspaces={memberships.filter((m) => m.companyId !== membership.companyId).map((m) => ({ id: m.companyId, name: m.companyName }))}
            onSwitch={switchWorkspaceAction}
            onSignOut={signOutAction}
        />
    );
}
