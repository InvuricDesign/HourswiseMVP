"use client";

import { useState, useTransition } from "react";
import { Activity, BellRinging01, ChevronDown, ClipboardCheck, Settings01, Stars02 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { remindPendingAction } from "@/app/(app)/check-in-actions";
import { replyQuestionAction } from "@/app/(app)/coordination-actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { GhostTable, PreviewEmptyState } from "@/components/hourswise/previews";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { VarianceScreen } from "@/components/hourswise/workload/variance-view";
import { FEED_TYPES, FEED_TYPE_LABELS, type FeedType } from "@/server/domain/check-in";
import type { VarianceView } from "@/server/services/capacity-service";
import type { FeedView, ResponseRow, ResponsesView } from "@/server/services/check-in-service";
import { cx } from "@/utils/cx";

const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
const dayHeading = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
const select = "h-9 rounded-lg bg-primary px-3 text-sm text-secondary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";

export type ProgressScreenData =
    | { tab: "feed"; feed: FeedView; filter: { personId: string | null; type: FeedType | null } }
    | { tab: "check-ins"; responses: ResponsesView }
    | { tab: "variance"; variance: VarianceView };

/** Progress (Spec C M08): the Daily Progress Feed and, for PMs, today's check-in responses. */
export const ProgressScreen = ({
    projectId,
    projectName,
    isPm,
    seesVariance = isPm,
    archived = false,
    data,
    preview = false,
}: {
    projectId: string;
    projectName: string;
    isPm: boolean;
    seesVariance?: boolean;
    archived?: boolean;
    data: ProgressScreenData;
    preview?: boolean;
}) => {
    const tabs = [
        { id: "feed", label: "Feed", href: `/projects/${projectId}/progress?tab=feed` },
        ...(isPm ? [{ id: "check-ins", label: "Check-ins", href: `/projects/${projectId}/progress?tab=check-ins` }] : []),
        ...(seesVariance ? [{ id: "variance", label: "Variance", href: `/projects/${projectId}/progress?tab=variance` }] : []),
    ];
    return (
        <>
            <ProjectHeader
                projectId={projectId}
                projectName={projectName}
                active="progress"
                assistant={!preview}
                archived={archived}
                actions={
                    isPm && !archived ? (
                        <Button size="sm" color="secondary" iconLeading={Settings01} href={preview ? "#" : `/projects/${projectId}/edit#check-ins`}>
                            Check-in settings
                        </Button>
                    ) : undefined
                }
            />
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-8 pb-16 lg:px-8">
                <div className="flex hw-rise flex-col gap-1.5">
                    <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">Progress</h1>
                    <p className="text-md text-tertiary">What moved on this project, and who has checked in.</p>
                </div>
                {tabs.length > 1 && (
                    <nav className="flex hw-rise gap-1 rounded-lg bg-secondary p-1 sm:w-fit" aria-label="Progress views" style={{ animationDelay: "60ms" }}>
                        {tabs.map((t) => (
                            <a
                                key={t.id}
                                href={preview ? "#" : t.href}
                                aria-current={t.id === data.tab ? "page" : undefined}
                                className={cx(
                                    "rounded-md px-3 py-1.5 text-sm font-semibold transition",
                                    t.id === data.tab ? "bg-primary text-primary shadow-xs ring-1 ring-secondary" : "text-tertiary hover:text-secondary",
                                )}
                            >
                                {t.label}
                            </a>
                        ))}
                    </nav>
                )}
                {data.tab === "feed" ? (
                    <Feed projectId={projectId} feed={data.feed} filter={data.filter} preview={preview} />
                ) : data.tab === "check-ins" ? (
                    <CheckIns projectId={projectId} r={data.responses} archived={archived} preview={preview} />
                ) : (
                    <VarianceScreen projectId={projectId} v={data.variance} preview={preview} />
                )}
            </div>
        </>
    );
};

/* ------------------------------------ Feed (M08.05) ------------------------------------ */

const Feed = ({
    projectId,
    feed,
    filter,
    preview,
}: {
    projectId: string;
    feed: FeedView;
    filter: { personId: string | null; type: FeedType | null };
    preview: boolean;
}) => {
    const router = useRouter();
    const go = (patch: Record<string, string | null>) => {
        if (preview) return;
        const q = new URLSearchParams({
            tab: "feed",
            from: feed.from,
            to: feed.to,
            ...(filter.personId ? { person: filter.personId } : {}),
            ...(filter.type ? { type: filter.type } : {}),
        });
        for (const [k, v] of Object.entries(patch)) v ? q.set(k, v) : q.delete(k);
        router.push(`/projects/${projectId}/progress?${q.toString()}`);
    };
    const groups = new Map<string, FeedView["entries"]>();
    for (const e of feed.entries) {
        const k = new Date(e.at).toDateString();
        (groups.get(k) ?? groups.set(k, []).get(k)!).push(e);
    }
    return (
        <div className="flex flex-col gap-5">
            <div className="flex hw-rise flex-wrap items-center gap-2" style={{ animationDelay: "120ms" }}>
                <select aria-label="Person" className={select} value={filter.personId ?? ""} onChange={(e) => go({ person: e.target.value || null })}>
                    <option value="">Everyone</option>
                    {feed.people.map((p) => (
                        <option key={p.userId} value={p.userId}>
                            {p.name}
                        </option>
                    ))}
                </select>
                <select aria-label="Type" className={select} value={filter.type ?? ""} onChange={(e) => go({ type: e.target.value || null })}>
                    <option value="">Everything</option>
                    {FEED_TYPES.map((t) => (
                        <option key={t} value={t}>
                            {FEED_TYPE_LABELS[t]}
                        </option>
                    ))}
                </select>
                <label className="flex items-center gap-1.5 text-sm text-tertiary">
                    From
                    <input
                        type="date"
                        aria-label="From"
                        className={select}
                        value={feed.from}
                        max={feed.to}
                        onChange={(e) => e.target.value && go({ from: e.target.value })}
                    />
                </label>
                <label className="flex items-center gap-1.5 text-sm text-tertiary">
                    To
                    <input
                        type="date"
                        aria-label="To"
                        className={select}
                        value={feed.to}
                        min={feed.from}
                        onChange={(e) => e.target.value && go({ to: e.target.value })}
                    />
                </label>
            </div>

            {feed.summaries.map((s) => (
                <section key={s.day} className="hw-rise rounded-xl border border-secondary p-5" aria-label={`End of day summary for ${s.dayLabel}`}>
                    <div className="mb-2 flex items-center gap-2">
                        <span className="inline-flex size-6 items-center justify-center rounded-md hw-gradient text-white">
                            <Stars02 className="size-3.5" />
                        </span>
                        <h2 className="font-display text-md font-semibold text-primary">End of day, {s.dayLabel}</h2>
                        <span className="text-xs text-quaternary">AI summary of the feed. Check the items it links.</span>
                    </div>
                    <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-secondary">
                        {s.lines.map((l, i) => (
                            <li key={i}>
                                {l.text}
                                {l.links.map((k) => (
                                    <a key={k.href} href={preview ? "#" : k.href} className="ml-1.5 text-xs font-semibold text-brand-secondary hover:underline">
                                        Open
                                    </a>
                                ))}
                            </li>
                        ))}
                    </ul>
                </section>
            ))}

            {feed.entries.length === 0 ? (
                <PreviewEmptyState
                    icon={Activity}
                    title="Nothing moved in these days"
                    description="Task updates, check-ins, blockers and new documents show up here as they happen, newest first."
                    actions={<Button href={preview ? "#" : `/projects/${projectId}/plan`}>Open the plan</Button>}
                    preview={<GhostTable rows={5} avatar />}
                />
            ) : (
                [...groups].map(([k, list], n) => (
                    <section key={k} className="hw-rise rounded-xl border border-secondary" style={{ animationDelay: `${Math.min(n, 5) * 60}ms` }}>
                        <h2 className="border-b border-secondary px-5 py-3 font-display text-md font-semibold text-primary">{dayHeading(list[0].at)}</h2>
                        <ul className="divide-y divide-secondary">
                            {list.map((e) => (
                                <li key={e.id} className="flex gap-4 px-5 py-3">
                                    <span className="w-16 shrink-0 pt-0.5 text-xs whitespace-nowrap text-quaternary tabular-nums">{time(e.at)}</span>
                                    <div className="min-w-0 flex-1">
                                        <p className="text-sm text-primary">
                                            {e.personName && <span className="font-semibold">{e.personName} </span>}
                                            {e.link ? (
                                                <a href={preview ? "#" : e.link} className="hover:underline">
                                                    {e.text}
                                                </a>
                                            ) : (
                                                e.text
                                            )}
                                        </p>
                                        {e.detail && <p className="truncate text-xs text-tertiary">{e.detail}</p>}
                                    </div>
                                    <span className="hidden shrink-0 text-xs text-quaternary sm:inline">{FEED_TYPE_LABELS[e.type]}</span>
                                </li>
                            ))}
                        </ul>
                    </section>
                ))
            )}
        </div>
    );
};

/* ------------------------------------ Check-ins (M08.04) ------------------------------------ */

const STATUS_TONE = {
    submitted: "bg-success-primary text-success-primary ring-success-200",
    pending: "bg-secondary text-secondary ring-secondary",
    missed: "bg-error-primary text-error-primary ring-error-200",
} as const;
const STATUS_WORD = { submitted: "Submitted", pending: "Pending", missed: "Missed" } as const;

const CheckIns = ({ projectId, r, archived, preview }: { projectId: string; r: ResponsesView; archived: boolean; preview: boolean }) => {
    const router = useRouter();
    const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const [pending, start] = useTransition();
    const remind = () =>
        start(async () => {
            if (preview) return setNotice({ tone: "error", text: "This is a preview. Nothing is sent." });
            const res = await remindPendingAction(projectId).catch(() => ({ ok: false as const, message: "We couldn't reach Hourswise. Try again." }));
            setNotice(res.ok ? { tone: "success", text: res.message ?? "Reminders sent." } : { tone: "error", text: res.message });
            if (res.ok) router.refresh();
        });
    const groups = (["submitted", "pending", "missed"] as const).map((s) => [s, r.rows.filter((x) => x.status === s)] as const);
    return (
        <div className="flex flex-col gap-5">
            <div className="flex hw-rise flex-wrap items-center gap-3" style={{ animationDelay: "120ms" }}>
                <label className="flex items-center gap-1.5 text-sm text-tertiary">
                    Day
                    <input
                        type="date"
                        aria-label="Day"
                        className={select}
                        value={r.day}
                        onChange={(e) => !preview && e.target.value && router.push(`/projects/${projectId}/progress?tab=check-ins&day=${e.target.value}`)}
                    />
                </label>
                <span className="text-sm text-tertiary">
                    {r.counts.submitted} submitted, {r.counts.pending} pending, {r.counts.missed} missed
                </span>
                <span className="flex-1" />
                {r.lastRemindedAt && <span className="text-xs text-quaternary">Last reminder sent at {time(r.lastRemindedAt)}</span>}
                {!archived && r.counts.pending > 0 && (
                    <Button size="sm" iconLeading={BellRinging01} isLoading={pending} isDisabled={!r.canRemind} onClick={remind}>
                        Remind all pending
                    </Button>
                )}
            </div>
            {notice && <FormAlert tone={notice.tone}>{notice.text}</FormAlert>}
            {r.rows.length === 0 ? (
                <PreviewEmptyState
                    icon={ClipboardCheck}
                    title={`No check-ins on ${r.dayLabel}`}
                    description="When check-ins are on, each Team Member gets one at their check-in time and their answers about this project show here."
                    actions={<Button href={preview ? "#" : `/projects/${projectId}/edit#check-ins`}>Check-in settings</Button>}
                    preview={<GhostTable rows={4} avatar />}
                />
            ) : (
                groups
                    .filter(([, rows]) => rows.length)
                    .map(([s, rows]) => (
                        <section key={s} className="hw-rise rounded-xl border border-secondary" aria-label={STATUS_WORD[s]}>
                            <h2 className="flex items-center gap-2 border-b border-secondary px-5 py-3 font-display text-md font-semibold text-primary">
                                {STATUS_WORD[s]} <span className="text-sm font-normal text-tertiary">{rows.length}</span>
                            </h2>
                            <ul className="divide-y divide-secondary">
                                {rows.map((row) => (
                                    <ResponseItem key={row.checkInId} row={row} canReply={!archived} preview={preview} />
                                ))}
                            </ul>
                        </section>
                    ))
            )}
        </div>
    );
};

const ResponseItem = ({ row, canReply, preview }: { row: ResponseRow; canReply: boolean; preview: boolean }) => {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [reply, setReply] = useState("");
    const [msg, setMsg] = useState<string | null>(null);
    const [sending, start] = useTransition();
    const send = () =>
        start(async () => {
            if (preview) return setMsg("This is a preview. Nothing is sent.");
            const r = await replyQuestionAction(row.checkInId, row.projectId, reply).catch(() => ({
                ok: false as const,
                message: "We couldn't reach Hourswise. Try again.",
            }));
            setMsg(r.ok ? (r.message ?? "Reply sent.") : r.message);
            if (r.ok) router.refresh();
        });
    const has = row.answers.length > 0 || !!row.askPm || row.blockers > 0;
    return (
        <li className="px-5 py-3">
            <button
                type="button"
                disabled={!has}
                aria-expanded={open}
                onClick={() => setOpen((o) => !o)}
                className="flex w-full items-center gap-3 text-left disabled:cursor-default"
            >
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-primary">{row.name}</span>
                {row.noChange && <span className="text-xs text-tertiary">No change today</span>}
                {row.blockers > 0 && (
                    <span className="text-xs font-medium text-error-primary">
                        {row.blockers} blocker{row.blockers > 1 ? "s" : ""}
                    </span>
                )}
                {row.askPm && <span className="text-xs font-medium text-brand-secondary">{row.pmReply ? "Answered" : "Question for you"}</span>}
                {row.status === "submitted" && row.submittedAt && <span className="text-xs text-quaternary tabular-nums">{time(row.submittedAt)}</span>}
                {row.status === "pending" && row.reminders > 0 && <span className="text-xs text-quaternary">Reminded {row.reminders}x</span>}
                <span className={cx("rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", STATUS_TONE[row.status])}>
                    {row.late ? "Late" : STATUS_WORD[row.status]}
                </span>
                {has && <ChevronDown className={cx("size-4 text-quaternary transition", open && "rotate-180")} />}
            </button>
            {open && (
                <dl className="mt-3 flex flex-col gap-2 rounded-lg bg-secondary p-3 text-sm">
                    {row.answers.map((a, i) => (
                        <div key={i}>
                            <dt className="text-xs font-medium text-tertiary">{a.question}</dt>
                            <dd className="whitespace-pre-wrap text-secondary">{a.answer}</dd>
                        </div>
                    ))}
                    {row.askPm && (
                        <div>
                            <dt className="text-xs font-medium text-tertiary">Question for the PM</dt>
                            <dd className="whitespace-pre-wrap text-secondary">{row.askPm}</dd>
                            {row.pmReply ? (
                                <dd className="mt-1 text-sm text-tertiary">
                                    <span className="font-medium text-secondary">Your reply: </span>
                                    {row.pmReply}
                                </dd>
                            ) : (
                                canReply && (
                                    <dd className="mt-2 flex flex-col gap-2">
                                        <textarea
                                            aria-label={`Reply to ${row.name}`}
                                            className="min-h-16 w-full rounded-lg bg-primary px-3 py-2 text-sm text-primary ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand"
                                            maxLength={2000}
                                            value={reply}
                                            onChange={(e) => setReply(e.target.value)}
                                        />
                                        <span className="flex items-center gap-3">
                                            <Button size="sm" isLoading={sending} onClick={send}>
                                                Reply
                                            </Button>
                                            {msg && <span className="text-xs text-tertiary">{msg}</span>}
                                        </span>
                                    </dd>
                                )
                            )}
                        </div>
                    )}
                    {row.blockers > 0 && <p className="text-xs text-tertiary">Blockers from this check-in are in the Risks tab.</p>}
                </dl>
            )}
        </li>
    );
};
