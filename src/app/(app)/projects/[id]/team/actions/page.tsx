import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionsScreen } from "@/components/hourswise/coordination/actions-screen";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { TeamTabs } from "@/components/hourswise/workload/team-tabs";
import { isReadOnly } from "@/server/domain/project";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Actions" };

/** Team, Actions tab (Spec C M09.02). ?new=1&title=...&entry=... opens a new action filled in (next steps, gaps). */
export default async function ActionsPage({
    params,
    searchParams,
}: {
    params: Promise<{ id: string }>;
    searchParams: Promise<{ new?: string; title?: string; entry?: string; source?: string; action?: string; escalate?: string }>;
}) {
    const [{ id }, q] = await Promise.all([params, searchParams]);
    if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
    const { user, company, services } = await requireWorkspace();
    const [overview, view, plan] = await Promise.all([
        services.projects.overview(id),
        services.coordination.actions(company, id, user.id),
        services.plans.view(id, company),
    ]);
    if (!overview) notFound();
    const archived = isReadOnly(overview.project);
    const phases = (plan?.items ?? []).filter((i) => i.type === "phase" && i.review === null).map((i) => ({ id: i.id, title: i.title }));
    const prefill =
        q.new === "1"
            ? {
                  title: (q.title ?? "").slice(0, 300),
                  logEntryId: q.entry && /^[0-9a-f-]{36}$/i.test(q.entry) ? q.entry : null,
                  source: q.source === "next_step" ? ("next_step" as const) : ("manual" as const),
              }
            : null;
    return (
        <>
            <ProjectHeader projectId={id} projectName={overview.project.name} active="team" archived={archived} />
            <TeamTabs projectId={id} active="actions" />
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 pt-6 pb-16 lg:px-8">
                <div className="hw-rise">
                    <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">Actions</h1>
                    <p className="text-md text-tertiary">Commitments from meetings and conversations, each with one owner and a due date.</p>
                </div>
                <ActionsScreen
                    projectId={id}
                    view={view}
                    phases={phases}
                    prefill={view.canWork && !archived ? prefill : null}
                    focus={q.action && /^[0-9a-f-]{36}$/i.test(q.action) ? q.action : null}
                    escalate={q.escalate === "1" && !archived}
                    archived={archived}
                />
            </div>
        </>
    );
}
