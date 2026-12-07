import type { Metadata } from "next";
import { PageFrame } from "@/components/hourswise/app-shell";
import { LeaveWorkspace } from "@/components/hourswise/people/leave-workspace";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Leave workspace" };

/** M03.07: a person leaves a workspace themselves. The last Admin can't. */
export default async function LeaveWorkspacePage() {
    const { user, company, services } = await requireWorkspace();
    const [footprint, directory] = await Promise.all([services.people.footprint(company.id, user.id), services.people.directory(company.id)]);
    // Who can take over a project: active teammates who aren't read only. Team Members can't read the directory, so they pick from the project's own team.
    const teams = await Promise.all(footprint.filter((f) => f.onlyPm).map(async (f) => [f.projectId, await services.people.team(f.projectId)] as const));
    const candidates = Object.fromEntries(
        teams.map(([id, team]) => [
            id,
            (team?.members ?? [])
                .filter((m) => m.userId !== user.id && m.role !== "client" && m.active)
                .map((m) => ({ userId: m.userId, name: m.name ?? m.email }))
                .concat(
                    (team?.candidates ?? []).filter((c) => c.kind === "internal" && c.role !== "leadership").map((c) => ({ userId: c.userId, name: c.name })),
                ),
        ]),
    );
    const lastAdmin = company.role === "admin" && (directory?.members ?? []).filter((m) => m.role === "admin" && m.status === "active").length <= 1;

    return (
        <PageFrame
            title={`Leave ${company.name}`}
            description="You'll lose access to this workspace. Your other workspaces are not affected, and everything you did keeps your name."
        >
            <LeaveWorkspace workspaceName={company.name} lastAdmin={lastAdmin} footprint={footprint} candidates={candidates} />
        </PageFrame>
    );
}
