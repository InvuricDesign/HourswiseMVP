import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { AppShell } from "@/components/hourswise/app-shell";
import { SIDEBAR_COOKIE } from "@/components/hourswise/sidebar-cookie";
import { ROLE_LABELS } from "@/server/domain/invitation";
import { requireWorkspace } from "@/server/session";
import { markNotificationsReadAction, signOutAction, switchWorkspaceAction } from "./actions";

export default async function AppLayout({ children }: { children: ReactNode }) {
    const { user, company, memberships, canCreateProjects, isPm, services } = await requireWorkspace();
    const [projects, cookieStore, inbox, unread] = await Promise.all([
        services.projects.list(company.id),
        cookies(),
        services.notifications.inbox(company.id, 30),
        services.notifications.unreadCount(company.id),
    ]);

    return (
        <AppShell
            user={{ fullName: user.fullName, email: user.email }}
            company={{ name: company.name, role: company.role, logoUrl: company.logoUrl, canCreateProjects, isPm }}
            memberships={memberships.map((m) => ({
                id: m.companyId,
                name: m.companyName,
                kind: m.kind,
                detail: m.deletedAt
                    ? "Deleted"
                    : m.kind === "client"
                      ? `Client portal${m.clientOrgName ? `, ${m.clientOrgName}` : ""}`
                      : (ROLE_LABELS[m.role] ?? "Member"),
                unread: m.unread,
                current: m.companyId === company.id,
            }))}
            onSwitchWorkspace={switchWorkspaceAction}
            projects={projects.map((p) => ({ id: p.id, name: p.name }))}
            onSignOut={signOutAction}
            initialCollapsed={cookieStore.get(SIDEBAR_COOKIE)?.value === "collapsed"}
            notifications={inbox.map((n) => ({ id: n.id, title: n.title, body: n.body, link: n.link, readAt: n.readAt, createdAt: n.createdAt }))}
            unreadNotifications={unread}
            onMarkNotificationsRead={markNotificationsReadAction}
            supportEmail={process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@hourswise.com"}
        >
            {children}
        </AppShell>
    );
}
