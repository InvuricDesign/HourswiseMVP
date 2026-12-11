import type { Metadata } from "next";
import { MyWorkEmpty } from "@/components/hourswise/empty-screens";
import { MyWorkList } from "@/components/hourswise/my-work";
import { todayIn } from "@/lib/time-zones";
import { staleLabel } from "@/server/domain/check-in";
import { myWorkGroups } from "@/server/domain/coordination";
import { staleFor } from "@/server/services/check-in-service";
import { PlanService } from "@/server/services/plan-service";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "My work" };

/**
 * My work (Spec A M04.04, Spec C M08 and M09): the tasks and action items you own, in Today, Upcoming, Waiting on
 * others and Later. Today follows the PMs' Priority Board order (Ankit, 8 Dec 2026). Today's check-in and stale flags show too.
 */
export default async function MyWorkPage() {
    const { user, company, services } = await requireWorkspace();
    const [items, actions, checkIn] = await Promise.all([
        services.plans.assignedTo(user.id, company.id),
        services.coordination.myActions(company, user.id).catch(() => []),
        services.checkIns.mine({ user, company }).catch(() => null),
    ]);
    const pendingCheckIn =
        checkIn && checkIn.open && checkIn.status !== "submitted" ? { dayLabel: checkIn.dayLabel, missed: checkIn.status === "missed" } : null;
    const rows = await services.projects.rows(company.id);
    // Requests I'm chasing (Spec D M04.04): client actions on the client projects I lead.
    const led = rows.filter((r) => !r.archivedAt && r.pmIds.includes(user.id)).map((r) => ({ id: r.id, name: r.name }));
    const chasing = led.length ? await services.coordination.chasing(company, led).catch(() => []) : [];
    if (!items.length && !actions.length && !chasing.length) return <MyWorkEmpty />;
    const today = todayIn(company.timezone ?? null);
    const projectIds = [...new Set([...items.map((i) => i.projectId), ...actions.map((a) => a.projectId)])];
    const [activity, order] = await Promise.all([
        services.checkIns.activity(projectIds),
        services.coordination.orderFor(company, projectIds).catch(() => new Map<string, number>()),
    ]);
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
    const work = [
        ...items.map((i) => ({ ...i, kind: "task" as const, dueDate: i.endDate })),
        ...actions.map((a) => ({
            kind: "action" as const,
            id: a.id,
            projectId: a.projectId,
            projectName: a.projectName,
            title: a.title,
            dueDate: a.dueDate,
            status: a.status,
        })),
    ];
    const groups = myWorkGroups(work, order, today, PlanService.calendarFor(company.settings).calendar);
    return (
        <MyWorkList
            groups={groups}
            today={today}
            stale={stale}
            checkIn={pendingCheckIn}
            chasing={chasing.map((c) => ({
                id: c.id,
                projectId: c.projectId,
                projectName: c.projectName,
                title: c.title,
                ownerLabel: c.ownerLabel,
                dueDate: c.dueDate,
                status: c.status,
                daysOverdue: c.daysOverdue,
            }))}
        />
    );
}
