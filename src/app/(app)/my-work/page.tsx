import type { Metadata } from "next";
import { MyWorkEmpty } from "@/components/hourswise/empty-screens";
import { MyWorkList } from "@/components/hourswise/my-work";
import { todayIn } from "@/lib/time-zones";
import { staleLabel } from "@/server/domain/check-in";
import { staleFor } from "@/server/services/check-in-service";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "My work" };

/** My work (M07.06, Spec C M08): the work you own, with today's check-in and stale flags (M08.06). */
export default async function MyWorkPage() {
    const { user, company, services } = await requireWorkspace();
    const [items, checkIn] = await Promise.all([services.plans.assignedTo(user.id, company.id), services.checkIns.mine({ user, company }).catch(() => null)]);
    const pendingCheckIn = checkIn && checkIn.open && checkIn.status !== "submitted" ? { dayLabel: checkIn.dayLabel, missed: checkIn.status === "missed" } : null;
    if (!items.length) return <MyWorkEmpty />;
    const today = todayIn(company.timezone ?? null);
    const projectIds = [...new Set(items.map((i) => i.projectId))];
    const [rows, activity] = await Promise.all([services.projects.rows(company.id), services.checkIns.activity(projectIds)]);
    const settings = new Map(rows.map((r) => [r.id, r.healthSettings]));
    const stale: Record<string, string> = {};
    for (const id of projectIds)
        for (const f of staleFor(
            items.filter((i) => i.projectId === id),
            activity,
            settings.get(id),
            company.settings,
            today,
        ))
            stale[f.itemId] = staleLabel(f);
    return <MyWorkList items={items} today={today} stale={stale} checkIn={pendingCheckIn} />;
}
