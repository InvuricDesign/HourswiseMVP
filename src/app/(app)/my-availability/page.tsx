import type { Metadata } from "next";
import { AvailabilityScreen } from "@/components/hourswise/availability/availability-screen";
import { todayIn } from "@/lib/time-zones";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Availability and leave" };

/**
 * Availability and leave (Spec C M12.01). Everyone manages their own; Admins can manage anyone's, and PMs the
 * people on projects they lead (?person=).
 */
export default async function AvailabilityPage({ searchParams }: { searchParams: Promise<{ person?: string }> }) {
    const { person } = await searchParams;
    const { user, company, config, services } = await requireWorkspace();
    const directory =
        company.role === "member" && !(await services.projects.rows(company.id)).some((p) => p.pmIds.includes(user.id))
            ? null
            : await services.people.directory(company.id);
    const me = directory?.members.find((m) => m.userId === user.id);
    const led = new Set((me?.projects ?? []).filter((p) => p.role === "pm").map((p) => p.id));
    const people = (directory?.members ?? [])
        .filter(
            (m) =>
                m.status === "active" &&
                m.role !== "leadership" &&
                (m.userId === user.id || company.role === "admin" || m.projects.some((p) => led.has(p.id) && p.role !== "client")),
        )
        .map((m) => ({ userId: m.userId, name: m.name ?? m.email }));
    const target = person && people.some((p) => p.userId === person) ? person : user.id;
    const [availability, leave] = await Promise.all([
        services.availability.availability(company.id, [target]),
        services.availability.leave(company.id, { userIds: [target], from: todayIn(company.timezone ?? null).slice(0, 8) + "01" }),
    ]);
    const name = target === user.id ? (user.fullName ?? user.email) : (people.find((p) => p.userId === target)?.name ?? "Someone");
    return (
        <AvailabilityScreen
            person={{ userId: target, name, isMe: target === user.id }}
            people={people.length > 1 ? people : []}
            availability={availability[0] ?? { userId: target, workingDays: null, hoursPerDay: null, timezone: null, roleTitle: null }}
            leave={leave}
            workspace={{ workingDays: config.workTime.workingDays, hours: config.workTime.workingHours, timezone: company.timezone ?? null }}
            canEditPattern={target === user.id || company.role === "admin"}
            today={todayIn(company.timezone ?? null)}
        />
    );
}
