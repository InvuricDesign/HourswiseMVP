import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/hourswise/app-shell";
import { SIDEBAR_COOKIE } from "@/components/hourswise/sidebar-cookie";
import { getCurrentUser } from "@/server/auth/service";
import { listMyCompanies } from "@/server/companies/service";
import { signOutAction } from "./actions";

export default async function AppLayout({ children }: { children: ReactNode }) {
    const user = await getCurrentUser();
    if (!user) redirect("/log-in");
    if (!user.emailVerified) redirect("/verify-email");

    const companies = await listMyCompanies();
    // No workspace yet: send them through company setup (W01 TF02).
    if (companies.length === 0) redirect("/welcome");

    const company = companies[0];
    const sidebarCollapsed = (await cookies()).get(SIDEBAR_COOKIE)?.value === "collapsed";

    return (
        <AppShell
            user={{ fullName: user.fullName, email: user.email }}
            company={{ name: company.name, role: company.role }}
            onSignOut={signOutAction}
            initialCollapsed={sidebarCollapsed}
        >
            {children}
        </AppShell>
    );
}
