import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { QualityScreen, type QualityTab } from "@/components/hourswise/quality/quality-screen";
import { isReadOnly } from "@/server/domain/project";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Quality" };

const TABS: QualityTab[] = ["defects", "tests", "demos"];

/** Quality and testing (Spec D M16): defects, test plans with evidence and sign off, demos. */
export default async function QualityPage({
    params,
    searchParams,
}: {
    params: Promise<{ id: string }>;
    searchParams: Promise<{ tab?: string; defect?: string }>;
}) {
    const [{ id }, { tab, defect }] = await Promise.all([params, searchParams]);
    if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
    const { user, company, services } = await requireWorkspace();
    const [overview, view] = await Promise.all([services.projects.overview(id), services.quality.view({ user, company }, id)]);
    if (!overview || !view) notFound();
    return (
        <QualityScreen
            projectId={id}
            projectName={overview.project.name}
            archived={isReadOnly(overview.project)}
            view={view}
            tab={TABS.includes(tab as QualityTab) ? (tab as QualityTab) : "defects"}
            initialDefect={defect && view.defects.some((d) => d.id === defect) ? defect : null}
        />
    );
}
