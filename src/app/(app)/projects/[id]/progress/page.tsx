import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProgressScreen } from "@/components/hourswise/check-ins/progress-screen";
import { FEED_TYPES, type FeedType } from "@/server/domain/check-in";
import { isReadOnly } from "@/server/domain/project";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Progress" };

type Search = { tab?: string; day?: string; from?: string; to?: string; person?: string; type?: string; version?: string };

/** Progress (Spec C M08): the feed for everyone on the project; check-in responses for its PMs and Admins. */
export default async function ProgressPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
    const [{ id }, q] = await Promise.all([params, searchParams]);
    if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
    const { user, company, services } = await requireWorkspace();
    const [overview, team] = await Promise.all([services.projects.overview(id), services.people.team(id)]);
    if (!overview) notFound();
    const isPm = company.role === "admin" || (team?.members ?? []).some((m) => m.userId === user.id && m.role === "pm");
    const person = q.person && /^[0-9a-f-]{36}$/i.test(q.person) ? q.person : null;
    const type = FEED_TYPES.includes(q.type as FeedType) ? (q.type as FeedType) : null;
    const seesVariance = isPm || company.role === "leadership";
    const data =
        q.tab === "variance" && seesVariance
            ? { tab: "variance" as const, variance: await services.variance.view(company, id, q.version ? Number(q.version) || null : null) }
            : q.tab === "check-ins" && isPm
              ? { tab: "check-ins" as const, responses: await services.checkIns.responses(company, id, q.day ?? null) }
              : {
                    tab: "feed" as const,
                    feed: await services.checkIns.feed(
                        company,
                        id,
                        { personId: person, types: type ? [type] : undefined, from: q.from ?? null, to: q.to ?? null },
                        isPm,
                    ),
                    filter: { personId: person, type },
                };
    return (
        <ProgressScreen
            projectId={id}
            projectName={overview.project.name}
            isPm={isPm}
            seesVariance={seesVariance}
            archived={isReadOnly(overview.project)}
            data={data}
        />
    );
}
