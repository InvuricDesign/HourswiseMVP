"use client";

import { useState, useTransition } from "react";
import { Archive, ArrowRight, Building07, Calendar, Check, CheckCircle, Eye, File06, Settings01, Users01 } from "@untitledui/icons";
import { markSetupAction } from "@/app/(app)/projects/actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { Markdown } from "@/components/hourswise/markdown";
import { Ghost } from "@/components/hourswise/previews";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { HealthCard, HealthPill, MilestonesCard, ProgressCard } from "@/components/hourswise/projects/project-health";
import { NextStepsCard, SummaryCard } from "@/components/hourswise/projects/project-insights";
import { formatMoney } from "@/lib/currencies";
import { formatBytes } from "@/lib/files";
import type { HealthView } from "@/server/domain/health";
import type { SetupItem } from "@/server/domain/project";
import type { NextStepsView, SummaryView } from "@/server/services/project-insight-service";
import { cx } from "@/utils/cx";

type ProjectView = {
    id: string;
    name: string;
    kind: "client" | "internal";
    status: string;
    description: string | null;
    clientName: string | null;
    startDate: string | null;
    endDate: string | null;
    timezone: string | null;
    clientTimezone: string | null;
    scopeSummary: string | null;
    deliverables: string[];
    budgetAmount: number | null;
    budgetCurrency: string | null;
    budgetNote: string | null;
    source: "manual" | "documents";
};

type PlanSummary = {
    itemCount: number;
    phases: { id: string; title: string; startDate: string | null; endDate: string | null }[];
    start: string | null;
    end: string | null;
    criticalCount: number;
    baseline: { version: number; approvedAt: string } | null;
    /** Outstanding planning items (M07.07.S1): shown as a checklist after approval. */
    outstanding: { code: string; text: string; itemIds: string[] }[];
};

/** After approval, open planning items live on the overview until they're done (M07.07.S1). */
const OutstandingCard = ({ projectId, plan }: { projectId: string; plan: PlanSummary }) => {
    if (!plan.baseline || plan.outstanding.length === 0) return null;
    return (
        <Card title="Planning items to finish" className="hw-rise" id="outstanding">
            <p className="-mt-1 mb-3 text-sm text-tertiary">The plan is approved. These details are still open; they didn't block approval.</p>
            <ul className="flex flex-col divide-y divide-secondary">
                {plan.outstanding.map((o) => (
                    <li key={o.code} className="flex items-center gap-3 py-2.5 text-sm">
                        <span className="size-4 shrink-0 rounded border-[1.5px] border-primary" aria-hidden />
                        <span className="flex-1 text-secondary">{o.text}</span>
                        <a
                            href={`/projects/${projectId}/plan${o.itemIds[0] ? `?item=${o.itemIds[0]}` : ""}`}
                            className="shrink-0 font-semibold text-brand-secondary hover:underline"
                        >
                            Open
                        </a>
                    </li>
                ))}
            </ul>
        </Card>
    );
};

const formatDate = (iso: string | null) =>
    iso ? new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : null;

