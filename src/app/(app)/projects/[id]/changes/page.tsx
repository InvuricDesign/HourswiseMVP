import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ChangeLogScreen } from "@/components/hourswise/changes/change-log-screen";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { isReadOnly } from "@/server/domain/project";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Changes" };

const STATUSES = ["open", "waiting", "applied", "rejected"];
const TYPES = ["scope", "schedule", "cost", "people"];

/** Changes section, Change Log (Spec C M11.07). */
export default async function ChangesPage({
    params,
    searchParams,
}: {
    params: Promise<{ id: string }>;
    searchParams: Promise<{ status?: string; type?: string }>;
}) {
    const [{ id }, q] = await Promise.all([params, searchParams]);
    if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
    const { company, services } = await requireWorkspace();
    const filter = { status: STATUSES.includes(q.status ?? "") ? q.status! : "", type: TYPES.includes(q.type ?? "") ? q.type! : "" };
    const [overview, view] = await Promise.all([
        services.projects.overview(id),
        services.changes.log(company, id, { status: filter.status || null, type: filter.type || null }),
    ]);
    if (!overview || !view) notFound();
    return (
        <>
            <ProjectHeader projectId={id} projectName={overview.project.name} active="changes" archived={isReadOnly(overview.project)} />
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 pt-8 pb-16 lg:px-8">
                <div className="hw-rise">
                    <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">Changes</h1>
                    <p className="text-md text-tertiary">Every change to the agreed scope or plan: its impact, who agreed, and the baseline it made.</p>
                </div>
                <ChangeLogScreen projectId={id} view={view} filter={filter} />
            </div>
        </>
    );
}
