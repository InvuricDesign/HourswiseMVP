import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { overlapText } from "@/components/hourswise/governance/time-zones";
import { ProjectOverview } from "@/components/hourswise/projects/project-overview";
import { blockingGaps } from "@/server/domain/documents";
import { requireWorkspace } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
    const { id } = await params;
    const { services } = await requireWorkspace();
    const project = (await services.projects.overview(id))?.project;
    return { title: project?.name ?? "Project" };
}

export default async function ProjectPage({
    params,
    searchParams,
}: {
    params: Promise<{ id: string }>;
    searchParams: Promise<{ created?: string; updated?: string; warn?: string; approved?: string; restored?: string }>;
}) {
    const [{ id }, { created, updated, warn, approved, restored }] = await Promise.all([params, searchParams]);
    const { company, services, user, isPm } = await requireWorkspace();
    const viewer = { userId: user.id, company, role: company.role };
    const [overview, view, summary, steps, attention, gaps] = await Promise.all([
        services.projects.overview(id),
        services.plans.view(id, company),
        services.insights.summary(id, viewer),
        services.insights.nextSteps(id, viewer),
        services.home.attentionFor(company, id, { isPm, userId: user.id }),
        services.documents.gaps(id).catch(() => []),
    ]);
    // M06.05: gaps that block the start show in the overview's Needs attention.
    const blocking = blockingGaps(gaps);
    if (!overview) {
        // A deleted project, or one this person can't see (M05.10).
        if ((await services.projects.availability(id)) === "deleted") redirect(`/projects/unavailable`);
        notFound();
    }
    const p = overview.project;
    const health = await services.health.forProject(p, company);
    // Communication Window (Spec D M13.07) on client projects.
    const window =
        p.kind === "client"
            ? await services.governance
                  .window(company, p.id, (await services.availability.mine(company, user.id).catch(() => null))?.timezone ?? company.timezone ?? null)
                  .catch(() => null)
            : null;
    // The client portal shows a snapshot of this status (Spec D M14.02), refreshed when the team looks.
    if (p.kind === "client" && !p.archivedAt) await services.portal.recordStatus(p.id, health, p.clientStatusHidden);
    const owners = view?.owners ?? [];
    const names = Object.fromEntries(owners.map((o) => [o.userId, o.name]));
    const leadsIt = owners.some((o) => o.userId === user.id && o.role === "pm");
    const canManage = company.role === "admin" || leadsIt;

    return (
        <ProjectOverview
            project={p}
            setupItems={overview.setup}
            contacts={overview.contacts}
            documents={overview.documents}
            banner={created ? "created" : approved ? "approved" : restored ? "restored" : updated ? "updated" : null}
            warning={warn ?? null}
            plan={{
                itemCount: view?.items.filter((i) => i.type !== "phase" && i.review === null).length ?? 0,
                phases: (view?.items ?? [])
                    .filter((i) => i.type === "phase" && i.review === null)
                    .map((ph) => ({
                        id: ph.id,
                        title: ph.title,
                        startDate: view!.phaseSpans[ph.id]?.startDate ?? null,
                        endDate: view!.phaseSpans[ph.id]?.endDate ?? null,
                    })),
                start: view?.span.start ?? null,
                end: view?.span.end ?? null,
                criticalCount: view?.critical.length ?? 0,
                baseline: view?.baseline ? { version: view.baseline.version, approvedAt: view.baseline.approvedAt } : null,
                outstanding: view?.baseline ? view.check.outstanding : [],
            }}
            extras={{
                health,
                healthNote: p.healthNote
                    ? { text: p.healthNote.text, byName: p.healthNote.by ? (names[p.healthNote.by] ?? null) : null, at: p.healthNote.at }
                    : null,
                pmNames: owners.filter((o) => o.role === "pm").map((o) => o.name),
                owners: names,
                summary: summary ?? {
                    content: null,
                    createdAt: null,
                    outOfDate: false,
                    ai: { available: false, message: "The summary couldn't load. Refresh to try again." },
                },
                steps: steps ?? { steps: [], byAi: false, outOfDate: false, createdAt: null, ai: { available: false, message: null } },
                attention: [
                    ...(blocking
                        ? [
                              {
                                  key: "gaps_block_start",
                                  title: `${blocking} ${blocking === 1 ? "gap blocks" : "gaps block"} the start`,
                                  detail: "Answer them, or ask the client, before work starts.",
                                  action: { label: "Review gaps", href: `/projects/${id}/documents?tab=gaps` },
                              },
                          ]
                        : []),
                    ...attention.map((a) => ({ key: a.key, title: a.title, detail: a.detail, action: a.action })),
                ],
                canManage,
                canSeeBudget: p.canSeeBudget,
                archivedAt: p.archivedAt,
                overlap: window ? overlapText(window) : null,
            }}
        />
    );
}
