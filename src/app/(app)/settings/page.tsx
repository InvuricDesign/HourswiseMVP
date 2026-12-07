import { redirect } from "next/navigation";
import { after } from "next/server";
import { PageFrame } from "@/components/hourswise/app-shell";
import { SettingsScreen } from "@/components/hourswise/settings/settings-screen";
import { countryOptions } from "@/lib/countries";
import { INDUSTRIES, SIZE_BANDS } from "@/server/services/workspace-service";
import { requireWorkspace } from "@/server/session";

/** Settings is for Workspace Admins only (Spec A M02, Product Definition 6). */
export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
    const { company, services } = await requireWorkspace();
    if (company.role !== "admin") redirect("/home");
    // Getting started: "Review workspace settings" ticks itself once the Admin opens Settings (M04.02).
    after(() =>
        services.home.settingsReviewed(company.id).then(
            () => undefined,
            () => undefined,
        ),
    );
    const [{ tab }, o] = await Promise.all([searchParams, services.admin.overview(company)]);

    return (
        <PageFrame title="Settings" description={`Workspace settings for ${o.company.name}. New projects start with these defaults.`}>
            <SettingsScreen
                initialTab={tab}
                data={{
                    company: {
                        name: o.company.name,
                        website: o.company.website,
                        country: o.company.country,
                        industry: o.company.industry,
                        sizeBand: o.company.sizeBand,
                        logoUrl: o.company.logoUrl,
                    },
                    workTime: { workingDays: [...o.config.workTime.workingDays], workingHours: o.config.workTime.workingHours, timezone: o.company.timezone },
                    holidays: o.holidays.map((h) => ({ id: h.id, day: h.day, name: h.name })),
                    checkIns: o.config.checkIns,
                    governance: o.config.governance,
                    projects: o.config.projects,
                    members: o.members.map((m) => ({ userId: m.userId, name: m.name ?? m.email, role: m.role })),
                    ai: o.ai,
                    plan: o.plan ? { planName: o.plan.planName, items: o.plan.items } : null,
                    options: { countries: countryOptions(), industries: [...INDUSTRIES], sizeBands: [...SIZE_BANDS] },
                }}
            />
        </PageFrame>
    );
}
