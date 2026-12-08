import { normaliseItem } from "@/server/domain/plan";
import { WorkCalendar } from "@/server/domain/plan";
import { type WorkloadTask, forecastFlags, roleSummary, slips, varianceSeries, weekStarts, workload } from "@/server/domain/workload";
import type { VarianceView, WorkloadView } from "@/server/services/capacity-service";
import { P } from "./project-samples";

/** Sample workload, forecast and variance for the design gallery (Spec C Part 3). Invented names; nothing is sent. */
const today = new Date().toISOString().slice(0, 10);
const add = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export function workloadSample(weekCount: 4 | 8, empty = false): WorkloadView {
    const weeks = weekStarts(today, weekCount);
    const w = (n: number) => weeks[Math.min(n, weeks.length - 1)];
    const t = (
        id: string,
        title: string,
        owner: string,
        from: string,
        days: number,
        effort: number | null,
        project = P.flick,
        name = "Flick Connect",
        visible = true,
    ): WorkloadTask => ({
        id: visible ? id : null,
        projectId: visible ? project : null,
        projectName: visible ? name : null,
        title: visible ? title : null,
        ownerId: owner,
        type: "task",
        status: "in_progress",
        startDate: from,
        endDate: add(from, days),
        effortHours: effort,
        visible,
    });
    const people = empty
        ? []
        : [
              { userId: "u3", name: "Priya Nair", roleTitle: "Designer", workingDays: null, hoursPerDay: 8 },
              { userId: "u4", name: "Ananya Iyer", roleTitle: "Designer", workingDays: null, hoursPerDay: 8 },
              { userId: "u2", name: "Dev Menon", roleTitle: "Developer", workingDays: null, hoursPerDay: 8 },
              { userId: "u1", name: "Asha Rao", roleTitle: null, workingDays: null, hoursPerDay: 6 },
          ];
    const tasks = [
        t("t1", "Checkout page design", "u3", w(0), 4, 30),
        t("t2", "Icon set", "u3", w(0), 4, null),
        t("x1", "", "u3", w(1), 4, 15, "", "", false),
        t("t3", "Checkout design review", "u3", w(2), 4, 52),
        t("t4", "Style guide", "u4", w(0), 9, 24),
        t("t5", "Build checkout", "u2", w(1), 11, 60),
        t("t6", "QA round 1", "u2", w(2), 4, 30),
        t("t7", "Help centre copy", "u1", w(0), 4, 12),
    ];
    const leave = [{ id: "l", userId: "u4", fromDate: w(3), toDate: add(w(3), 3), halfDay: false, kind: "leave" as const, note: null, createdBy: null }];
    const rows = workload({ people, tasks, leave, holidays: [], workspaceDays: [0, 1, 2, 3, 4], weeks });
    const roles = roleSummary(rows);
    return {
        weeks,
        rows,
        roles,
        flags: forecastFlags(
            rows,
            roles,
            empty ? [] : [{ id: "u", projectId: P.flick, projectName: "Flick Connect", title: "Payment error states", startDate: add(w(1), 2) }],
            today,
        ),
        canReassign: true,
        aiAvailable: true,
        assignees: rows.map((r) => ({
            userId: r.person.userId,
            name: r.person.name,
            roleTitle: r.person.roleTitle,
            percent: r.cells[0].percent,
            level: r.cells[0].level,
            onLeave: r.cells[0].leaveDays > 0,
        })),
    };
}

export function varianceSample(empty = false): VarianceView {
    if (empty) return { versions: [], version: null, series: [], slips: [], forecastEnd: null, baselineEnd: null, daysLate: null };
    const cal = new WorkCalendar();
    const start = add(today, -42);
    const items = Array.from({ length: 8 }, (_, n) =>
        normaliseItem({ id: `t${n}`, type: "task", title: `Task ${n + 1}`, startDate: add(start, n * 7), endDate: add(start, n * 7 + 6) }),
    );
    const base = {
        items: [...items, normaliseItem({ id: "m1", type: "milestone", title: "Design sign off", startDate: add(start, 20), endDate: add(start, 20) })],
        dependencies: [],
    };
    const current = {
        items: [
            ...items.map((i, n) => ({
                ...i,
                status: n < 4 ? ("done" as const) : n === 4 ? ("in_progress" as const) : ("not_started" as const),
                percentComplete: n === 4 ? 30 : null,
            })),
            normaliseItem({ id: "m1", type: "milestone", title: "Design sign off", startDate: add(start, 27), endDate: add(start, 27), ownerId: "u3" }),
        ],
        dependencies: [],
    };
    const updates = items.slice(0, 4).map((i, n) => ({ itemId: i.id, status: "done", percent: 100, at: `${add(start, n * 7 + 8)}T10:00:00Z` }));
    return {
        versions: [2, 1],
        version: 2,
        series: varianceSeries({ baseline: base, current, updates, today, cal }),
        slips: slips(base, current, cal).map((s) => ({ ...s, ownerName: "Priya Nair" })),
        forecastEnd: add(today, 25),
        baselineEnd: add(today, 18),
        daysLate: 5,
    };
}
