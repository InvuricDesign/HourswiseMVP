"use client";

import { useState, useTransition } from "react";
import { Calendar, Plus, Trash01 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { addLeaveAction, removeLeaveAction, saveAvailabilityAction } from "@/app/(app)/execution-actions";
import { Button } from "@/components/base/buttons/button";
import { PageFrame } from "@/components/hourswise/app-shell";
import { FormAlert } from "@/components/hourswise/forms";
import { WEEKDAYS } from "@/lib/countries";
import { type Availability, LEAVE_KINDS, LEAVE_KIND_LABELS, type LeaveEntry, type LeaveKind, leaveLabel } from "@/server/domain/availability";
import { cx } from "@/utils/cx";

const DAY_LABEL: Record<(typeof WEEKDAYS)[number], string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };
const field =
    "h-10 w-full rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand disabled:bg-disabled_subtle disabled:text-disabled";
const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again." };
const hoursOf = (h: { start: string; end: string }) => {
    const [a, b] = [h.start, h.end].map((t) => Number(t.slice(0, 2)) + Number(t.slice(3, 5)) / 60);
    return Math.max(1, Math.round((b - a) * 2) / 2);
};

/**
 * Availability and leave (M12.01): working days and hours, role title, and leave. Leave skips check-ins, removes
 * capacity, and tells the PM about work due while the person is away.
 */
