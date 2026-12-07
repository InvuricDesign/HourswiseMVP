"use client";

import { ArrowRight, Building07, Calendar, CheckCircle, Edit05, File06, Users01 } from "@untitledui/icons";
import { addProjectDocumentsAction, updateProjectAction } from "@/app/(app)/projects/actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { Ghost } from "@/components/hourswise/previews";
import { DocumentDropzone, formatBytes } from "@/components/hourswise/projects/document-dropzone";
import { ProjectForm, type ProjectFormValues } from "@/components/hourswise/projects/project-form";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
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
    scopeSummary: string | null;
    deliverables: string[];
    budget: string | null;
    source: "manual" | "documents";
};

export type PlanSummary = {
    itemCount: number;
    phases: { id: string; title: string; startDate: string | null; endDate: string | null }[];
    start: string | null;
    end: string | null;
    criticalCount: number;
    baseline: { version: number; approvedAt: string } | null;
};

type SetupItem = { id: string; title: string; description: string; optional?: boolean };

const formatDate = (iso: string | null) =>
    iso ? new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : null;

/** Where each outstanding setup item is resolved (SOW: items link to the workflow that resolves them). */
const resolveLink = (projectId: string, id: string): { href: string; label: string } | null =>
    ({
        client_contacts: { href: `/projects/${projectId}/edit#contacts`, label: "Add contacts" },
        dates: { href: `/projects/${projectId}/edit#dates`, label: "Set dates" },
        scope: { href: `/projects/${projectId}/edit#scope`, label: "Add scope" },
        documents: { href: "#documents", label: "Upload" },
        team: { href: "/people", label: "Invite" },
        plan: { href: `/projects/${projectId}/plan`, label: "Open plan" },
    })[id] ?? null;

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
                                    style={{ left: `${pos(ph.startDate)}%`, width: `${Math.max(1.5, pos(ph.endDate) - pos(ph.startDate) + (DAY / (max - min)) * 100)}%` }}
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

