"use client";

import { type ReactNode, useEffect, useMemo, useState, useTransition } from "react";
import { Calendar, Check, CheckDone01, ChevronDown, Clock, DotsHorizontal, Flag05, Plus } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { Button as AriaButton } from "react-aria-components";
import { hideChecklistAction, snoozeAttentionAction } from "@/app/(app)/home/actions";
import { Button } from "@/components/base/buttons/button";
import { Dropdown } from "@/components/base/dropdown/dropdown";
import { PageFrame } from "@/components/hourswise/app-shell";
import { StartComposer, type StartContext } from "@/components/hourswise/home/start-composer";
import { useInBrowser } from "@/components/hourswise/local-time";
import { Pill, Select } from "@/components/hourswise/people/people-kit";
import { type AttentionItem, type ChecklistItem, DISMISSIBLE, type Health, waitingFor } from "@/server/domain/home";
import type { HomeRole, PortfolioCard } from "@/server/services/home-service";
import { cx } from "@/utils/cx";

export type HomeScreenProps = {
    firstName: string | null;
    role: HomeRole;
    greeting: string;
    attention: AttentionItem[];
    attentionShown: number;
    checklist: { items: ChecklistItem[]; justCompleted: boolean } | null;
    portfolio: PortfolioCard[];
    start: StartContext;
    aiAvailable: boolean;
    aiOffNote?: string;
    canCreate: boolean;
    banner?: ReactNode;
    hrefFor?: (href: string) => string;
    /** Design gallery: no actions run, no refresh. */
    preview?: boolean;
    /** Today's check-in for this person (M04.04); null when none is due today. */
    checkIn?: { dayLabel: string; due: boolean; missed: boolean; submitted: boolean } | null;
    /** Internal Leadership: escalations sent to clients this week (M04.03, M13.03). */
    escalations?: { id: string; projectId: string; projectName: string; message: string; sentAt: string; round: number }[] | null;
};

const HEALTH: Record<Health, { label: string; tone: "success" | "warning" | "neutral" | "muted"; dot: string }> = {
    off_track: { label: "Off track", tone: "warning", dot: "bg-error-solid" },
    at_risk: { label: "At risk", tone: "warning", dot: "bg-warning-solid" },
    on_track: { label: "On track", tone: "success", dot: "bg-success-solid" },
    no_data: { label: "Not enough data", tone: "muted", dot: "bg-fg-quaternary" },
};

const salutation = (d: Date) => (d.getHours() < 12 ? "Good morning" : d.getHours() < 17 ? "Good afternoon" : "Good evening");
const shortDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const ago = (iso: string) => {
    const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
    return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
};

/**
 * Home (Spec A, M04): what needs me today. Top to bottom by role:
 * PM: greeting and start box, getting started, needs your attention, my projects.
 * Team Member: greeting and start box, today's check-in, my work, needs your attention (mine).
 * Internal Leadership: greeting and start box, portfolio health, needs your attention, recent escalations.
 * Admin: greeting, getting started, needs your attention, my projects.
 */