export const AvailabilityScreen = ({
    person,
    people,
    availability,
    leave,
    workspace,
    canEditPattern,
    today,
    preview = false,
}: {
    person: { userId: string; name: string; isMe: boolean };
    people: { userId: string; name: string }[];
    availability: Availability;
    leave: LeaveEntry[];
    workspace: { workingDays: (typeof WEEKDAYS)[number][]; hours: { start: string; end: string }; timezone: string | null };
    canEditPattern: boolean;
    today: string;
    preview?: boolean;
}) => {
    const router = useRouter();
    const defaultDays = workspace.workingDays.map((d) => WEEKDAYS.indexOf(d));
    const [days, setDays] = useState<number[]>(availability.workingDays ?? defaultDays);
    const [hours, setHours] = useState(String(availability.hoursPerDay ?? hoursOf(workspace.hours)));
    const [role, setRole] = useState(availability.roleTitle ?? "");
    const [patternMsg, setPatternMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const [leaveMsg, setLeaveMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const [from, setFrom] = useState(today);
    const [to, setTo] = useState(today);
    const [half, setHalf] = useState(false);
    const [kind, setKind] = useState<LeaveKind>("leave");
    const [note, setNote] = useState("");
    const [pending, start] = useTransition();

    const savePattern = () =>
        start(async () => {
            if (preview) return setPatternMsg({ tone: "error", text: "This is a preview. Nothing is saved." });
            const same = [...days].sort().join() === [...defaultDays].sort().join();
            const r = await saveAvailabilityAction({
                userId: person.userId,
                workingDays: same ? null : days,
                hoursPerDay: Number(hours) || null,
                timezone: availability.timezone,
                roleTitle: role.trim() || null,
            }).catch(() => unreachable);
            setPatternMsg(r.ok ? { tone: "success", text: "Saved." } : { tone: "error", text: r.message });
            if (r.ok) router.refresh();
        });
    const add = () =>
        start(async () => {
            if (preview) return setLeaveMsg({ tone: "error", text: "This is a preview. Nothing is saved." });
            const r = await addLeaveAction({
                userId: person.userId,
                fromDate: from,
                toDate: half ? from : to,
                halfDay: half,
                kind,
                note: note.trim() || null,
            }).catch(() => unreachable);
            setLeaveMsg(r.ok ? { tone: "success", text: r.message ?? "Saved." } : { tone: "error", text: r.message });
            if (r.ok) {
                setNote("");
                router.refresh();
            }
        });
    const remove = (id: string) =>
        start(async () => {
            if (preview) return setLeaveMsg({ tone: "error", text: "This is a preview. Nothing is saved." });
            const r = await removeLeaveAction(id).catch(() => unreachable);
            setLeaveMsg(r.ok ? { tone: "success", text: "Removed." } : { tone: "error", text: r.message });
            if (r.ok) router.refresh();
        });

    const upcoming = leave.filter((l) => l.toDate >= today);
    const past = leave.filter((l) => l.toDate < today);

    return (
        <PageFrame
            title="Availability and leave"
            description={
                person.isMe
                    ? "When you work and when you're away. Leave skips your check-ins and shows your PM what's due."
                    : `When ${person.name} works and when they're away.`
            }
        >
            <div className="flex max-w-3xl flex-col gap-6">
                {people.length > 0 && (
                    <label className="flex max-w-sm hw-rise flex-col gap-1.5 text-sm">
                        <span className="font-medium text-secondary">Whose availability</span>
                        <select className={field} value={person.userId} onChange={(e) => router.push(`/my-availability?person=${e.target.value}`)}>
                            {people.map((p) => (
                                <option key={p.userId} value={p.userId}>
                                    {p.name}
                                </option>
                            ))}
                        </select>
                    </label>
                )}

                <section className="hw-rise rounded-xl border border-secondary p-5">
                    <h2 className="font-display text-md font-semibold text-primary">Working pattern</h2>
                    <p className="mb-4 text-sm text-tertiary">Starts from the workspace's working time. Workload and check-ins use it.</p>
                    {patternMsg && (
                        <div className="mb-3">
                            <FormAlert tone={patternMsg.tone}>{patternMsg.text}</FormAlert>
                        </div>
                    )}
                    <fieldset className="mb-4" disabled={!canEditPattern}>
                        <legend className="mb-1.5 text-sm font-medium text-secondary">Working days</legend>
                        <div className="flex flex-wrap gap-2">
                            {WEEKDAYS.map((d, i) => (
                                <button
                                    key={d}
                                    type="button"
                                    aria-pressed={days.includes(i)}
                                    disabled={!canEditPattern}
                                    onClick={() => setDays((x) => (x.includes(i) ? x.filter((y) => y !== i) : [...x, i]))}
                                    className={cx(
                                        "h-9 w-12 rounded-lg text-sm font-semibold ring-1 transition disabled:opacity-70",
                                        days.includes(i)
                                            ? "bg-brand-primary text-brand-secondary ring-brand-200"
                                            : "text-tertiary ring-secondary hover:bg-primary_hover",
                                    )}
                                >
                                    {DAY_LABEL[d]}
                                </button>
                            ))}
                        </div>
                    </fieldset>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <label className="flex flex-col gap-1.5 text-sm">
                            <span className="font-medium text-secondary">Hours per working day</span>
                            <input
                                type="number"
                                min={1}
                                max={24}
                                step={0.5}
                                className={field}
                                value={hours}
                                disabled={!canEditPattern}
                                onChange={(e) => setHours(e.target.value)}
                            />
                        </label>
                        <label className="flex flex-col gap-1.5 text-sm">
                            <span className="font-medium text-secondary">Role title</span>
                            <input
                                className={field}
                                value={role}
                                maxLength={80}
                                disabled={!canEditPattern}
                                onChange={(e) => setRole(e.target.value)}
                                placeholder="For example: Designer"
                            />
                        </label>
                    </div>
                    {canEditPattern ? (
                        <div className="mt-4 flex justify-end">
                            <Button size="sm" color="secondary" isLoading={pending} onClick={savePattern} isDisabled={days.length === 0}>
                                Save working pattern
                            </Button>
                        </div>
                    ) : (
                        <p className="mt-3 text-xs text-quaternary">Only {person.name} or an Admin changes this.</p>
                    )}
                </section>

                <section className="hw-rise rounded-xl border border-secondary p-5" style={{ animationDelay: "60ms" }}>
                    <h2 className="font-display text-md font-semibold text-primary">Leave</h2>
                    <p className="mb-4 text-sm text-tertiary">Check-ins pause on these days. If work is due then, the project's PM is told.</p>
                    {leaveMsg && (
                        <div className="mb-3">
                            <FormAlert tone={leaveMsg.tone}>{leaveMsg.text}</FormAlert>
                        </div>
                    )}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                        <label className="flex flex-col gap-1.5 text-sm">
                            <span className="font-medium text-secondary">From</span>
                            <input
                                type="date"
                                className={field}
                                value={from}
                                onChange={(e) => (setFrom(e.target.value), e.target.value > to && setTo(e.target.value))}
                            />
                        </label>
                        <label className="flex flex-col gap-1.5 text-sm">
                            <span className="font-medium text-secondary">To</span>
                            <input type="date" className={field} value={half ? from : to} min={from} disabled={half} onChange={(e) => setTo(e.target.value)} />
                        </label>
                        <label className="flex flex-col gap-1.5 text-sm">
                            <span className="font-medium text-secondary">Type</span>
                            <select className={field} value={kind} onChange={(e) => setKind(e.target.value as LeaveKind)}>
                                {LEAVE_KINDS.map((k) => (
                                    <option key={k} value={k}>
                                        {LEAVE_KIND_LABELS[k]}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="flex items-end gap-2 pb-2.5 text-sm text-secondary">
                            <input
                                type="checkbox"
                                checked={half}
                                onChange={(e) => setHalf(e.target.checked)}
                                className="size-4 accent-[var(--color-brand-600)]"
                            />{" "}
                            Half day
                        </label>
                    </div>
                    <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
                        <label className="flex flex-1 flex-col gap-1.5 text-sm">
                            <span className="font-medium text-secondary">Note (optional)</span>
                            <input
                                className={field}
                                value={note}
                                maxLength={300}
                                onChange={(e) => setNote(e.target.value)}
                                placeholder="Visible to your team"
                            />
                        </label>
                        <Button iconLeading={Plus} isLoading={pending} onClick={add}>
                            Add leave
                        </Button>
                    </div>

                    <div className="mt-5">
                        {upcoming.length === 0 ? (
                            <p className="flex items-center gap-2 text-sm text-tertiary">
                                <Calendar className="size-4 text-fg-quaternary" /> No leave coming up.
                            </p>
                        ) : (
                            <ul className="flex flex-col divide-y divide-secondary rounded-xl ring-1 ring-secondary">
                                {upcoming.map((l) => (
                                    <li key={l.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                                        <Calendar className="size-4 shrink-0 text-fg-quaternary" />
                                        <span className="flex-1">
                                            <span className="font-medium text-primary">{leaveLabel(l)}</span>
                                            <span className="text-tertiary">
                                                {"  "}
                                                {LEAVE_KIND_LABELS[l.kind]}
                                                {l.halfDay ? ", half day" : ""}
                                                {l.note ? `, ${l.note}` : ""}
                                            </span>
                                        </span>
                                        <button
                                            type="button"
                                            aria-label={`Remove leave ${leaveLabel(l)}`}
                                            disabled={pending}
                                            onClick={() => remove(l.id)}
                                            className="rounded-lg p-1.5 text-fg-quaternary hover:bg-primary_hover hover:text-fg-error-primary"
                                        >
                                            <Trash01 className="size-4" />
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                        {past.length > 0 && <p className="mt-2 text-xs text-quaternary">{past.length} earlier this month.</p>}
                    </div>
                </section>
            </div>
        </PageFrame>
    );
};
