import { DevShell } from "./dev-shell";
import type { SettingsScreenData } from "@/components/hourswise/settings/settings-screen";
import { countryOptions } from "@/lib/countries";
import { WorkspaceConfig } from "@/server/domain/company";
import { INDUSTRIES, SIZE_BANDS } from "@/server/services/workspace-service";

/** Design review gallery (development only, blocked in production by the proxy). */
export default async function DevShellPage({ searchParams }: { searchParams: Promise<{ section?: string; collapsed?: string; tab?: string }> }) {
    const { section = "home", collapsed, tab } = await searchParams;
    const config = WorkspaceConfig.fromStored({ workingDays: ["mon", "tue", "wed", "thu", "fri"], checkInTime: "09:30", reportDay: "fri" });
    const settings: SettingsScreenData = {
        company: { name: "Invuric Technologies", website: "invuric.com", country: "IN", industry: INDUSTRIES[0], sizeBand: SIZE_BANDS[1], logoUrl: null },
        workTime: { workingDays: [...config.workTime.workingDays], workingHours: config.workTime.workingHours, timezone: "Asia/Kolkata" },
        holidays: [
            { id: "h1", day: "2027-01-26", name: "Republic Day" },
            { id: "h2", day: "2027-03-22", name: "Holi" },
            { id: "h3", day: "2027-08-15", name: "Independence Day" },
        ],
        checkIns: config.checkIns,
        governance: config.governance,
        projects: config.projects,
        members: [
            { userId: "u1", name: "Ankit Dev Dumra", role: "admin" },
            { userId: "u2", name: "Priya Shah", role: "member" },
            { userId: "u3", name: "Rahul Mehta", role: "member" },
        ],
        ai: { enabled: true, usedCredits: 12.5, limit: 100, topFeatures: [{ feature: "project_extraction", credits: 9, runs: 3 }, { feature: "plan_draft", credits: 3.5, runs: 2 }] },
        plan: { planName: "Free", items: [{ key: "active_projects", limit: 3, used: 1 }, { key: "ai_credits_per_month", limit: 100, used: 12.5 }, { key: "internal_seats", limit: 5, used: 3 }, { key: "file_size_mb", limit: 25, used: 0 }] },
        options: { countries: countryOptions(), industries: [...INDUSTRIES], sizeBands: [...SIZE_BANDS] },
    };
    return <DevShell section={section} collapsed={collapsed === "1"} settings={settings} settingsTab={tab} />;
}
