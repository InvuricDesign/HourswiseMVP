import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageFrame } from "@/components/hourswise/app-shell";
import { PeopleScreen } from "@/components/hourswise/people/people-screen";
import { ErrorState } from "@/components/hourswise/states";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "People" };

/** People (Spec A, M03): Admins manage; Internal Leadership and PMs view (Product Definition 6). */
export default async function PeoplePage({ searchParams }: { searchParams: Promise<{ invite?: string }> }) {
    const { user, company, seesPeople, isPm, services } = await requireWorkspace();
    if (!seesPeople) redirect("/home");
    const [{ invite }, directory, projects] = await Promise.all([searchParams, services.people.directory(company.id), services.projects.list(company.id)]);
    if (!directory) {
        return (
            <PageFrame title="People">
                <ErrorState message="We couldn't load the people in this workspace. Refresh to try again." />
            </PageFrame>
        );
    }

    const isAdmin = company.role === "admin";
    // PMs invite into the projects they manage; the database checks it again.
    const mine = isAdmin
        ? projects
        : projects.filter((p) => directory.members.find((m) => m.userId === user.id)?.projects.some((x) => x.id === p.id && x.role === "pm"));
    return (
        <PeopleScreen
            me={user.id}
            isAdmin={isAdmin}
            canInvite={isAdmin || isPm}
            members={directory.members}
            invites={directory.invites}
            requests={directory.requests}
            projects={mine.map((p) => ({ id: p.id, name: p.name }))}
            openInvite={invite === "1" && (isAdmin || isPm)}
        />
    );
}
