"use client";

import { useState, useTransition } from "react";
import { Eye } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { previewDigestAction, saveGovernanceAction } from "@/app/(app)/governance-actions";
import { Button } from "@/components/base/buttons/button";
import { Toggle } from "@/components/base/toggle/toggle";
import { FormAlert } from "@/components/hourswise/forms";
import { Sheet } from "@/components/hourswise/people/people-kit";
import { DIGEST_AUDIENCES, type DigestAudience, PLAN_CHANGE_LABELS, PLAN_CHANGE_OPTIONS, type PlanChangePolicy, WEEKDAYS } from "@/server/domain/company";
import { AUDIENCE_LABELS, type DigestSetting, digestLabel } from "@/server/domain/governance";
import type { GovernanceView } from "@/server/services/governance-service";
import { cx } from "@/utils/cx";

const select =
    "h-9 rounded-lg bg-primary px-2.5 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand disabled:opacity-60";
const DAYS: Record<(typeof WEEKDAYS)[number], string> = {
    mon: "Monday",
    tue: "Tuesday",
    wed: "Wednesday",
    thu: "Thursday",
    fri: "Friday",
    sat: "Saturday",
    sun: "Sunday",
};
const WHEN: Record<DigestAudience, string> = {
    teamMembers: "Start of their working day",
    clientProjectMembers: "Report day, 16:00 their time",
    leadership: "Report day, 16:00 their time",
    clientExecutives: "Report day, 16:00 their time",
};
const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again." };
const same = (a: DigestSetting, b: DigestSetting) => a.mode === b.mode && (a.mode !== "weekly" || a.day === b.day);

/**
 * Communication, Governance tab (M13.01): who gets which digest and when, when escalation is prompted and to whom,
 * client approval for plan changes, and pausing digests. Starts from the workspace defaults; Preview digest shows
 * exactly what any recipient would get.
 */
