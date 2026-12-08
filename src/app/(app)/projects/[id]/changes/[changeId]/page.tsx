import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ChangeScreen } from "@/components/hourswise/changes/change-screen";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { todayIn } from "@/lib/time-zones";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Change request" };

/** A change request (Spec C M11.01 to M11.06). ?raised=1 when it was just raised from a plan edit. */
export default async function ChangePage({
    params,
    searchParams,
}: {
    params: Promise<{ id: string; changeId: string }>;
    searchParams: Promise<{ raised?: string }>;
}) {
    const [{ id, changeId }, q] = await Promise.all([params, searchParams]);
    if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f-]{36}$/i.test(changeId)) notFound();
    const { user, company, services } = await requireWorkspace();
    const view = await services.changes.detail(company, user, changeId);
    if (!view || view.project.id !== id) notFound();
    return (
        <>
            <ProjectHeader projectId={id} projectName={view.project.name} active="changes" archived={view.project.archived} />
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 pt-6 pb-16 lg:px-8">
                <a href={`/projects/${id}/changes`} className="w-max text-sm font-semibold text-tertiary hover:text-secondary">
                    All changes
                </a>
                <ChangeScreen view={view} today={todayIn(company.timezone ?? null)} raised={q.raised === "1"} />
            </div>
        </>
    );
}
