import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PortalShell } from "@/components/hourswise/portal/portal-kit";
import { PortalProjectScreen, type PortalTab } from "@/components/hourswise/portal/portal-screens";
import { todayIn } from "@/lib/time-zones";
import { ROLE_LABELS } from "@/server/domain/invitation";
import { requirePortal } from "@/server/session";
import { signOutAction, switchWorkspaceAction } from "../../../../(app)/actions";

export const metadata: Metadata = { title: "Project" };

const TABS = new Set(["status", "timeline", "actions", "documents", "reports", "changes"]);

/** A project in the client portal (Spec D M14.02 to M14.08): status, timeline, actions, documents, reports and changes. */
export default async function PortalProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
    const [{ id }, { tab }] = await Promise.all([params, searchParams]);
    if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
    const { user, membership, memberships, services } = await requirePortal();
    const today = todayIn(null);
    const view = await services.portal.project(membership.companyId, id, today);
    if (!view) notFound();
    const [quality, reports] =
        tab === "reports" ? await Promise.all([services.portalQuality.view(id), services.reports.portalReports(id)]) : [undefined, undefined];
    const closure = (tab ?? "status") === "status" || !TABS.has(tab ?? "") ? await services.closure.portalClosure(id) : null;
    const colleagues = view.project.executive ? view.people.map((p) => ({ userId: p.userId, name: p.name })) : [];
    return (
        <PortalShell
            vendor={{ name: membership.companyName, logoUrl: membership.logoUrl }}
            user={{ name: user.fullName ?? user.email, role: ROLE_LABELS[membership.role] ?? "Client", org: membership.clientOrgName }}
            otherWorkspaces={memberships.filter((m) => m.companyId !== membership.companyId).map((m) => ({ id: m.companyId, name: m.companyName }))}
            onSwitch={switchWorkspaceAction}
            onSignOut={signOutAction}
        >
            <PortalProjectScreen
                view={view}
                tab={(TABS.has(tab ?? "") ? tab : "status") as PortalTab}
                today={today}
                colleagues={colleagues}
                base={`/portal/projects/${id}`}
                quality={quality}
                reports={reports}
                closure={closure}
            />
        </PortalShell>
    );
}