export const GovernanceTab = ({ projectId, view, preview = false }: { projectId: string; view: GovernanceView; preview?: boolean }) => {
    const router = useRouter();
    const g = view.governance;
    const [digests, setDigests] = useState(g.digests);
    const [days, setDays] = useState(g.escalationDays);
    const [escalateTo, setEscalateTo] = useState(g.escalateTo);
    const [paused, setPaused] = useState(g.paused);
    const [onlyBlocking, setOnlyBlocking] = useState(g.escalateOnlyBlocking);
    const [reminders, setReminders] = useState(g.reminders);
    const [plan, setPlan] = useState<PlanChangePolicy | "">(view.planChangesOverride ?? "");
    const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const [pending, start] = useTransition();
    const [who, setWho] = useState(view.previewAs[0] ? `${view.previewAs[0].audience}|${view.previewAs[0].userId}` : "");
    const [shown, setShown] = useState<{ html: string; empty: boolean } | null>(null);
    const audiences = DIGEST_AUDIENCES.filter((a) => view.kind === "client" || (a !== "clientProjectMembers" && a !== "clientExecutives"));
    const locked = !view.canManage;

    const save = () =>
        start(async () => {
            if (preview) return setMsg({ tone: "error", text: "This is a preview. Nothing is saved." });
            const override: Record<string, unknown> = {};
            const changed = Object.fromEntries(DIGEST_AUDIENCES.filter((a) => !same(digests[a], view.defaults.digests[a])).map((a) => [a, digests[a]]));
            if (Object.keys(changed).length) override.digests = changed;
            if (days !== view.defaults.escalationDays) override.escalationDays = days;
            if (escalateTo.mode === "chosen") override.escalateTo = escalateTo;
            if (paused) override.paused = true;
            if (onlyBlocking !== view.defaults.escalateOnlyBlocking) override.escalateOnlyBlocking = onlyBlocking;
            if (JSON.stringify(reminders) !== JSON.stringify(view.defaults.reminders)) override.reminders = reminders;
            const r = await saveGovernanceAction(projectId, override, plan || null).catch(() => unreachable);
            setMsg({ tone: r.ok ? "success" : "error", text: r.message ?? "Saved." });
            if (r.ok) router.refresh();
        });
    const showPreview = () =>
        start(async () => {
            const [audience, userId] = who.split("|");
            if (preview) return setShown({ html: "<p style='font-family:sans-serif;padding:24px'>The digest preview opens here.</p>", empty: false });
            const r = await previewDigestAction(projectId, audience, userId).catch(() => unreachable);
            if (!r.ok) return setMsg({ tone: "error", text: r.message });
            setShown({ html: r.html, empty: r.empty });
        });

    return (
        <div className="flex flex-col gap-6">
            {msg && <FormAlert tone={msg.tone}>{msg.text}</FormAlert>}
            {locked && <p className="hw-rise text-sm text-tertiary">Only the project's PM changes these. You can see how the project keeps people informed.</p>}

            <section className="flex hw-rise flex-col gap-4 rounded-xl border border-secondary p-5" aria-labelledby="digests">
                <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-0 flex-1">
                        <h2 id="digests" className="font-display text-md font-semibold text-primary">
                            Digests
                        </h2>
                        <p className="text-sm text-tertiary">
                            A short update per audience. Client digests hold structured facts only, never AI text. A digest with nothing new is not sent.
                        </p>
                    </div>
                    <Toggle label="Pause digests" isSelected={paused} isDisabled={locked} onChange={setPaused} />
                </div>
                <div className="flex flex-col divide-y divide-secondary">
                    {audiences.map((a) => {
                        const d = digests[a];
                        const own = !same(d, view.defaults.digests[a]);
                        return (
                            <div key={a} className="flex flex-wrap items-center gap-3 py-3" data-digest-row={a}>
                                <div className="min-w-48 flex-1">
                                    <p className="text-sm font-medium text-primary">{AUDIENCE_LABELS[a]}</p>
                                    <p className="text-xs text-tertiary">
                                        {WHEN[a]}
                                        {own ? `. Workspace default: ${digestLabel(view.defaults.digests[a])}` : ". Workspace default"}
                                    </p>
                                </div>
                                <select
                                    aria-label={`${AUDIENCE_LABELS[a]} digest`}
                                    className={select}
                                    disabled={locked}
                                    value={d.mode}
                                    onChange={(e) => setDigests({ ...digests, [a]: { ...d, mode: e.target.value as DigestSetting["mode"] } })}
                                >
                                    <option value="off">Off</option>
                                    <option value="daily">Daily</option>
                                    <option value="weekly">Weekly</option>
                                </select>
                                {d.mode === "weekly" && (
                                    <select
                                        aria-label={`${AUDIENCE_LABELS[a]} day`}
                                        className={select}
                                        disabled={locked}
                                        value={d.day}
                                        onChange={(e) => setDigests({ ...digests, [a]: { ...d, day: e.target.value as DigestSetting["day"] } })}
                                    >
                                        {WEEKDAYS.map((w) => (
                                            <option key={w} value={w}>
                                                {DAYS[w]}
                                            </option>
                                        ))}
                                    </select>
                                )}
                                {own && !locked && (
                                    <button
                                        type="button"
                                        className="text-sm font-semibold text-tertiary hover:text-secondary"
                                        onClick={() => setDigests({ ...digests, [a]: view.defaults.digests[a] })}
                                    >
                                        Use default
                                    </button>
                                )}
                            </div>
                        );
                    })}
                </div>
                {view.previewAs.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-secondary p-3">
                        <span className="text-sm text-secondary">Preview digest as</span>
                        <select aria-label="Preview as" className={select} value={who} onChange={(e) => setWho(e.target.value)}>
                            {view.previewAs.map((p) => (
                                <option key={`${p.audience}|${p.userId}`} value={`${p.audience}|${p.userId}`}>
                                    {p.name} ({AUDIENCE_LABELS[p.audience]})
                                </option>
                            ))}
                        </select>
                        <Button size="sm" color="secondary" iconLeading={Eye} isDisabled={!who || pending} onClick={showPreview}>
                            Preview
                        </Button>
                    </div>
                )}
            </section>

            <section className="flex hw-rise flex-col gap-4 rounded-xl border border-secondary p-5" aria-labelledby="escalation">
                <div>
                    <h2 id="escalation" className="font-display text-md font-semibold text-primary">
                        Escalation
                    </h2>
                    <p className="text-sm text-tertiary">
                        When a client action is this overdue, you are asked whether to escalate. Hourswise never escalates on its own.
                    </p>
                </div>
                <label className="flex flex-wrap items-center gap-3 text-sm text-secondary">
                    <span className="min-w-48 flex-1">Prompt me when a client action is overdue by</span>
                    <input
                        type="number"
                        min={1}
                        max={30}
                        disabled={locked}
                        value={days}
                        onChange={(e) => setDays(Math.max(1, Math.min(30, Number(e.target.value) || 1)))}
                        className="h-9 w-20 rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand"
                    />
                    <span className="w-32 text-tertiary">working days{days === view.defaults.escalationDays ? " (default)" : ""}</span>
                </label>
                <Toggle
                    label="Only when it holds up our work"
                    hint="Prompt only for overdue client actions linked to a blocker. You can still escalate anything overdue from Team, Actions."
                    isSelected={onlyBlocking}
                    isDisabled={locked}
                    onChange={setOnlyBlocking}
                />
                {view.kind === "client" && (
                    <fieldset className="flex flex-col gap-2 text-sm">
                        <legend className="mb-1 text-secondary">Escalate to</legend>
                        <label className="flex items-center gap-2 text-primary">
                            <input
                                type="radio"
                                name="escalate"
                                disabled={locked}
                                checked={escalateTo.mode === "executives"}
                                onChange={() => setEscalateTo({ mode: "executives", userIds: [] })}
                            />
                            Client Executives of the organisation
                            {!view.clientExecutives.length && <span className="text-xs text-warning-primary">None yet</span>}
                        </label>
                        <label className="flex items-center gap-2 text-primary">
                            <input
                                type="radio"
                                name="escalate"
                                disabled={locked || !view.clientUsers.length}
                                checked={escalateTo.mode === "chosen"}
                                onChange={() => setEscalateTo({ mode: "chosen", userIds: view.clientUsers.slice(0, 1).map((c) => c.userId) })}
                            />
                            Chosen client users
                        </label>
                        {escalateTo.mode === "chosen" && (
                            <div className="ml-6 flex flex-wrap gap-x-4 gap-y-1">
                                {view.clientUsers.map((c) => (
                                    <label key={c.userId} className="flex items-center gap-2 text-secondary">
                                        <input
                                            type="checkbox"
                                            disabled={locked}
                                            checked={escalateTo.userIds.includes(c.userId)}
                                            onChange={(e) =>
                                                setEscalateTo({
                                                    mode: "chosen",
                                                    userIds: e.target.checked
                                                        ? [...escalateTo.userIds, c.userId]
                                                        : escalateTo.userIds.filter((x) => x !== c.userId),
                                                })
                                            }
                                        />
                                        {c.name}
                                    </label>
                                ))}
                            </div>
                        )}
                    </fieldset>
                )}
            </section>

            {view.kind === "client" && (
                <section className="flex hw-rise flex-col gap-3 rounded-xl border border-secondary p-5" aria-labelledby="reminders">
                    <div>
                        <h2 id="reminders" className="font-display text-md font-semibold text-primary">
                            Client reminders
                        </h2>
                        <p className="text-sm text-tertiary">
                            Emails to the client user who owns an action, at the start of their working day. Only the owner gets them.
                        </p>
                    </div>
                    <label className="flex flex-wrap items-center gap-3 text-sm text-secondary">
                        <span className="min-w-48 flex-1">Before it is due</span>
                        <select
                            aria-label="Reminder before it is due"
                            className={select}
                            disabled={locked}
                            value={reminders.beforeDays}
                            onChange={(e) => setReminders({ ...reminders, beforeDays: Number(e.target.value) })}
                        >
                            <option value={0}>No reminder</option>
                            {[1, 2, 3, 5].map((d) => (
                                <option key={d} value={d}>
                                    {d} working day{d === 1 ? "" : "s"} before
                                </option>
                            ))}
                        </select>
                    </label>
                    <Toggle
                        label="On the due date"
                        isSelected={reminders.onDue}
                        isDisabled={locked}
                        onChange={(onDue) => setReminders({ ...reminders, onDue })}
                    />
                    <Toggle
                        label="Once when it becomes overdue"
                        hint="After that, the escalation rule above takes over."
                        isSelected={reminders.overdue}
                        isDisabled={locked}
                        onChange={(overdue) => setReminders({ ...reminders, overdue })}
                    />
                </section>
            )}

            {view.kind === "client" && (
                <section className="flex hw-rise flex-col gap-3 rounded-xl border border-secondary p-5" aria-labelledby="approval">
                    <h2 id="approval" className="font-display text-md font-semibold text-primary">
                        Client approval for plan changes
                    </h2>
                    <select
                        aria-label="Client approval for plan changes"
                        className={cx(select, "max-w-md")}
                        disabled={locked}
                        value={plan}
                        onChange={(e) => setPlan(e.target.value as PlanChangePolicy | "")}
                    >
                        <option value="">Workspace default ({PLAN_CHANGE_LABELS[view.defaults.planChanges].label})</option>
                        {PLAN_CHANGE_OPTIONS.map((o) => (
                            <option key={o} value={o}>
                                {PLAN_CHANGE_LABELS[o].label}
                            </option>
                        ))}
                    </select>
                    <p className="text-xs text-tertiary">{PLAN_CHANGE_LABELS[(plan || view.defaults.planChanges) as PlanChangePolicy].hint}</p>
                </section>
            )}

            {!locked && (
                <div className="flex justify-end">
                    <Button isLoading={pending} onClick={save}>
                        Save governance
                    </Button>
                </div>
            )}

            <Sheet
                open={!!shown}
                onClose={() => setShown(null)}
                width="max-w-2xl"
                title="Digest preview"
                description={
                    shown?.empty
                        ? "Nothing new for this person right now, so this digest would not be sent."
                        : "Exactly what this person would receive for this project."
                }
            >
                {shown && <iframe title="Digest preview" sandbox="" srcDoc={shown.html} className="h-[60dvh] w-full rounded-lg ring-1 ring-secondary" />}
            </Sheet>
        </div>
    );
};