export const ProjectOverview = ({
    project,
    setupItems,
    setupProgress,
    contacts,
    documents,
    banner,
    warning,
    plan,
}: {
    project: ProjectView;
    setupItems: SetupItem[];
    setupProgress: number;
    contacts: { id: string; name: string; email: string | null; role: string | null }[];
    documents: { id: string; fileName: string; sizeBytes: number | null; createdAt: string }[];
    banner: "created" | "updated" | null;
    warning: string | null;
    plan: PlanSummary;
}) => {
    const required = setupItems.filter((i) => !i.optional);
    const dates = project.startDate || project.endDate ? `${formatDate(project.startDate) ?? "?"}  to  ${formatDate(project.endDate) ?? "?"}` : null;

    return (
        <>
            <ProjectHeader
                projectId={project.id}
                projectName={project.name}
                active="overview"
                actions={
                    <Button size="sm" color="secondary" iconLeading={Edit05} href={`/projects/${project.id}/edit`}>
                        Edit details
                    </Button>
                }
            />

            <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 pt-10 pb-16 lg:px-8">
                {banner === "created" && (
                    <FormAlert tone="success" title="Project created">
                        {required.length
                            ? "Here's what's left to set up. You can do it now or whenever you're ready."
                            : "Everything needed to start is in place."}
                        {warning && <span className="mt-1 block text-warning-primary">{warning}</span>}
                    </FormAlert>
                )}
                {banner === "updated" && <FormAlert tone="success">Changes saved.</FormAlert>}

                <div className="flex hw-rise flex-col gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary ring-1 ring-secondary">
                            {project.kind === "client" ? <Building07 className="size-3.5" /> : <Users01 className="size-3.5" />}
                            {project.kind === "client" ? (project.clientName ?? "Client project") : "Internal project"}
                        </span>
                        {project.status === "active" ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-success-primary px-2.5 py-0.5 text-xs font-medium text-success-primary">
                                <span className="size-1.5 rounded-full bg-success-solid" /> Active
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-warning-primary px-2.5 py-0.5 text-xs font-medium text-warning-primary">
                                <span className="size-1.5 rounded-full bg-warning-solid" /> {project.status === "planning" ? "Planning" : "Setting up"}
                            </span>
                        )}
                    </div>
                    <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">{project.name}</h1>
                    {project.description && <p className="max-w-3xl text-md text-tertiary">{project.description}</p>}
                </div>

                <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
                    <div className="flex min-w-0 flex-col gap-6">
                        {/* Outstanding setup items */}
                        <Card
                            title="Finish setting up"
                            action={<span className="text-sm font-medium text-tertiary">{setupProgress}% done</span>}
                            className="hw-rise"
                        >
                            <div
                                className="mb-4 h-1.5 overflow-hidden rounded-full bg-secondary"
                                role="progressbar"
                                aria-valuenow={setupProgress}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-label="Setup progress"
                            >
                                <span className="block h-full rounded-full bg-brand-solid transition-all" style={{ width: `${setupProgress}%` }} />
                            </div>
                            {setupItems.length === 0 ? (
                                <p className="flex items-center gap-2 text-sm text-success-primary">
                                    <CheckCircle className="size-5" /> Setup is complete.
                                </p>
                            ) : (
                                <ul className="-mx-2 flex flex-col">
                                    {setupItems.map((item) => {
                                        const link = resolveLink(project.id, item.id);
                                        return (
                                            <li key={item.id} className="flex items-center gap-3 rounded-lg px-2 py-3 transition hover:bg-primary_hover">
                                                <span className="size-[18px] shrink-0 rounded-full ring-[1.5px] ring-secondary ring-inset" />
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-sm font-medium text-primary">
                                                        {item.title}
                                                        {item.optional && <span className="ml-1.5 text-xs font-normal text-quaternary">Optional</span>}
                                                    </p>
                                                    <p className="text-sm text-tertiary">{item.description}</p>
                                                </div>
                                                {link ? (
                                                    <a
                                                        href={link.href}
                                                        className="flex shrink-0 items-center gap-1 text-sm font-semibold text-brand-secondary transition hover:text-brand-secondary_hover"
                                                    >
                                                        {link.label} <ArrowRight className="size-4" />
                                                    </a>
                                                ) : (
                                                    <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-tertiary">
                                                        Coming next
                                                    </span>
                                                )}
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                        </Card>

                        <PlanCard projectId={project.id} plan={plan} />

                        {/* Scope: in the main column so long SOW scopes have room */}
                        <Card
                            id="scope"
                            title="Scope"
                            action={
                                <a href={`/projects/${project.id}/edit#scope`} className="text-sm font-semibold text-brand-secondary transition hover:text-brand-secondary_hover">
                                    Edit
                                </a>
                            }
                            className="hw-rise"
                        >
                            {project.scopeSummary || project.deliverables.length ? (
                                <div className="flex flex-col gap-5">
                                    {project.scopeSummary && <p className="max-w-3xl text-sm leading-6 whitespace-pre-line text-secondary">{project.scopeSummary}</p>}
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
                                    No scope yet.{" "}
                                    <a href={`/projects/${project.id}/edit#scope`} className="font-semibold text-brand-secondary">
                                        Add it
                                    </a>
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
                                        <li key={d.id} className="flex items-center gap-3 px-4 py-3">
                                            <span className="flex size-9 items-center justify-center rounded-lg bg-secondary text-fg-quaternary">
                                                <File06 className="size-[18px]" />
                                            </span>
                                            <div className="min-w-0 flex-1">
                                                <p className="truncate text-sm font-medium text-primary">{d.fileName}</p>
                                                <p className="text-xs text-tertiary">
                                                    {d.sizeBytes ? `${formatBytes(d.sizeBytes)}  ·  ` : ""}Added{" "}
                                                    {new Date(d.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                                                </p>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            <DocumentDropzone
                                compact
                                action={addProjectDocumentsAction.bind(null, project.id)}
                                title={documents.length ? "Add more documents" : "Upload the SOW, PRD or proposal"}
                                description="Keep agreed scope in one place. PDF, Word or text, up to 20 MB."
                                submitLabel="Upload"
                                pendingLabel="Uploading"
                            />
                        </Card>
                    </div>

                    <aside className="flex flex-col gap-6">
                        <Card title="Details" className="hw-rise">
                            <dl className="-my-2.5 divide-y divide-secondary">
                                {project.kind === "client" && <Detail label="Client" value={project.clientName} />}
                                <Detail label="Dates" value={dates} />
                                <Detail label="Time zone" value={project.timezone?.replace(/_/g, " ") ?? null} />
                                <Detail label="Budget" value={project.budget} />
                                <Detail label="Set up from" value={project.source === "documents" ? "Uploaded documents" : "Manual setup"} />
                            </dl>
                        </Card>

                        {project.kind === "client" && (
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
                                    <p className="text-sm text-tertiary">
                                        No contacts yet.{" "}
                                        <a href={`/projects/${project.id}/edit#contacts`} className="font-semibold text-brand-secondary">
                                            Add them
                                        </a>
                                    </p>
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

export const EditProjectForm = ({
    projectId,
    initial,
    existingContacts,
}: {
    projectId: string;
    initial: ProjectFormValues;
    existingContacts: { id: string; name: string; email: string | null; role: string | null }[];
}) => (
    <ProjectForm
        initial={initial}
        existingContacts={existingContacts}
        action={updateProjectAction.bind(null, projectId)}
        submitLabel="Save changes"
        pendingLabel="Saving"
        cancelHref={`/projects/${projectId}`}
    />
);
