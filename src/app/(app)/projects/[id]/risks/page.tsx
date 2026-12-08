import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RegisterScreen } from "@/components/hourswise/risks/register-screen";
import { isReadOnly } from "@/server/domain/project";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Risks and issues" };

/** Risks, issues and blockers (Spec C M10): the project's register. */
export default async function RisksPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ item?: string }> }) {
    const [{ id }, { item }] = await Promise.all([params, searchParams]);
    if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
    const { company, services } = await requireWorkspace();
    const [overview, data, ai] = await Promise.all([services.projects.overview(id), services.risks.register(company, id), services.ai.status(company.id)]);
    if (!overview || !data) notFound();
    if (data.canWork && overview.project.kind === "client") data.clients = await services.coordination.clientUsers(id);
    // Scan for risks (M10.05) is for the PM; the last scan is shown again until something changes.
    const scan = data.canManage ? { aiAvailable: ai.available, latest: await services.riskScan.latest(id) } : null;
    return (
        <RegisterScreen
            projectId={id}
            projectName={overview.project.name}
            data={data}
            initialItem={item && data.items.some((i) => i.id === item) ? item : null}
            archived={isReadOnly(overview.project)}
            scan={scan}
        />
    );
}
