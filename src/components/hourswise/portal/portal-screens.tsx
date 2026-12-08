"use client";

import { useState, useTransition } from "react";
import { AlertCircle, CalendarDate, CheckCircle, File06, FolderCheck, MessagePlusSquare, PresentationChart01 } from "@untitledui/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { openDocumentAction, requestChangeAction, setAwayAction } from "@/app/(portal)/portal/actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { Sheet } from "@/components/hourswise/people/people-kit";
import { PortalClosureCard } from "@/components/hourswise/portal/portal-closure";
import { ActionCard, ago, area, input, longDate, shortDate } from "@/components/hourswise/portal/portal-kit";
import { PortalQualitySection } from "@/components/hourswise/portal/portal-quality";
import { PortalReports } from "@/components/hourswise/portal/portal-reports";
import { GhostProjectCard } from "@/components/hourswise/previews";
import { type PortalPlanItem, portalChangeStatus } from "@/server/domain/client-action";
import type { PortalClosure, PortalDefect, PortalDemo, PortalReport } from "@/server/ports";
import type { PortalMe } from "@/server/ports";
import type { PortalHome, PortalProjectView } from "@/server/services/portal-service";
import { cx } from "@/utils/cx";

const LEVEL_TONE: Record<string, string> = {
    "On track": "bg-success-primary text-success-primary ring-success_subtle",
    "Needs attention": "bg-warning-primary text-warning-primary ring-warning_subtle",
    Delayed: "bg-error-primary text-error-primary ring-error_subtle",
    Planning: "bg-secondary text-secondary ring-secondary",
};
const StatusPill = ({ label }: { label: string }) => (
    <span className={cx("rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset", LEVEL_TONE[label] ?? LEVEL_TONE.Planning)}>{label}</span>
);

/* ------------------------------------ Home (M14.01) ------------------------------------ */

