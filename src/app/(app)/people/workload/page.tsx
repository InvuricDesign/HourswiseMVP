import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageFrame } from "@/components/hourswise/app-shell";
import { ErrorState } from "@/components/hourswise/states";
import { WorkloadScreen } from "@/components/hourswise/workload/workload-screen";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Workload" };

/**
 * People, Workload (Spec C M12.03, M12.04): Admins and Internal Leadership see everyone; PMs see the people on
 * projects they lead. Each person's load counts all their projects; work the viewer can't see shows as hours only.
 */
export default async function PeopleWorkloadPage({ searchParams }: { searchParams: Promise<{ weeks?: string }> }) {
    const { weeks } = await searchParams;
    const { user, company, seesPeople, services } = await requireWorkspace();
    if (!seesPeople) redirect("/home");
    const directory = await services.people.directory(company.id);
    if (!directory)
        return (
            <PageFrame title="Workload">
                <ErrorState message="We couldn't load the people in this workspace. Refresh to try again." />
            </PageFrame>
        );
    const wide = company.role === "admin" || company.role === "leadership";
    const led = new Set((directory.members.find((m) => m.userId === user.id)?.projects ?? []).filter((p) => p.role === "pm").map((p) => p.id));
    const people = directory.members
        .filter((m) => m.status === "active" && m.role !== "leadership" && (wide || m.projects.some((p) => led.has(p.id) && p.role !== "client")))
        .map((m) => ({ userId: m.userId, name: m.name ?? m.email }));
    const count = weeks === "8" ? 8 : 4;
    const view = await services.workload.forPeople(company, people, count);
    return (
        <PageFrame
            title="Workload"
            description={
                wide ? "Everyone's booked hours per week across all projects." : "The people on projects you lead, with their load across all their projects."
            }
        >
            <WorkloadScreen view={view} weekCount={count} baseHref="/people/workload" />
        </PageFrame>
    );
}