/** The Setup card (M05.03): each item Pending or Complete with one button. Hidden once everything is complete. */
const SetupCard = ({ projectId, items }: { projectId: string; items: SetupItem[] }) => {
    const [pending, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const done = items.filter((i) => i.done).length;
    if (items.length === 0 || done === items.length) return null;
    const mark = (item: SetupItem, on: boolean) =>
        start(async () => {
            setError(null);
            const r = await markSetupAction(projectId, item.key, on).catch(() => ({ ok: false, message: "We couldn't reach Hourswise. Try again." }));
            if (!r.ok) setError(r.message ?? "We couldn't save that. Try again.");
        });
    return (
        <Card
            title="Setup"
            action={
                <span className="text-sm font-medium text-tertiary">
                    {done} of {items.length} complete
                </span>
            }
            className="hw-rise"
        >
            {error && (
                <div className="mb-3">
                    <FormAlert>{error}</FormAlert>
                </div>
            )}
            <ul className="-mx-2 flex flex-col" aria-busy={pending}>
                {items.map((item) => (
                    <li key={item.key} className="flex flex-wrap items-center gap-3 rounded-lg px-2 py-3 transition hover:bg-primary_hover">
                        {item.done ? (
                            <span className="flex size-[18px] shrink-0 items-center justify-center rounded-full bg-brand-solid text-white">
                                <Check className="size-3" />
                            </span>
                        ) : (
                            <span className="size-[18px] shrink-0 rounded-full ring-[1.5px] ring-secondary ring-inset" />
                        )}
                        <div className="min-w-0 flex-1">
                            <p className={cx("text-sm font-medium", item.done ? "text-tertiary" : "text-primary")}>
                                {item.title}
                                <span className={cx("ml-2 text-xs font-normal", item.done ? "text-success-primary" : "text-quaternary")}>
                                    {item.done ? "Complete" : "Pending"}
                                </span>
                            </p>
                            {!item.done && <p className="text-sm text-tertiary">{item.description}</p>}
                        </div>
                        {!item.done && item.action && (
                            <a
                                href={item.action.href}
                                className="flex shrink-0 items-center gap-1 text-sm font-semibold text-brand-secondary transition hover:text-brand-secondary_hover"
                            >
                                {item.action.label} <ArrowRight className="size-4" />
                            </a>
                        )}
                        {!item.done && item.markLabel && (
                            <button
                                type="button"
                                disabled={pending}
                                onClick={() => mark(item, true)}
                                className="shrink-0 text-sm font-semibold text-tertiary transition hover:text-secondary disabled:opacity-50"
                            >
                                {item.markLabel}
                            </button>
                        )}
                        {item.done && item.markLabel && (
                            <button
                                type="button"
                                disabled={pending}
                                onClick={() => mark(item, false)}
                                className="shrink-0 text-xs font-semibold text-quaternary transition hover:text-secondary disabled:opacity-50"
                            >
                                Undo
                            </button>
                        )}
                    </li>
                ))}
            </ul>
        </Card>
    );
};

const Card = ({
    title,
    action,
    children,
    id,
    className,
}: {
    title: string;
    action?: React.ReactNode;
    children: React.ReactNode;
    id?: string;
    className?: string;
}) => (
    <section id={id} className={cx("scroll-mt-24 rounded-xl border border-secondary p-5", className)}>
        <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="font-display text-md font-semibold text-primary">{title}</h2>
            {action}
        </div>
        {children}
    </section>
);

const Detail = ({ label, value }: { label: string; value: string | null }) => (
    <div className="flex items-baseline justify-between gap-4 py-2.5 text-sm">
        <dt className="text-tertiary">{label}</dt>
        <dd className={cx("text-right", value ? "font-medium text-primary" : "text-quaternary")}>{value ?? "Not set"}</dd>
    </div>
);

const PlanCard = ({ projectId, plan }: { projectId: string; plan: PlanSummary }) => {
    const href = `/projects/${projectId}/plan`;
    if (plan.itemCount === 0) {
        return (
            <Card title="Project plan" className="hw-rise">
                <div className="relative overflow-hidden rounded-lg">
                    <div aria-hidden className="flex flex-col gap-3 py-2 opacity-60">
                        {[
                            ["ml-0 w-2/5", "w-24"],
                            ["ml-[25%] w-1/3", "w-20"],
                            ["ml-[45%] w-2/5", "w-28"],
                        ].map(([bar, label], i) => (
                            <div key={i} className="flex items-center gap-4">
                                <Ghost className={cx("h-2 shrink-0", label)} />
                                <div className="relative h-5 flex-1">
                                    <span className={cx("absolute inset-y-0 rounded-md bg-brand-primary ring-1 ring-brand-200", bar)} />
                                </div>
                            </div>
                        ))}
                    </div>
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-linear-to-r from-white/60 via-white/90 to-white/60">
                        <p className="max-w-sm text-center text-sm text-tertiary">
                            <span className="font-semibold text-primary">No plan yet.</span> Draft one with AI from your documents, or build it yourself.
                        </p>
                        <Button size="sm" href={href} iconTrailing={ArrowRight}>
                            Start the plan
                        </Button>
                    </div>
                </div>
            </Card>
        );
    }

    const DAY = 86400000;
    const min = plan.start ? new Date(`${plan.start}T00:00:00`).getTime() : 0;
    const max = plan.end ? new Date(`${plan.end}T00:00:00`).getTime() + DAY : 1;
    const pos = (iso: string) => ((new Date(`${iso}T00:00:00`).getTime() - min) / (max - min)) * 100;

    return (
        <Card
            title="Project plan"
            action={
                <a href={href} className="flex items-center gap-1 text-sm font-semibold text-brand-secondary transition hover:text-brand-secondary_hover">
                    Open plan <ArrowRight className="size-4" />
                </a>
            }
            className="hw-rise"
        >
            <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-tertiary">
                {plan.baseline ? (
                    <span className="inline-flex items-center gap-1.5 font-medium text-success-primary">
                        <CheckCircle className="size-4" /> Baseline v{plan.baseline.version} approved
                    </span>
                ) : (
                    <span className="font-medium text-warning-primary">Draft, not approved yet</span>
                )}
                <span>
                    {formatDate(plan.start) ?? "?"} to {formatDate(plan.end) ?? "?"}
                </span>
                <span>{plan.itemCount} items</span>
                {plan.criticalCount > 0 && <span>{plan.criticalCount} on the critical path</span>}
            </div>
            <a href={href} className="-mx-2 flex flex-col gap-2 rounded-lg px-2 py-2 transition hover:bg-primary_hover">
                {plan.phases.slice(0, 6).map((ph) => (
                    <div key={ph.id} className="flex items-center gap-4">
                        <span className="w-36 shrink-0 truncate text-sm text-secondary">{ph.title}</span>
                        <div className="relative h-4 flex-1 rounded bg-secondary">
                            {ph.startDate && ph.endDate && (
                                <span
                                    className="absolute inset-y-0 rounded bg-brand-solid"
                                    style={{
                                        left: `${pos(ph.startDate)}%`,
                                        width: `${Math.max(1.5, pos(ph.endDate) - pos(ph.startDate) + (DAY / (max - min)) * 100)}%`,
                                    }}
                                />
                            )}
                        </div>
                    </div>
                ))}
                {plan.phases.length > 6 && <p className="text-xs text-quaternary">and {plan.phases.length - 6} more phases</p>}
            </a>
        </Card>
    );
};

type AttentionRow = { key: string; title: string; detail: string | null; action: { label: string; href: string } };

/** What the overview shows beyond the record itself (M05.05 to M05.08, M05.10). */
export type OverviewExtras = {
    health: HealthView;
    healthNote: { text: string; byName: string | null; at: string } | null;
    pmNames: string[];
    owners: Record<string, string>;
    summary: SummaryView;
    steps: NextStepsView;
    attention: AttentionRow[];
    /** PM or Admin of an active project: edits, notes, settings. */
    canManage: boolean;
    canSeeBudget: boolean;
    archivedAt: string | null;
    /** Communication Window (Spec D M13.07): when the team and the client both work, in the viewer's time. */
    overlap?: string | null;
};

const NeedsAttentionCard = ({ items }: { items: AttentionRow[] }) =>
    items.length === 0 ? null : (
        <Card title="Needs attention" className="hw-rise">
            <ul className="-mx-2 flex flex-col">
                {items.map((a) => (
                    <li key={a.key} className="flex items-center gap-3 rounded-lg px-2 py-2.5 transition hover:bg-primary_hover">
                        <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-primary">{a.title}</p>
                            {a.detail && <p className="text-sm text-tertiary">{a.detail}</p>}
                        </div>
                        <a href={a.action.href} className="shrink-0 text-sm font-semibold text-brand-secondary hover:underline">
                            {a.action.label}
                        </a>
                    </li>
                ))}
            </ul>
        </Card>
    );

export const ProjectOverview = ({
    project,
    setupItems,
    contacts,
    documents,
    banner,
    warning,
    plan,
    extras,
    preview = false,
}: {
    project: ProjectView;
    setupItems: SetupItem[];
    contacts: { id: string; name: string; email: string | null; role: string | null }[];
    documents: { id: string; fileName: string; sizeBytes: number | null; createdAt: string }[];
    banner: "created" | "updated" | "approved" | "restored" | null;
    warning: string | null;
    plan: PlanSummary;
    extras: OverviewExtras;
    preview?: boolean;
}) => {
    const pendingSetup = setupItems.filter((i) => !i.done);
    const dates = project.startDate || project.endDate ? `${formatDate(project.startDate) ?? "?"}  to  ${formatDate(project.endDate) ?? "?"}` : null;
    const archived = !!extras.archivedAt;
    const manage = extras.canManage && !archived;

    return (
        <>
            <ProjectHeader
                projectId={project.id}
                projectName={project.name}
                active="overview"
                assistant={!preview}
                actions={
                    extras.canManage ? (
                        <>
                            {project.kind === "client" && (
                                <Button size="sm" color="tertiary" iconLeading={Eye} href={preview ? "#" : `/client-preview/${project.id}`}>
                                    Preview as client
                                </Button>
                            )}
                            <Button size="sm" color="secondary" iconLeading={Settings01} href={`/projects/${project.id}/edit`}>
                                Project settings
                            </Button>
                        </>
                    ) : undefined
                }
            />

            <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 pt-10 pb-16 lg:px-8">
                {banner === "created" && (
                    <FormAlert tone="success" title="Project created">
                        {pendingSetup.length
                            ? "Here's what's left to set up. You can do it now or whenever you're ready."
                            : "Everything needed to start is in place."}
                        {warning && <span className="mt-1 block text-warning-primary">{warning}</span>}
                    </FormAlert>
                )}
                {banner === "updated" && <FormAlert tone="success">Changes saved.</FormAlert>}
                {banner === "restored" && <FormAlert tone="success">Project restored. It is active again.</FormAlert>}
                {archived && (
                    <div className="flex hw-rise flex-wrap items-center gap-3 rounded-xl bg-secondary px-4 py-3 ring-1 ring-secondary ring-inset">
                        <Archive className="size-5 text-fg-quaternary" />
                        <p className="flex-1 text-sm text-secondary">
                            <span className="font-semibold text-primary">Archived on {formatDate(extras.archivedAt!.slice(0, 10))}.</span> This project is read
                            only.
                        </p>
                        {extras.canManage && (
                            <Button size="sm" color="secondary" href={`/projects/${project.id}/edit#danger`}>
                                Restore
                            </Button>
                        )}
                    </div>
                )}
                {banner === "approved" && plan.baseline && (
                    <FormAlert tone="success" title={`Plan approved as baseline v${plan.baseline.version}`}>
                        Progress and changes are now measured against it.{plan.outstanding.length ? " The open planning items are listed below." : ""}
                    </FormAlert>
                )}

                <div className="flex hw-rise flex-col gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary ring-1 ring-secondary">
                            {project.kind === "client" ? <Building07 className="size-3.5" /> : <Users01 className="size-3.5" />}
                            {project.kind === "client" ? (project.clientName ?? "Client project") : "Internal project"}
                        </span>
                        {!archived && <HealthPill level={extras.health.level} size="sm" />}
                        {extras.overlap && (
                            <a
                                href={preview ? "#" : `/projects/${project.id}/communication?tab=stakeholders`}
                                className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary ring-1 ring-secondary hover:text-primary"
                                title="When your team and the client are both working"
                                data-overlap-pill
                            >
                                <Calendar className="size-3.5" /> {extras.overlap.startsWith("No ") ? extras.overlap : `Both working ${extras.overlap}`}
                            </a>
                        )}
                        {archived ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-tertiary ring-1 ring-secondary">
                                Archived
                            </span>
                        ) : project.status === "active" ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-success-primary px-2.5 py-0.5 text-xs font-medium text-success-primary">
                                <span className="size-1.5 rounded-full bg-success-solid" /> Active
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-warning-primary px-2.5 py-0.5 text-xs font-medium text-warning-primary">
                                <span className="size-1.5 rounded-full bg-warning-solid" />{" "}
                                {project.status === "on_hold" ? "On hold" : project.status === "closed" ? "Closed" : "Setting up"}
                            </span>
                        )}
                    </div>
                    <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">{project.name}</h1>
                    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-tertiary">
                        <span>
                            <span className="text-quaternary">PM</span> {extras.pmNames.length ? extras.pmNames.join(", ") : "Not set"}
                        </span>
                        <span>{dates ?? "Dates not set"}</span>
                        <span>{plan.baseline ? `Baseline v${plan.baseline.version}` : "No baseline yet"}</span>
                    </p>
                    {project.description && <p className="max-w-3xl text-md text-tertiary">{project.description}</p>}
                </div>

                <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
                    <div className="flex min-w-0 flex-col gap-6">
                        <HealthCard projectId={project.id} health={extras.health} note={extras.healthNote} canNote={manage && !preview} />

                        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                            <ProgressCard projectId={project.id} health={extras.health} />
                            <MilestonesCard projectId={project.id} health={extras.health} owners={extras.owners} />
                        </div>

                        <NeedsAttentionCard items={extras.attention} />

                        {manage && <SetupCard projectId={project.id} items={setupItems} />}

                        <NextStepsCard projectId={project.id} initial={extras.steps} canAct={!archived} preview={preview} />

                        <SummaryCard projectId={project.id} initial={extras.summary} preview={preview} />

                        <OutstandingCard projectId={project.id} plan={plan} />

                        <PlanCard projectId={project.id} plan={plan} />

                        {/* Scope: in the main column so long SOW scopes have room */}
                        <Card
                            id="scope"
                            title="Scope"
                            action={
                                manage ? (
                                    <a
                                        href={`/projects/${project.id}/edit#scope`}
                                        className="text-sm font-semibold text-brand-secondary transition hover:text-brand-secondary_hover"
                                    >
                                        Edit
                                    </a>
                                ) : undefined
                            }
                            className="hw-rise"
                        >
                            {project.scopeSummary || project.deliverables.length ? (
                                <div className="flex flex-col gap-5">
                                    {project.scopeSummary && <Markdown source={project.scopeSummary} className="max-w-3xl" />}
                                    {project.deliverables.length > 0 && (
                                        <div>
                                            <p className="mb-2 text-xs font-semibold tracking-wide text-quaternary uppercase">Deliverables</p>
                                            <ul className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                                                {project.deliverables.map((d) => (
                                                    <li key={d} className="flex gap-2.5 text-sm text-secondary">
                                                        <span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand-solid" /> {d}
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                    )}
                                </div>
                            ) : (
                                <p className="text-sm text-tertiary">
                                    No scope yet.
                                    {manage && (
                                        <>
                                            {" "}
                                            <a href={`/projects/${project.id}/edit#scope`} className="font-semibold text-brand-secondary">
                                                Add it
                                            </a>
                                        </>
                                    )}
                                </p>
                            )}
                        </Card>

                        {/* Documents */}
                        <Card
                            id="documents"
                            title="Documents"
                            action={
                                <span className="text-sm text-tertiary">
                                    {documents.length} file{documents.length === 1 ? "" : "s"}
                                </span>
                            }
                            className="hw-rise"
                        >
                            {documents.length > 0 && (
                                <ul className="mb-4 flex flex-col divide-y divide-secondary rounded-xl ring-1 ring-secondary">
                                    {documents.map((d) => (
                                        <li key={d.id} className="relative flex items-center gap-3 px-4 py-3 transition hover:bg-primary_hover">
                                            <span className="flex size-9 items-center justify-center rounded-lg bg-secondary text-fg-quaternary">
                                                <File06 className="size-[18px]" />
                                            </span>
                                            <div className="min-w-0 flex-1">
                                                <a
                                                    href={`/projects/${project.id}/documents/${d.id}`}
                                                    className="block truncate text-sm font-medium text-primary after:absolute after:inset-0"
                                                >
                                                    {d.fileName}
                                                </a>
                                                <p className="text-xs text-tertiary">
                                                    {d.sizeBytes ? `${formatBytes(d.sizeBytes)}  ·  ` : ""}Added{" "}
                                                    {new Date(d.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                                                </p>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            <Button size="sm" color="secondary" href={`/projects/${project.id}/documents`}>
                                {documents.length || archived ? "Open documents" : "Upload documents"}
                            </Button>
                        </Card>
                    </div>

                    <aside className="flex flex-col gap-6">
                        <Card title="Details" className="hw-rise">
                            <dl className="-my-2.5 divide-y divide-secondary">
                                {project.kind === "client" && <Detail label="Client" value={project.clientName} />}
                                <Detail label="Dates" value={dates} />
                                <Detail label="Time zone" value={project.timezone?.replace(/_/g, " ") ?? null} />
                                {project.kind === "client" && <Detail label="Client time zone" value={project.clientTimezone?.replace(/_/g, " ") ?? null} />}
                                {extras.canSeeBudget && (
                                    <Detail
                                        label="Budget"
                                        value={
                                            [formatMoney(project.budgetAmount, project.budgetCurrency), project.budgetNote].filter(Boolean).join("  ·  ") ||
                                            null
                                        }
                                    />
                                )}
                                <Detail label="Set up from" value={project.source === "documents" ? "Uploaded documents" : "Manual setup"} />
                            </dl>
                        </Card>

                        {project.kind === "client" && contacts.length > 0 && (
                            <Card title="Client contacts" className="hw-rise">
                                {contacts.length ? (
                                    <ul className="flex flex-col gap-3">
                                        {contacts.map((c) => (
                                            <li key={c.id} className="flex items-center gap-3">
                                                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-tertiary text-xs font-semibold text-secondary">
                                                    {c.name
                                                        .split(" ")
                                                        .map((w) => w[0])
                                                        .slice(0, 2)
                                                        .join("")
                                                        .toUpperCase()}
                                                </span>
                                                <div className="min-w-0">
                                                    <p className="truncate text-sm font-medium text-primary">{c.name}</p>
                                                    <p className="truncate text-xs text-tertiary">
                                                        {[c.role, c.email].filter(Boolean).join("  ·  ") || "No details"}
                                                    </p>
                                                </div>
                                            </li>
                                        ))}
                                    </ul>
                                ) : (
                                    <p className="text-sm text-tertiary">No contacts.</p>
                                )}
                            </Card>
                        )}

                        <Card title="Coming next" className="hw-rise">
                            <ul className="flex flex-col gap-2.5 text-sm text-tertiary">
                                {["Daily check-ins", "Risks and blockers", "Reports"].map((t) => (
                                    <li key={t} className="flex items-center gap-2.5">
                                        <Calendar className="size-4 text-fg-quaternary" /> {t}
                                    </li>
                                ))}
                            </ul>
                        </Card>
                    </aside>
                </div>
            </div>
        </>
    );
};
