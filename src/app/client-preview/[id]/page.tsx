import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PortalShell } from "@/components/hourswise/portal/portal-kit";
import { PortalProjectScreen, type PortalTab } from "@/components/hourswise/portal/portal-screens";
import { PreviewPicker } from "@/components/hourswise/portal/preview-picker";
import { todayIn } from "@/lib/time-zones";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Preview as client" };

const TABS = new Set(["status", "timeline", "actions", "documents", "reports", "changes"]);

/**
 * Preview as client (Spec D M14.07): the PM sees the project exactly as a chosen client user does, read only.
 * The database reads as that person (portal_viewer), so nothing internal can show by mistake.
 */
export default async function ClientPreviewPage({
    params,
    searchParams,
}: {
    params: Promise<{ id: string }>;
    searchParams: Promise<{ as?: string; tab?: string }>;
}) {
    const [{ id }, q] = await Promise.all([params, searchParams]);
    if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
    const { company, services } = await requireWorkspace();
    const [overview, canManage] = await Promise.all([services.projects.overview(id), services.plans.view(id, company).then((v) => !!v?.canApprove)]);
    if (!overview) notFound();
    if (!canManage || overview.project.kind !== "client") redirect(`/projects/${id}`);
    const clients = await services.coordination.clientUsers(id);
    const as = clients.find((c) => c.userId === q.as) ?? clients[0];
    const vendor = { name: company.name, logoUrl: company.logoUrl ?? null };
    if (!as)
        return (
            <PortalShell
                vendor={vendor}
                user={{ name: "No client user yet", role: "Client", org: overview.project.clientName }}
                previewOf={{ projectId: id, name: "a client user" }}
            >
                <p className="text-md text-tertiary">Invite a client user to this project to see the portal as they will.</p>
            </PortalShell>
        );
    const today = todayIn(company.timezone ?? null);
    const view = await services.portal.project(company.id, id, today, as.userId);
    if (!view) notFound();
    const [quality, reports] =
        q.tab === "reports"
            ? await Promise.all([services.portalQuality.view(id, as.userId), services.reports.portalReports(id, as.userId)])
            : [undefined, undefined];
    return (
        <PortalShell
            vendor={vendor}
            user={{ name: as.name, role: as.approver ? "Approver" : "Client", org: overview.project.clientName }}
            previewOf={{ projectId: id, name: as.name }}
        >
            {clients.length > 1 && <PreviewPicker projectId={id} clients={clients} current={as.userId} />}
            <PortalProjectScreen
                view={view}
                tab={(TABS.has(q.tab ?? "") ? q.tab : "status") as PortalTab}
                today={today}
                readOnly
                homeHref="#"
                base={`/client-preview/${id}?as=${as.userId}`}
                quality={quality}
                reports={reports}
            />
        </PortalShell>
    );
}
