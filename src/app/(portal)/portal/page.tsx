import type { Metadata } from "next";
import { PortalWelcome } from "@/components/hourswise/portal/portal-first-visit";
import { PortalShell } from "@/components/hourswise/portal/portal-kit";
import { PortalHomeScreen } from "@/components/hourswise/portal/portal-screens";
import { todayIn } from "@/lib/time-zones";
import { ROLE_LABELS } from "@/server/domain/invitation";
import { requirePortal } from "@/server/session";
import { signOutAction, switchWorkspaceAction } from "../../(app)/actions";

export const metadata: Metadata = { title: "Project portal" };

/**
 * Client portal home (Spec D M14.01): what the vendor's team needs from me, overdue first, then my projects.
 * The first visit shows the vendor's welcome once (Spec A M01.11).
 */
export default async function PortalPage() {
    const { user, membership, memberships, services } = await requirePortal();
    const vendor = { name: membership.companyName, logoUrl: membership.logoUrl };
    if (!membership.welcomed) return <PortalWelcome vendor={vendor} />;
    const today = todayIn(null);
    const home = await services.portal.home(membership.companyId, today);
    // A Client Executive can pass any action to someone else in their organisation, from Home too (M14.03, M13.03).
    const me = await services.portal.me(membership.companyId).catch(() => null);
    const colleaguesByProject: Record<string, { userId: string; name: string }[]> = {};
    if (me?.role === "executive")
        for (const id of [...new Set(home.actions.map((a) => a.projectId))].slice(0, 20))
            colleaguesByProject[id] = (await services.portal.people(id).catch(() => [])).map((p) => ({ userId: p.userId, name: p.name }));
    return (
        <PortalShell
            vendor={vendor}
            user={{ name: user.fullName ?? user.email, role: ROLE_LABELS[membership.role] ?? "Client", org: membership.clientOrgName }}
            otherWorkspaces={memberships.filter((m) => m.companyId !== membership.companyId).map((m) => ({ id: m.companyId, name: m.companyName }))}
            onSwitch={switchWorkspaceAction}
            onSignOut={signOutAction}
        >
            <PortalHomeScreen home={home} today={today} vendorName={vendor.name} colleaguesByProject={colleaguesByProject} />
        </PortalShell>
    );
}
