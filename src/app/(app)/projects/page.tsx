import type { Metadata } from "next";
import { ProjectsTable } from "@/components/hourswise/projects/projects-table";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Projects" };

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ tab?: string; deleted?: string }> }) {
    const { tab, deleted } = await searchParams;
    const { company, canCreateProjects, isPm, services } = await requireWorkspace();
    const showUsage = company.role === "admin" || isPm || canCreateProjects;
    const [rows, drafts, room, removed] = await Promise.all([
        services.projects.rows(company.id),
        canCreateProjects ? services.projects.drafts(company.id) : Promise.resolve([]),
        showUsage ? services.projects.roomForProject(company.id) : Promise.resolve(null),
        company.role === "admin" && tab === "archived" ? services.projects.deletedProjects(company.id) : Promise.resolve([]),
    ]);
    const tracked = rows.filter((p) => p.hasBaseline);
    const health = tracked.length ? await services.health.forProjects(tracked, company) : new Map();
    const usage =
        room && room.limit !== null && company.role !== "leadership"
            ? `${room.used} of ${room.limit} active project${room.limit === 1 ? "" : "s"} on the ${room.planName} plan`
            : null;
    return (
        <ProjectsTable
            tab={tab === "drafts" || tab === "archived" ? tab : "active"}
            canCreate={canCreateProjects}
            usage={usage}
            deleted={removed}
            notice={deleted ? "Project deleted. An Admin can restore it from the Archived tab for 30 days." : null}
            drafts={drafts.map((d) => ({ id: d.id, title: d.title, step: d.step, updatedAt: d.updatedAt }))}
            projects={rows.map((p) => ({
                id: p.id,
                name: p.name,
                kind: p.kind,
                status: p.status,
                clientName: p.clientName,
                pmIds: p.pmIds,
                pmNames: p.pmNames,
                hasBaseline: p.hasBaseline,
                nextMilestone: p.nextMilestone,
                updatedAt: p.updatedAt,
                archivedAt: p.archivedAt,
                health: health.get(p.id)?.level ?? null,
                progress: health.get(p.id)?.progress.actual ?? null,
                daysAhead: health.get(p.id)?.progress.daysAhead ?? null,
            }))}
        />
    );
}