export const HomeScreen = (props: HomeScreenProps) => {
    const { role, hrefFor = (h: string) => h, preview = false } = props;
    const router = useRouter();

    // The list refreshes every 5 minutes while Home is open (M04.03).
    useEffect(() => {
        if (preview) return;
        const t = setInterval(
            () => {
                if (document.visibilityState === "visible") router.refresh();
            },
            5 * 60 * 1000,
        );
        return () => clearInterval(t);
    }, [router, preview]);

    const inBrowser = useInBrowser();
    const now = new Date();
    const attentionTitle = role === "member" ? "Needs your attention" : role === "leadership" ? "Needs your attention" : "Needs your attention";

    const sections: ReactNode[] = [];
    if (role === "admin" || role === "pm") {
        if (props.checklist) sections.push(<Checklist key="checklist" {...props.checklist} hrefFor={hrefFor} preview={preview} />);
        sections.push(
            <Attention key="attention" title={attentionTitle} items={props.attention} shown={props.attentionShown} hrefFor={hrefFor} preview={preview} />,
        );
        sections.push(<Portfolio key="portfolio" title="My projects" cards={props.portfolio} role={role} canCreate={props.canCreate} hrefFor={hrefFor} />);
    } else if (role === "member") {
        sections.push(
            <div key="today" className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <SimpleCard
                    icon={CheckDone01}
                    title="Today's check-in"
                    text={
                        props.checkIn?.due
                            ? props.checkIn.missed
                                ? `Your check-in for ${props.checkIn.dayLabel} was missed. You can still answer it.`
                                : `Your check-in for ${props.checkIn.dayLabel} is waiting. It takes under 2 minutes.`
                            : props.checkIn?.submitted
                              ? `Done for ${props.checkIn.dayLabel}. Thank you.`
                              : "Your PM turns on daily check-ins for a project. When one is due, it shows here and takes under 2 minutes."
                    }
                    action={props.checkIn?.due ? { label: "Answer check-in", href: hrefFor("/check-in") } : undefined}
                />
                <SimpleCard
                    icon={Calendar}
                    title="My work"
                    text="Tasks, actions and check-ins assigned to you, due today and in the next 7 working days."
                    action={{ label: "Open My work", href: hrefFor("/my-work") }}
                />
            </div>,
        );
        sections.push(
            <Attention
                key="attention"
                title={attentionTitle}
                items={props.attention}
                shown={props.attentionShown}
                hrefFor={hrefFor}
                preview={preview}
                memberCopy
            />,
        );
    } else {
        sections.push(<Portfolio key="portfolio" title="Portfolio health" cards={props.portfolio} role={role} canCreate={false} hrefFor={hrefFor} />);
        sections.push(
            <Attention
                key="attention"
                title={attentionTitle}
                items={props.attention}
                shown={props.attentionShown}
                hrefFor={hrefFor}
                preview={preview}
                leadershipCopy
            />,
        );
        sections.push(<RecentEscalations key="escalations" items={props.escalations ?? []} hrefFor={hrefFor} />);
    }

    return (
        <PageFrame
            title="Home"
            hideHeading
            actions={
                props.canCreate && role !== "member" ? (
                    <Button size="sm" iconLeading={Plus} href={hrefFor("/projects/new")}>
                        New project
                    </Button>
                ) : undefined
            }
            className="gap-10 pt-12 lg:pt-16"
        >
            <section className="mx-auto flex w-full max-w-3xl flex-col gap-7">
                {props.banner}
                <div className="flex hw-rise flex-col gap-2 text-center">
                    {/* The date and the greeting follow the viewer's own clock, so they appear once the browser has the page. */}
                    <p className={cx("text-sm font-medium text-tertiary", !inBrowser && "invisible")}>
                        {inBrowser ? now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }) : "\u00a0"}
                    </p>
                    <h1
                        className={cx(
                            "font-display text-[40px] leading-[48px] font-medium tracking-[-0.03em] text-primary lg:text-[48px] lg:leading-[56px]",
                            !inBrowser && "invisible",
                        )}
                    >
                        {inBrowser ? salutation(now) : "Hello"}
                        {props.firstName ? `, ${props.firstName}` : ""}
                    </h1>
                    <p className="text-lg text-tertiary">{props.greeting}</p>
                </div>
                {role !== "admin" || props.start.projects.length > 0 ? (
                    <div className="hw-rise" style={{ animationDelay: "60ms" }}>
                        <StartComposer aiAvailable={props.aiAvailable} aiOffNote={props.aiOffNote} hrefFor={hrefFor} context={{ ...props.start, preview }} />
                    </div>
                ) : null}
            </section>
            {sections.map((s, i) => (
                <div key={i} className="hw-rise" style={{ animationDelay: `${120 + i * 60}ms` }}>
                    {s}
                </div>
            ))}
        </PageFrame>
    );
};

const SimpleCard = ({ icon: Icon, title, text, action }: { icon: typeof Clock; title: string; text: string; action?: { label: string; href: string } }) => (
    <section className="flex h-full flex-col gap-3 rounded-xl border border-secondary p-5">
        <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-secondary text-fg-quaternary ring-1 ring-secondary">
                <Icon className="size-4" />
            </span>
            <h2 className="font-display text-md font-semibold text-primary">{title}</h2>
        </div>
        <p className="text-sm text-tertiary">{text}</p>
        {action && (
            <Button size="sm" color="secondary" href={action.href} className="self-start">
                {action.label}
            </Button>
        )}
    </section>
);

