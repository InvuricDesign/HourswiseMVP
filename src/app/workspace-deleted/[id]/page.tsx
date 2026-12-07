import type { Metadata } from "next";
import { WorkspaceDeleted } from "@/components/hourswise/settings/workspace-deleted";
import { requireVerifiedUser } from "@/server/session";

export const metadata: Metadata = { title: "Workspace deleted" };

const RESTORE_DAYS = 30;

/**
 * What people see when their workspace was deleted (M02.07.S2): a plain message, Restore for Admins
 * within 30 days, and a way on to their other workspaces or a new one.
 */
export default async function WorkspaceDeletedPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const { user, services } = await requireVerifiedUser();
    const memberships = await services.workspaces.memberships();
    const deleted = memberships.find((m) => m.companyId === id && m.deletedAt);
    const restoreBy = deleted?.deletedAt ? new Date(new Date(deleted.deletedAt).getTime() + RESTORE_DAYS * 24 * 3600 * 1000) : null;

    return (
        <WorkspaceDeleted
            email={user.email}
            workspace={
                deleted && restoreBy
                    ? {
                          id: deleted.companyId,
                          name: deleted.companyName,
                          isAdmin: deleted.kind === "internal" && deleted.role === "admin",
                          restoreBy: restoreBy.toISOString(),
                          canRestore: restoreBy.getTime() > Date.now(),
                      }
                    : null
            }
            others={memberships
                .filter((m) => !m.deletedAt)
                .map((m) => ({ id: m.companyId, name: m.kind === "client" ? `${m.companyName} (client portal)` : m.companyName }))}
        />
    );
}
