import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LogScreen } from "@/components/hourswise/coordination/log-screen";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Communication" };

type Search = { q?: string; kind?: string; person?: string; from?: string; to?: string };
const day = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");

/** Communication, Log tab (Spec C M09.01): the Decision and Meeting Log. Stakeholders and messages join with Spec D. */
export default async function CommunicationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
    const [{ id }, q] = await Promise.all([params, searchParams]);
    if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
    const { user, company, services } = await requireWorkspace();
    const filter = {
        q: (q.q ?? "").slice(0, 200),
        kind: q.kind === "meeting" || q.kind === "decision" ? q.kind : "",
        person: q.person && /^[0-9a-f-]{36}$/i.test(q.person) ? q.person : "",
        from: day(q.from),
        to: day(q.to),
    };
    const [overview, view, team, plan, register, changes] = await Promise.all([
        services.projects.overview(id),
        services.coordination.log(id, {
            q: filter.q || null,
            kind: (filter.kind || null) as "meeting" | "decision" | null,
            personId: filter.person || null,
            from: filter.from || null,
            to: filter.to || null,
        }),
        services.people.team(id),
        services.plans.view(id, company),
        services.risks.register(company, id),
        services.changes.summaries(id),
    ]);
    if (!overview) notFound();
    const choices = {
        documents: overview.documents.map((d) => ({ id: d.id, title: d.fileName })),
        tasks: (plan?.items ?? []).filter((i) => i.type !== "phase" && i.review === null).map((i) => ({ id: i.id, title: i.title })),
        risks: (register?.items ?? []).map((r) => ({ id: r.id, title: r.title })),
        changes: changes.map((c) => ({ id: c.id, title: `${c.code} ${c.title}` })),
        people: (team?.members ?? []).filter((m) => m.active).map((m) => ({ userId: m.userId, name: m.name ?? m.email, role: m.role })),
    };
    return (
        <>
            <ProjectHeader projectId={id} projectName={overview.project.name} active="communication" archived={!!overview.project.archivedAt} />
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 pt-8 pb-16 lg:px-8">
                <div className="hw-rise">
                    <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">Communication</h1>
                    <p className="text-md text-tertiary">Meetings and decisions, so "who agreed to that?" takes seconds to answer.</p>
                </div>
                <LogScreen projectId={id} view={view} choices={choices} filter={filter} me={user.id} archived={!!overview.project.archivedAt} />
            </div>
        </>
    );
}