/** Internal Leadership (M04.03, M13.03): escalations sent to clients in the last 7 days. */
const RecentEscalations = ({ items, hrefFor }: { items: NonNullable<HomeScreenProps["escalations"]>; hrefFor: (href: string) => string }) => (
    <section className="flex h-full flex-col gap-3 rounded-xl border border-secondary p-5" aria-label="Recent escalations">
        <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-secondary text-fg-quaternary ring-1 ring-secondary">
                <Flag05 className="size-4" />
            </span>
            <h2 className="font-display text-md font-semibold text-primary">Recent escalations</h2>
        </div>
        {items.length === 0 ? (
            <p className="text-sm text-tertiary">No escalations were sent to clients this week.</p>
        ) : (
            <ul className="flex flex-col gap-2.5">
                {items.slice(0, 6).map((e) => (
                    <li key={e.id} className="text-sm">
                        <a
                            href={hrefFor(`/projects/${e.projectId}/team/actions`)}
                            className="font-semibold text-primary hover:text-brand-secondary hover:underline"
                        >
                            {e.projectName}
                        </a>
                        <span className="block truncate text-tertiary">{e.message.split("\n")[0]}</span>
                        <span className="block text-xs text-quaternary">
                            {e.round > 1 ? `Round ${e.round}, ` : ""}sent {ago(e.sentAt)}
                        </span>
                    </li>
                ))}
            </ul>
        )}
    </section>
);

/* ---------------------------------- Getting started ---------------------------------- */

const Checklist = ({
    items,
    justCompleted,
    hrefFor,
    preview,
}: {
    items: ChecklistItem[];
    justCompleted: boolean;
    hrefFor: (h: string) => string;
    preview: boolean;
}) => {
    const router = useRouter();
    const [pending, start] = useTransition();
    const [hidden, setHidden] = useState(false);
    const done = items.filter((i) => i.done).length;
    const next = items.find((i) => !i.done);
    if (hidden) return null;

    if (justCompleted) {
        return (
            <section className="flex items-center gap-3 rounded-xl border border-secondary p-5" role="status">
                <span className="flex size-8 items-center justify-center rounded-full bg-brand-solid text-white">
                    <Check className="size-4" />
                </span>
                <div>
                    <h2 className="font-display text-md font-semibold text-primary">You're all set</h2>
                    <p className="text-sm text-tertiary">
                        Everything on the getting started list is done. It won't show again; the Help menu can bring it back.
                    </p>
                </div>
            </section>
        );
    }

    return (
        <section className="flex flex-col gap-4 rounded-xl border border-secondary p-5" aria-label="Getting started">
            <div className="flex items-center justify-between gap-3">
                <div>
                    <h2 className="font-display text-md font-semibold text-primary">Getting started</h2>
                    <p className="text-sm text-tertiary">
                        {done} of {items.length} done{next ? `. Next: ${next.title.toLowerCase()}.` : "."}
                    </p>
                </div>
                <Button
                    size="sm"
                    color="link-gray"
                    isDisabled={pending}
                    onClick={() =>
                        preview
                            ? setHidden(true)
                            : start(async () => {
                                  const r = await hideChecklistAction().catch(() => ({ ok: false }));
                                  if (r.ok) {
                                      setHidden(true);
                                      router.refresh();
                                  }
                              })
                    }
                >
                    Hide checklist
                </Button>
            </div>
            <div
                className="h-1.5 overflow-hidden rounded-full bg-secondary"
                role="progressbar"
                aria-valuenow={done}
                aria-valuemin={0}
                aria-valuemax={items.length}
                aria-label="Getting started progress"
            >
                <span className="block h-full rounded-full bg-brand-solid transition-all" style={{ width: `${(done / items.length) * 100}%` }} />
            </div>
            <ol className="grid grid-cols-1 gap-1 md:grid-cols-2">
                {items.map((s) => (
                    <li key={s.id} className="flex items-center gap-3 rounded-lg px-2 py-2">
                        <span
                            className={cx(
                                "flex size-[18px] shrink-0 items-center justify-center rounded-full",
                                s.done ? "bg-brand-solid text-white" : "ring-[1.5px] ring-border-primary ring-inset",
                            )}
                        >
                            {s.done && <Check className="size-3" />}
                        </span>
                        <span className="min-w-0 flex-1">
                            <span className={cx("block text-sm font-medium", s.done ? "text-quaternary line-through" : "text-primary")}>{s.title}</span>
                            {!s.done && <span className="block text-xs text-tertiary">{s.description}</span>}
                        </span>
                        {!s.done && (
                            <Button size="sm" color={s === next ? "primary" : "secondary"} href={hrefFor(s.href)}>
                                {s.action}
                            </Button>
                        )}
                    </li>
                ))}
            </ol>
        </section>
    );
};

/* -------------------------------- Needs your attention -------------------------------- */

