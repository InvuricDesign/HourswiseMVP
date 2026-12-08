import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { type CapturePrefill, ChangeCaptureForm } from "@/components/hourswise/changes/change-capture-form";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { todayIn } from "@/lib/time-zones";
import { isReadOnly } from "@/server/domain/project";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "New change request" };

const isId = (v?: string) => !!v && /^[0-9a-f-]{36}$/i.test(v);

/**
 * New change request (Spec C M11.01). ?entry= comes from a meeting or decision in the log; ?doc=&title=&detail=
 * from What changed between document versions. A plan edit raises its request directly from the plan.
 */
export default async function NewChangePage({
    params,
    searchParams,
}: {
    params: Promise<{ id: string }>;
    searchParams: Promise<{ entry?: string; doc?: string; title?: string; detail?: string }>;
}) {
    const [{ id }, q] = await Promise.all([params, searchParams]);
    if (!isId(id)) notFound();
    const { user, company, services } = await requireWorkspace();
    const [overview, team] = await Promise.all([services.projects.overview(id), services.people.team(id)]);
    if (!overview) notFound();
    let prefill: CapturePrefill | null = null;
    if (isId(q.entry)) {
        const entry = (await services.coordination.log(id)).entries.find((e) => e.id === q.entry);
        if (entry)
            prefill = {
                title: entry.title.slice(0, 200),
                description: [entry.context, entry.notes].filter(Boolean).join("\n\n").slice(0, 5000),
                source: "meeting",
                sourceDocumentId: null,
                sourceLogEntryId: entry.id,
                sourceLabel: `From the ${entry.kind} "${entry.title}" in the log.`,
            };
    } else if (isId(q.doc)) {
        const doc = overview.documents.find((d) => d.id === q.doc);
        if (doc)
            prefill = {
                title: (q.title ?? "").slice(0, 200),
                description: (q.detail ?? "").slice(0, 2000),
                source: "document",
                sourceDocumentId: doc.id,
                sourceLogEntryId: null,
                sourceLabel: `From What changed in ${doc.fileName}.`,
            };
    }
    const people = (team?.members ?? []).filter((m) => m.active).map((m) => ({ userId: m.userId, name: m.name ?? m.email, role: m.role }));
    return (
        <>
            <ProjectHeader projectId={id} projectName={overview.project.name} active="changes" archived={isReadOnly(overview.project)} />
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 pt-8 pb-16 lg:px-8">
                <div className="hw-rise">
                    <a href={`/projects/${id}/changes`} className="text-sm font-semibold text-tertiary hover:text-secondary">
                        Changes
                    </a>
                    <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">New change request</h1>
                    <p className="text-md text-tertiary">Capture it now, from wherever it came up. It stays internal until you send it to the client.</p>
                </div>
                <ChangeCaptureForm projectId={id} people={people} today={todayIn(company.timezone ?? null)} me={user.id} prefill={prefill} />
            </div>
        </>
    );
}