export const PortalHomeScreen = ({
    home,
    today,
    vendorName,
    colleagues = [],
    colleaguesByProject = {},
    readOnly = false,
    projectHref = "/portal/projects/{id}",
}: {
    /** Client Executives can pass any action to someone in their organisation (M14.03, M13.03). */
    colleaguesByProject?: Record<string, { userId: string; name: string }[]>;
    /** Where a project card goes; {id} is replaced (the gallery keeps its links inside the gallery). */
    projectHref?: string;
    home: PortalHome;
    today: string;
    vendorName: string;
    colleagues?: { userId: string; name: string }[];
    readOnly?: boolean;
}) => {
    const open = home.actions.filter((a) => a.status === "open").length;
    return (
        <>
            <div className="flex hw-rise flex-col gap-1">
                <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">Your projects</h1>
                <p className="text-md text-tertiary">
                    {open
                        ? `${vendorName} needs ${open} thing${open === 1 ? "" : "s"} from your team${home.overdue ? `, ${home.overdue} overdue` : ""}.`
                        : `Nothing is waiting on you. ${vendorName} will email you when something needs you.`}
                </p>
            </div>
            {home.actions.length > 0 && (
                <section className="flex hw-rise flex-col gap-3" aria-labelledby="needs-you">
                    <h2 id="needs-you" className="font-display text-md font-semibold text-primary">
                        Waiting on you
                    </h2>
                    <ul className="flex flex-col gap-3">
                        {home.actions.map((a) => (
                            <ActionCard
                                key={a.id}
                                a={a}
                                today={today}
                                showProject
                                colleagues={(colleaguesByProject[a.projectId] ?? colleagues).filter((c) => c.userId !== a.ownerId)}
                                readOnly={readOnly}
                            />
                        ))}
                    </ul>
                </section>
            )}
            {home.projects.length === 0 ? (
                <div className="flex flex-col items-center gap-6 py-8">
                    <div className="grid w-full max-w-3xl grid-cols-1 gap-4 opacity-60 sm:grid-cols-2" aria-hidden>
                        <GhostProjectCard />
                        <GhostProjectCard />
                    </div>
                    <div className="flex max-w-md flex-col items-center gap-2 text-center">
                        <p className="font-display text-xl font-semibold text-primary">Your projects will show here</p>
                        <p className="text-md text-tertiary">{vendorName} will share project status and anything they need from you.</p>
                    </div>
                </div>
            ) : (
                <section className="flex hw-rise flex-col gap-3" aria-labelledby="projects">
                    <h2 id="projects" className="font-display text-md font-semibold text-primary">
                        Projects
                    </h2>
                    <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        {home.projects.map((p) => (
                            <li key={p.id}>
                                <Link
                                    href={projectHref.replace("{id}", p.id)}
                                    className="flex h-full flex-col gap-3 rounded-xl border border-secondary p-5 transition hover:bg-primary_hover"
                                    data-portal-project
                                >
                                    <span className="flex items-start gap-3">
                                        <span className="min-w-0 flex-1 font-display text-md font-semibold text-primary">{p.name}</span>
                                        {p.label && <StatusPill label={p.label} />}
                                    </span>
                                    {p.planned !== null && p.actual !== null && p.label && (
                                        <span className="flex flex-col gap-1">
                                            <span className="h-1.5 w-full overflow-hidden rounded-full bg-quaternary">
                                                <span className="block h-full rounded-full bg-brand-solid" style={{ width: `${Math.min(100, p.actual)}%` }} />
                                            </span>
                                            <span className="text-xs text-tertiary">{p.actual}% done</span>
                                        </span>
                                    )}
                                    <span className="flex flex-col gap-1 text-sm text-tertiary">
                                        {p.phase && <span>Now: {p.phase}</span>}
                                        {p.nextMilestone && (
                                            <span>
                                                Next: {p.nextMilestone.title}, {shortDate(p.nextMilestone.date)}
                                            </span>
                                        )}
                                        {p.pending > 0 && (
                                            <span className="font-medium text-brand-secondary">
                                                {p.pending} request{p.pending === 1 ? "" : "s"} for your team
                                            </span>
                                        )}
                                    </span>
                                </Link>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
        </>
    );
};

/* ------------------------------------ Project (M14.02 to M14.08) ------------------------------------ */

export type PortalTab = "status" | "timeline" | "actions" | "documents" | "reports" | "changes";
const TABS: { key: PortalTab; label: string }[] = [
    { key: "status", label: "Status" },
    { key: "timeline", label: "Timeline" },
    { key: "actions", label: "Your actions" },
    { key: "documents", label: "Documents" },
    { key: "reports", label: "Reports and demos" },
    { key: "changes", label: "Changes" },
];

export const PortalProjectScreen = ({
    view,
    tab,
    today,
    colleagues = [],
    readOnly = false,
    base,
    homeHref = "/portal",
    quality,
    reports = [],
    closure = null,
}: {
    homeHref?: string;
    /** The closure as the client sees it (Spec D M17), loaded for the Status tab. */
    closure?: PortalClosure | null;
    /** Demos shared with the viewer and defects their organisation reported (Spec D M16), loaded for the Reports tab. */
    quality?: { demos: PortalDemo[]; defects: PortalDefect[] };
    /** Shared client reports sent to the viewer (Spec D M15.04). */
    reports?: PortalReport[];
    view: PortalProjectView;
    tab: PortalTab;
    today: string;
    colleagues?: { userId: string; name: string }[];
    readOnly?: boolean;
    /** Where tabs link: /portal/projects/[id] or the PM's preview route. */
    base: string;
}) => {
    const [requesting, setRequesting] = useState(false);
    const p = view.project;
    const open = view.actions.filter((a) => a.status === "open" || a.status === "waiting");
    const join = (k: PortalTab) => `${base}${base.includes("?") ? "&" : "?"}tab=${k}`;
    return (
        <>
            <div className="flex hw-rise flex-col gap-3">
                <Link href={homeHref} className="text-sm font-semibold text-tertiary hover:text-secondary">
                    All projects
                </Link>
                <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-0 flex-1">
                        <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">{p.name}</h1>
                        <p className="text-md text-tertiary">
                            {p.startDate || p.endDate
                                ? `${longDate(p.startDate) ?? "Start to be agreed"} to ${longDate(p.endDate) ?? "end to be agreed"}`
                                : "Dates to be agreed"}
                        </p>
                    </div>
                    <Button color="secondary" iconLeading={MessagePlusSquare} onClick={() => setRequesting(true)}>
                        Request a change
                    </Button>
                </div>
            </div>
            <nav className="-mx-1 flex hw-rise gap-1 overflow-x-auto border-b border-secondary px-1" aria-label="Project sections">
                {TABS.map((t) => (
                    <Link
                        key={t.key}
                        href={join(t.key)}
                        aria-current={t.key === tab ? "page" : undefined}
                        className={cx(
                            "-mb-px shrink-0 border-b-2 px-3 py-2.5 text-sm font-semibold whitespace-nowrap transition",
                            t.key === tab ? "border-brand text-brand-secondary" : "border-transparent text-tertiary hover:text-secondary",
                        )}
                    >
                        {t.label}
                        {t.key === "actions" && open.length > 0 && (
                            <span className="ml-1.5 rounded-full bg-brand-primary px-1.5 py-0.5 text-xs text-brand-secondary">{open.length}</span>
                        )}
                    </Link>
                ))}
            </nav>

            {tab === "status" && closure && <PortalClosureCard projectId={p.id} closure={closure} readOnly={readOnly} />}
            {tab === "status" && <StatusTab view={view} />}
            {tab === "timeline" && <TimelineTab plan={p.plan} today={today} />}
            {tab === "actions" && (
                <section className="flex flex-col gap-3">
                    {view.actions.length === 0 ? (
                        <Empty
                            icon={CheckCircle}
                            title="Nothing for your team"
                            text="When the team needs a file, an answer or your approval, it shows here and you get an email."
                        />
                    ) : (
                        <ul className="flex flex-col gap-3">
                            {view.actions.map((a) => (
                                <ActionCard key={a.id} a={a} today={today} colleagues={colleagues.filter((c) => c.userId !== a.ownerId)} readOnly={readOnly} />
                            ))}
                        </ul>
                    )}
                </section>
            )}
            {tab === "documents" && <DocumentsTab docs={p.documents} readOnly={readOnly} />}
            {tab === "reports" && (
                <>
                    {reports.length === 0 ? (
                        <Empty icon={PresentationChart01} title="No reports shared yet" text="Reports the team shares with you will show here." />
                    ) : (
                        <PortalReports reports={reports} />
                    )}
                    <PortalQualitySection projectId={p.id} demos={quality?.demos ?? []} defects={quality?.defects ?? []} readOnly={readOnly} />
                </>
            )}
            {tab === "changes" && <ChangesTab changes={p.changes} onRequest={() => setRequesting(true)} />}

            {requesting && <RequestChangeSheet projectId={p.id} readOnly={readOnly} onClose={() => setRequesting(false)} />}
        </>
    );
};

const Empty = ({ icon: Icon, title, text }: { icon: typeof CheckCircle; title: string; text: string }) => (
    <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed border-secondary p-6">
        <span className="flex size-10 items-center justify-center rounded-lg bg-secondary text-fg-quaternary">
            <Icon className="size-5" />
        </span>
        <p className="font-display text-md font-semibold text-primary">{title}</p>
        <p className="max-w-md text-sm text-tertiary">{text}</p>
    </div>
);

const StatusTab = ({ view }: { view: PortalProjectView }) => {
    const p = view.project;
    return (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_320px]">
            <div className="flex flex-col gap-5">
                <section className="flex flex-col gap-3 rounded-xl border border-secondary p-5">
                    <div className="flex flex-wrap items-center gap-3">
                        <h2 className="flex-1 font-display text-md font-semibold text-primary">Where it stands</h2>
                        {view.label && <StatusPill label={view.label} />}
                    </div>
                    {view.progress && view.progress.actual !== null && (
                        <div className="flex flex-col gap-1.5">
                            <span className="h-2 w-full overflow-hidden rounded-full bg-quaternary">
                                <span className="block h-full rounded-full bg-brand-solid" style={{ width: `${Math.min(100, view.progress.actual)}%` }} />
                            </span>
                            <span className="text-sm text-tertiary">
                                {view.progress.actual}% done{view.progress.planned !== null ? `, ${view.progress.planned}% planned by now` : ""}
                            </span>
                        </div>
                    )}
                    {view.phase && <p className="text-sm text-secondary">Current phase: {view.phase.title}</p>}
                    {view.reasons.length > 0 && (
                        <ul className="flex flex-col gap-1.5">
                            {view.reasons.map((r) => (
                                <li key={r} className="flex items-start gap-2 text-sm text-secondary">
                                    <AlertCircle className="mt-0.5 size-4 shrink-0 text-fg-warning-primary" /> {r}
                                </li>
                            ))}
                        </ul>
                    )}
                    {view.statusAt && !p.statusHidden && <p className="text-xs text-quaternary">Status updated {ago(view.statusAt)}</p>}
                    {!p.hasBaseline && <p className="text-sm text-tertiary">The team is still planning. The timeline shows once the plan is agreed.</p>}
                </section>
                {p.blockers.length > 0 && (
                    <section className="flex flex-col gap-2 rounded-xl border border-secondary p-5">
                        <h2 className="font-display text-md font-semibold text-primary">Blockers</h2>
                        <ul className="flex flex-col gap-1.5">
                            {p.blockers.map((b) => (
                                <li key={b.id} className="text-sm text-secondary">
                                    {b.title}
                                    {b.waitingOnClient && <span className="ml-1 text-xs font-medium text-warning-primary">Waiting on your team</span>}
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
                <section className="flex flex-col gap-2 rounded-xl border border-secondary p-5">
                    <h2 className="font-display text-md font-semibold text-primary">Recent updates</h2>
                    {view.updates.length === 0 ? (
                        <p className="text-sm text-tertiary">Decisions and updates the team shares with you show here.</p>
                    ) : (
                        <ul className="flex flex-col gap-2">
                            {view.updates.map((u, i) => (
                                <li key={i} className="text-sm">
                                    <span className="text-secondary">{u.text}</span>
                                    <span className="block text-xs text-quaternary">{longDate(u.at)}</span>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            </div>
            <section className="flex h-fit flex-col gap-3 rounded-xl border border-secondary p-5">
                <h2 className="font-display text-md font-semibold text-primary">Next milestones</h2>
                {view.milestones.length === 0 ? (
                    <p className="text-sm text-tertiary">No milestones ahead.</p>
                ) : (
                    <ul className="flex flex-col gap-3">
                        {view.milestones.map((m) => (
                            <li key={m.id} className="flex items-start gap-3 text-sm">
                                <CalendarDate className="mt-0.5 size-4 shrink-0 text-fg-quaternary" />
                                <span className="min-w-0 flex-1">
                                    <span className="block text-primary">{m.title}</span>
                                    <span className="block text-xs text-tertiary">
                                        {longDate(m.date)}
                                        {m.moved && <span className="ml-1 font-medium text-warning-primary">Moved</span>}
                                    </span>
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    );
};

/** Gantt overview (M14.02.S2): phases as bars, milestones as markers, read only. */
const TimelineTab = ({ plan, today }: { plan: PortalPlanItem[]; today: string }) => {
    const rows = plan.filter((i) => i.type === "phase" || i.type === "milestone" || i.type === "deliverable").sort((a, b) => a.sortOrder - b.sortOrder);
    const dated = rows.filter((r) => r.startDate || r.endDate);
    if (!dated.length) return <Empty icon={CalendarDate} title="No timeline yet" text="The timeline shows once the team has agreed the plan." />;
    const ms = (d: string) => Date.parse(`${d.slice(0, 10)}T00:00:00Z`);
    const lo = Math.min(...dated.map((r) => ms((r.startDate ?? r.endDate)!)));
    const hi = Math.max(...dated.map((r) => ms((r.endDate ?? r.startDate)!)), lo + 86400000);
    const pos = (d: string) => ((ms(d) - lo) / (hi - lo)) * 100;
    const todayAt = ms(today) >= lo && ms(today) <= hi ? pos(today) : null;
    const ordered = rows.filter((r) => r.type === "phase").flatMap((ph) => [ph, ...rows.filter((r) => r.parentId === ph.id)]);
    const shown = ordered.length ? ordered : rows;
    return (
        <>
            {/* On a phone the timeline is a list of phases and milestones (M14.02.S2). */}
            <ol className="flex flex-col gap-2 sm:hidden" aria-label="Timeline">
                {shown.map((r) => (
                    <li
                        key={r.id}
                        className={cx("flex items-baseline gap-3 text-sm", r.type === "phase" ? "pt-2 font-semibold text-primary" : "pl-3 text-secondary")}
                        data-timeline-item
                    >
                        <span className="min-w-0 flex-1">{r.title}</span>
                        <span className="shrink-0 text-xs text-tertiary">
                            {r.type === "milestone" ? shortDate(r.startDate) : `${shortDate(r.startDate) ?? "?"} to ${shortDate(r.endDate) ?? "?"}`}
                            {r.status === "done" ? ", done" : ""}
                        </span>
                    </li>
                ))}
            </ol>
            <div className="hidden overflow-x-auto rounded-xl border border-secondary sm:block">
                <div className="min-w-[640px]">
                    <div className="flex border-b border-secondary bg-secondary/40 px-4 py-2 text-xs text-tertiary">
                        <span className="w-48 shrink-0">Phase or milestone</span>
                        <span className="flex flex-1 justify-between">
                            <span>{shortDate(new Date(lo).toISOString())}</span>
                            <span>{shortDate(new Date(hi).toISOString())}</span>
                        </span>
                    </div>
                    <ul>
                        {shown.map((r) => {
                            const s = r.startDate ?? r.endDate;
                            const e = r.endDate ?? r.startDate;
                            return (
                                <li key={r.id} className="flex items-center border-t border-secondary px-4 py-2 first:border-t-0" data-timeline-row>
                                    <span
                                        className={cx(
                                            "w-48 shrink-0 truncate pr-3 text-sm",
                                            r.type === "phase" ? "font-semibold text-primary" : "pl-3 text-secondary",
                                        )}
                                    >
                                        {r.title}
                                    </span>
                                    <span className="relative h-6 flex-1">
                                        {todayAt !== null && (
                                            <span className="absolute inset-y-0 w-px bg-brand-solid/40" style={{ left: `${todayAt}%` }} aria-hidden />
                                        )}
                                        {r.type === "milestone" &&
                                            r.firstStart &&
                                            s &&
                                            r.firstStart !== s &&
                                            ms(r.firstStart) >= lo &&
                                            ms(r.firstStart) <= hi && (
                                                <span
                                                    className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-brand-solid opacity-25"
                                                    style={{ left: `${pos(r.firstStart)}%` }}
                                                    title={`First agreed for ${longDate(r.firstStart)}`}
                                                />
                                            )}
                                        {s && e && r.type === "milestone" ? (
                                            <span
                                                className={cx(
                                                    "absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rotate-45",
                                                    r.status === "done" ? "bg-success-solid" : "bg-brand-solid",
                                                )}
                                                style={{ left: `${pos(s)}%` }}
                                                title={`${r.title}, ${longDate(s)}`}
                                            />
                                        ) : s && e ? (
                                            <span
                                                className={cx(
                                                    "absolute top-1/2 h-3 -translate-y-1/2 rounded-full",
                                                    r.type === "phase" ? "bg-brand-solid" : "bg-brand-secondary_alt ring-1 ring-brand ring-inset",
                                                    r.status === "done" && "opacity-50",
                                                )}
                                                style={{ left: `${pos(s)}%`, width: `${Math.max(1, pos(e) - pos(s))}%` }}
                                                title={`${r.title}, ${longDate(s)} to ${longDate(e)}`}
                                            />
                                        ) : null}
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            </div>
        </>
    );
};

const DocumentsTab = ({ docs, readOnly }: { docs: PortalProjectView["project"]["documents"]; readOnly: boolean }) => {
    const [error, setError] = useState<string | null>(null);
    const [pending, start] = useTransition();
    if (!docs.length)
        return <Empty icon={File06} title="No documents shared yet" text="Documents the team shares with you, and files your team uploads, show here." />;
    const openDoc = (id: string) =>
        start(async () => {
            setError(null);
            if (readOnly) return setError("This is a preview. Files open for the client only.");
            const r = await openDocumentAction(id).catch(() => ({ ok: false as const, message: "We couldn't reach the portal. Try again." }));
            if (r.ok) window.open(r.url, "_blank", "noopener");
            else setError(r.message);
        });
    return (
        <section className="flex flex-col gap-3">
            {error && <FormAlert>{error}</FormAlert>}
            <ul className="divide-y divide-secondary rounded-xl border border-secondary">
                {docs.map((d) => (
                    <li key={d.id} className="flex flex-wrap items-center gap-3 px-4 py-3" data-portal-document>
                        <FolderCheck className="size-5 shrink-0 text-fg-quaternary" />
                        <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm text-primary">{d.title}</span>
                            <span className="block text-xs text-tertiary">
                                {d.fromClient ? "From your team" : "Shared by the team"}, {longDate(d.addedAt)}
                                {d.version && d.version > 1 ? `, version ${d.version}` : ""}
                            </span>
                        </span>
                        <Button size="sm" color="secondary" isDisabled={pending} onClick={() => openDoc(d.id)}>
                            Open
                        </Button>
                    </li>
                ))}
            </ul>
        </section>
    );
};

const ChangesTab = ({ changes, onRequest }: { changes: PortalProjectView["project"]["changes"]; onRequest: () => void }) =>
    changes.length === 0 ? (
        <div className="flex flex-col items-start gap-3">
            <Empty
                icon={MessagePlusSquare}
                title="No changes yet"
                text="Changes to the agreed plan, and the changes your team asks for, show here with where they stand."
            />
            <Button color="secondary" onClick={onRequest}>
                Request a change
            </Button>
        </div>
    ) : (
        <ul className="flex flex-col gap-3">
            {changes.map((c) => (
                <li key={c.id} className="flex flex-col gap-1 rounded-xl border border-secondary p-4" data-portal-change>
                    <span className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-tertiary">CR-{String(c.number).padStart(2, "0")}</span>
                        <span className="min-w-0 flex-1 text-sm font-semibold text-primary">{c.title}</span>
                        <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary ring-1 ring-secondary ring-inset">
                            {portalChangeStatus(c.status)}
                        </span>
                    </span>
                    {c.summary && <p className="text-sm whitespace-pre-wrap text-secondary">{c.summary}</p>}
                    <span className="text-xs text-quaternary">
                        {c.mine ? "Asked by your team" : "Raised by the team"}, {longDate(c.requestedOn)}
                    </span>
                </li>
            ))}
        </ul>
    );

/** Request a change (M14.08): what, why, how urgent, and any files. It reaches the PM as a change request. */
const RequestChangeSheet = ({ projectId, readOnly, onClose }: { projectId: string; readOnly: boolean; onClose: () => void }) => {
    const router = useRouter();
    const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const [pending, start] = useTransition();
    const [sent, setSent] = useState(false);
    const submit = (form: HTMLFormElement) =>
        start(async () => {
            if (readOnly) return setMsg({ tone: "error", text: "This is a preview. Nothing is sent." });
            const r = await requestChangeAction(projectId, new FormData(form)).catch(() => ({
                ok: false as const,
                message: "We couldn't reach the portal. Try again.",
            }));
            setMsg({ tone: r.ok ? "success" : "error", text: r.message });
            if (r.ok) {
                setSent(true);
                router.refresh();
            }
        });
    return (
        <Sheet
            open
            onClose={onClose}
            title="Request a change"
            description="Tell the team what you'd like to change and why. They'll assess it and come back to you."
        >
            {msg && <FormAlert tone={msg.tone}>{msg.text}</FormAlert>}
            {sent ? (
                <Button onClick={onClose}>Done</Button>
            ) : (
                <form
                    className="flex flex-col gap-4"
                    onSubmit={(e) => {
                        e.preventDefault();
                        submit(e.currentTarget);
                    }}
                >
                    <label className="flex flex-col gap-1.5 text-sm">
                        <span className="font-medium text-secondary">What would you like to change?</span>
                        <input name="title" required maxLength={200} className={input} />
                    </label>
                    <label className="flex flex-col gap-1.5 text-sm">
                        <span className="font-medium text-secondary">Why (optional)</span>
                        <textarea name="why" rows={3} maxLength={5000} className={area} />
                    </label>
                    <label className="flex flex-col gap-1.5 text-sm">
                        <span className="font-medium text-secondary">How urgent is it?</span>
                        <select name="urgency" defaultValue="normal" className={input}>
                            <option value="low">Not urgent</option>
                            <option value="normal">Normal</option>
                            <option value="high">Urgent</option>
                        </select>
                    </label>
                    <label className="flex flex-col gap-1.5 text-sm">
                        <span className="font-medium text-secondary">Files (optional, up to 5)</span>
                        <input
                            name="files"
                            type="file"
                            multiple
                            className="text-sm text-secondary file:mr-3 file:rounded-lg file:border-0 file:bg-secondary file:px-3 file:py-2 file:text-sm file:font-semibold file:text-secondary"
                        />
                    </label>
                    <div className="flex justify-end gap-3">
                        <Button color="secondary" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button type="submit" isLoading={pending}>
                            Send request
                        </Button>
                    </div>
                </form>
            )}
        </Sheet>
    );
};

/* ------------------------------------ Settings: away and backup (M14.05) ------------------------------------ */

export const PortalSettingsScreen = ({ me, readOnly = false, homeHref = "/portal" }: { me: PortalMe; readOnly?: boolean; homeHref?: string }) => {
    const router = useRouter();
    const [from, setFrom] = useState(me.awayFrom ?? "");
    const [until, setUntil] = useState(me.awayUntil ?? "");
    const [backup, setBackup] = useState(me.backup ?? me.colleagues[0]?.userId ?? "");
    const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const [pending, start] = useTransition();
    const save = (value: { from: string; until: string; backup: string } | null) =>
        start(async () => {
            if (readOnly) return setMsg({ tone: "error", text: "This is a preview. Nothing is saved." });
            if (value && (!value.from || !value.until || value.until < value.from))
                return setMsg({ tone: "error", text: "Pick a start date and an end date after it." });
            const r = await setAwayAction(value).catch(() => ({ ok: false as const, message: "We couldn't reach the portal. Try again." }));
            setMsg({ tone: r.ok ? "success" : "error", text: r.message });
            if (r.ok) {
                if (!value) (setFrom(""), setUntil(""));
                router.refresh();
            }
        });
    return (
        <>
            <div className="flex hw-rise flex-col gap-1">
                <Link href={homeHref} className="text-sm font-semibold text-tertiary hover:text-secondary">
                    All projects
                </Link>
                <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">Settings</h1>
            </div>
            <section className="flex max-w-xl hw-rise flex-col gap-4 rounded-xl border border-secondary p-5">
                <div className="flex flex-col gap-1">
                    <h2 className="font-display text-md font-semibold text-primary">When you're away</h2>
                    <p className="text-sm text-tertiary">
                        {me.approver
                            ? "Requests for your approval also go to your backup on these dates. Whoever answers first decides."
                            : "Only Approvers can name a backup. Ask your team's administrator if you need to approve things."}
                    </p>
                </div>
                {msg && <FormAlert tone={msg.tone}>{msg.text}</FormAlert>}
                {me.approver &&
                    (me.colleagues.length === 0 ? (
                        <p className="text-sm text-tertiary">No one else in your team is an Approver yet, so there's no one to be your backup.</p>
                    ) : (
                        <>
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <label className="flex flex-col gap-1.5 text-sm">
                                    <span className="font-medium text-secondary">From</span>
                                    <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={input} />
                                </label>
                                <label className="flex flex-col gap-1.5 text-sm">
                                    <span className="font-medium text-secondary">Until</span>
                                    <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className={input} />
                                </label>
                            </div>
                            <label className="flex flex-col gap-1.5 text-sm">
                                <span className="font-medium text-secondary">Backup approver</span>
                                <select value={backup} onChange={(e) => setBackup(e.target.value)} className={input}>
                                    {me.colleagues.map((c) => (
                                        <option key={c.userId} value={c.userId}>
                                            {c.name}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <div className="flex flex-wrap justify-end gap-3">
                                {me.awayFrom && (
                                    <Button color="secondary" isDisabled={pending} onClick={() => save(null)}>
                                        Clear dates
                                    </Button>
                                )}
                                <Button isLoading={pending} onClick={() => save({ from, until, backup })}>
                                    Save
                                </Button>
                            </div>
                        </>
                    ))}
            </section>
        </>
    );
};