const Attention = ({
    title,
    items,
    shown,
    hrefFor,
    preview,
    memberCopy,
    leadershipCopy,
}: {
    title: string;
    items: AttentionItem[];
    shown: number;
    hrefFor: (h: string) => string;
    preview: boolean;
    memberCopy?: boolean;
    leadershipCopy?: boolean;
}) => {
    const router = useRouter();
    const [all, setAll] = useState(false);
    const [gone, setGone] = useState<Set<string>>(new Set());
    const [error, setError] = useState<string | null>(null);
    const [, start] = useTransition();
    const visible = items.filter((i) => !gone.has(i.key));
    const list = all ? visible : visible.slice(0, shown);

    const snooze = (item: AttentionItem, dismiss: boolean) => {
        setGone((g) => new Set(g).add(item.key));
        if (preview) return;
        start(async () => {
            const r = await snoozeAttentionAction(item.key, item.level, dismiss).catch(() => ({
                ok: false as const,
                message: "We couldn't reach Hourswise. Try again.",
            }));
            if (!r.ok) {
                setGone((g) => {
                    const n = new Set(g);
                    n.delete(item.key);
                    return n;
                });
                setError(r.message);
            } else router.refresh();
        });
    };

    return (
        <section className="flex flex-col gap-4 rounded-xl border border-secondary p-5" aria-label={title}>
            <div className="flex items-center justify-between">
                <h2 className="font-display text-md font-semibold text-primary">{title}</h2>
                {visible.length > 0 && <span className="text-xs font-medium text-tertiary">{visible.length} open</span>}
            </div>
            {error && <p className="text-sm text-error-primary">{error}</p>}
            {visible.length === 0 ? (
                <p className="rounded-lg bg-secondary px-4 py-6 text-center text-sm text-tertiary">
                    {memberCopy
                        ? "Nothing needs you right now. Overdue work, your open blockers and anything waiting on you will show here."
                        : leadershipCopy
                          ? "Nothing needs you right now. Projects that turn red or amber, escalations and missed milestones will show here."
                          : "Nothing needs you right now. All projects are on track."}
                </p>
            ) : (
                <ul className="divide-y divide-secondary rounded-xl border border-secondary">
                    {list.map((i) => (
                        <li key={i.key} className="flex flex-wrap items-center gap-3 px-4 py-3">
                            <span className="min-w-0 flex-1 basis-60">
                                <span className="block text-sm font-semibold text-primary">{i.title}</span>
                                <span className="block truncate text-xs text-tertiary">{[i.projectName, i.detail].filter(Boolean).join(" · ")}</span>
                            </span>
                            <span className="flex items-center gap-1 text-xs text-tertiary">
                                <Clock className="size-3.5" /> {waitingFor(i.since)}
                            </span>
                            <Button size="sm" color="secondary" href={hrefFor(i.action.href)}>
                                {i.action.label}
                            </Button>
                            <Dropdown.Root>
                                <AriaButton
                                    aria-label={`More for ${i.title}`}
                                    className="rounded-md p-1.5 text-fg-quaternary transition hover:bg-primary_hover"
                                >
                                    <DotsHorizontal className="size-4" />
                                </AriaButton>
                                <Dropdown.Popover placement="bottom end" className="w-52">
                                    <Dropdown.Menu onAction={(k) => snooze(i, k === "dismiss")}>
                                        <Dropdown.Item id="snooze" label="Snooze until tomorrow" />
                                        {DISMISSIBLE.has(i.type) ? <Dropdown.Item id="dismiss" label="Dismiss" /> : null}
                                    </Dropdown.Menu>
                                </Dropdown.Popover>
                            </Dropdown.Root>
                        </li>
                    ))}
                </ul>
            )}
            {visible.length > shown && (
                <Button size="sm" color="link-color" iconTrailing={ChevronDown} className="self-start" onClick={() => setAll((a) => !a)}>
                    {all ? "Show fewer" : `Show all ${visible.length}`}
                </Button>
            )}
        </section>
    );
};

/* ---------------------------------- Portfolio health ---------------------------------- */

