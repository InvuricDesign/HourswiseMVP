import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { AppShell } from "@/components/hourswise/app-shell";
import { SIDEBAR_COOKIE } from "@/components/hourswise/sidebar-cookie";
import { requireWorkspace } from "@/server/session";
import { signOutAction } from "./actions";

export default async function AppLayout({ children }: { children: ReactNode }) {
    const { user, company, services } = await requireWorkspace();
    const [projects, cookieStore] = await Promise.all([services.projects.list(company.id), cookies()]);

    return (
        <AppShell
            user={{ fullName: user.fullName, email: user.email }}
            company={{ name: company.name, role: company.role }}
            projects={projects.map((p) => ({ id: p.id, name: p.name }))}
            onSignOut={signOutAction}
            initialCollapsed={cookieStore.get(SIDEBAR_COOKIE)?.value === "collapsed"}
        >
            {children}
        </AppShell>
    );
}