const Portfolio = ({
    title,
    cards,
    role,
    canCreate,
    hrefFor,
}: {
    title: string;
    cards: PortfolioCard[];
    role: HomeRole;
    canCreate: boolean;
    hrefFor: (h: string) => string;
}) => {
    // PMs see their own projects by default, with a switch to all they can see (M04.05).
    const [scope, setScope] = useState(role === "pm" ? "mine" : "all");
    const [client, setClient] = useState("all");
    const [pm, setPm] = useState("all");
    const [health, setHealth] = useState("all");
    const clients = useMemo(() => [...new Set(cards.map((c) => c.clientName).filter((c): c is string => Boolean(c)))].sort(), [cards]);
    const pms = useMemo(() => [...new Set(cards.flatMap((c) => c.pmNames))].sort(), [cards]);
    const shown = cards.filter(
        (c) =>
            (scope === "all" || c.mine) &&
            (client === "all" || c.clientName === client) &&
            (pm === "all" || c.pmNames.includes(pm)) &&
            (health === "all" || c.health === health),
    );

    return (
        <section className="flex flex-col gap-4" aria-label={title}>
            <div className="flex flex-wrap items-end justify-between gap-3">
                <h2 className="font-display text-md font-semibold text-primary">{title}</h2>
                {cards.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                        {role === "pm" && (
                            <Select
                                value={scope}
                                onChange={setScope}
                                options={[
                                    { value: "mine", label: "My projects" },
                                    { value: "all", label: "All I can see" },
                                ]}
                                className="w-40"
                            />
                        )}
                        {clients.length > 1 && (
                            <Select
                                value={client}
                                onChange={setClient}
                                options={[{ value: "all", label: "All clients" }, ...clients.map((c) => ({ value: c, label: c }))]}
                                className="w-44"
                            />
                        )}
                        {pms.length > 1 && (
                            <Select
                                value={pm}
                                onChange={setPm}
                                options={[{ value: "all", label: "All PMs" }, ...pms.map((p) => ({ value: p, label: p }))]}
                                className="w-44"
                            />
                        )}
                        <Select
                            value={health}
                            onChange={setHealth}
                            options={[
                                { value: "all", label: "Any health" },
                                ...(Object.keys(HEALTH) as Health[]).map((h) => ({ value: h, label: HEALTH[h].label })),
                            ]}
                            className="w-44"
                        />
                    </div>
                )}
            </div>
            {cards.length === 0 ? (
                <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed border-secondary p-6">
                    <p className="text-sm text-tertiary">
                        {role === "leadership"
                            ? "No projects yet. Each project's health will show here, worst first."
                            : "No projects yet. Your projects and their health will show here."}
                    </p>
                    {canCreate && (
                        <Button size="sm" iconLeading={Plus} href={hrefFor("/projects/new")}>
                            Create your first project
                        </Button>
                    )}
                </div>
            ) : shown.length === 0 ? (
                <p className="rounded-xl border border-secondary px-4 py-6 text-center text-sm text-tertiary">No project matches these filters.</p>
            ) : (
                <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {shown.map((c) => (
                        <li key={c.id}>
                            <a
                                href={hrefFor(`/projects/${c.id}`)}
                                className="flex h-full flex-col gap-3 rounded-xl border border-secondary p-5 transition hover:border-primary hover:shadow-xs"
                            >
                                <div className="flex items-start justify-between gap-3">
                                    <span className="min-w-0">
                                        <span className="block truncate font-display text-md font-semibold text-primary">{c.name}</span>
                                        <span className="block truncate text-xs text-tertiary">{c.clientName ?? "Internal"}</span>
                                    </span>
                                    <Pill tone={HEALTH[c.health].tone}>
                                        <span className={cx("size-1.5 rounded-full", HEALTH[c.health].dot)} /> {HEALTH[c.health].label}
                                    </Pill>
                                </div>
                                <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                                    <dt className="text-quaternary">Next milestone</dt>
                                    <dd className="truncate text-secondary">
                                        {c.nextMilestone ? `${c.nextMilestone.title}, ${shortDay(c.nextMilestone.date)}` : "None planned"}
                                    </dd>
                                    <dt className="text-quaternary">PM</dt>
                                    <dd className="truncate text-secondary">{c.pmNames.join(", ") || "None"}</dd>
                                    <dt className="text-quaternary">Red items</dt>
                                    <dd className="text-secondary">{c.redItems}</dd>
                                    <dt className="text-quaternary">Progress</dt>
                                    <dd className="text-secondary">
                                        {c.health === "no_data" || !c.progress || c.progress.actual === null
                                            ? "Needs an approved plan"
                                            : `${c.progress.actual}% done${c.progress.planned !== null ? `, ${c.progress.planned}% planned` : ""}`}
                                    </dd>
                                </dl>
                                <span className="mt-auto text-xs text-quaternary">Updated {ago(c.updatedAt)}</span>
                            </a>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
};
