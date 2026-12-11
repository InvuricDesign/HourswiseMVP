"use client";

import { useMemo, useState } from "react";
import { Archive, ArrowDown, ArrowUp, Building07, Diamond01, Edit05, Folder, Plus, SearchLg, Trash01, Users01 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { restoreDeletedAction } from "@/app/(app)/projects/[id]/edit/actions";
import { discardDraftAction } from "@/app/(app)/projects/actions";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { PageFrame } from "@/components/hourswise/app-shell";
import { FormAlert } from "@/components/hourswise/forms";
import { Select } from "@/components/hourswise/people/people-kit";
import { GhostTable, PreviewEmptyState } from "@/components/hourswise/previews";
import { type Health, healthOf } from "@/server/domain/home";
import { STEP_LABELS, type SetupStep } from "@/server/domain/project";
import { cx } from "@/utils/cx";

/** Projects (Spec B, M05.00): find and filter the projects I can see; Drafts and Archived tabs. */

export type ProjectRowView = {
    id: string;
    name: string;
    kind: "client" | "internal";
    status: string;
    clientName: string | null;
    pmIds: string[];
    pmNames: string[];
    hasBaseline: boolean;
    nextMilestone: { title: string; date: string } | null;
    updatedAt: string;
    archivedAt: string | null;
    /** Calculated health (M05.05); null without an approved baseline. */
    health?: Health | null;
    progress?: number | null;
    daysAhead?: number | null;
};

type DeletedRowView = { id: string; name: string; clientName: string | null; deletedAt: string; deletedByName: string | null };

/** Admins restore a deleted project within 30 days (M05.10). */
const RecentlyDeleted = ({ rows, preview }: { rows: DeletedRowView[]; preview?: boolean }) => {
    const router = useRouter();
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const restore = async (id: string) => {
        if (preview) return setError("This is a preview. Nothing is saved.");
        setBusy(id);
        setError(null);
        const r = await restoreDeletedAction(id).catch(() => ({ ok: false as const, message: "We couldn't reach Hourswise. Try again." }));
        setBusy(null);
        if (r.ok) router.push(`/projects/${id}?restored=1`);
        else setError("message" in r ? r.message : "Try again.");
    };
    const daysLeft = (iso: string) => Math.max(0, 30 - Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
    return (
        <section className="mt-10 hw-rise" aria-label="Recently deleted">
            <h2 className="font-display text-md font-semibold text-primary">Recently deleted</h2>
            <p className="mb-3 text-sm text-tertiary">Only Admins see this. Each project can be restored for 30 days after it was deleted.</p>
            {error && (
                <div className="mb-3">
                    <FormAlert>{error}</FormAlert>
                </div>
            )}
            <ul className="flex flex-col divide-y divide-secondary rounded-xl border border-secondary">
                {rows.map((d) => (
                    <li key={d.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                        <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-primary">{d.name}</p>
                            <p className="text-xs text-tertiary">
                                Deleted {short(d.deletedAt)}
                                {d.deletedByName ? ` by ${d.deletedByName}` : ""}. {daysLeft(d.deletedAt)} days left to restore.
                            </p>
                        </div>
                        <Button size="sm" color="secondary" isLoading={busy === d.id} onClick={() => restore(d.id)}>
                            Restore
                        </Button>
                    </li>
                ))}
            </ul>
        </section>
    );
};

export type DraftRowView = { id: string; title: string | null; step: SetupStep; updatedAt: string };

type Tab = "active" | "drafts" | "archived";
type SortKey = "health" | "name" | "client" | "pm" | "milestone" | "status" | "updated";

const HEALTH: Record<Health, { label: string; dot: string; rank: number }> = {
    off_track: { label: "Off track", dot: "bg-error-solid", rank: 0 },
    at_risk: { label: "At risk", dot: "bg-warning-solid", rank: 1 },
    on_track: { label: "On track", dot: "bg-success-solid", rank: 2 },
    no_data: { label: "Not enough data", dot: "bg-fg-quaternary", rank: 3 },
};

const STATUS: Record<string, string> = { active: "Active", on_hold: "On hold", closed: "Closed", setup: "Active", planning: "Active" };

const short = (iso: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : null);
const ago = (iso: string) => {
    const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
    return days <= 0 ? "Today" : days === 1 ? "Yesterday" : days < 30 ? `${days} days ago` : short(iso);
};

export const ProjectsTable = ({
    tab,
    projects,
    drafts,
    canCreate,
    usage,
    hrefFor = (h: string) => h,
    preview,
    deleted = [],
    notice = null,
}: {
    /** Recently deleted, for Admins on the Archived tab (M05.10). */
    deleted?: DeletedRowView[];
    notice?: string | null;
    tab: Tab;
    projects: ProjectRowView[];
    drafts: DraftRowView[];
    canCreate: boolean;
    /** "2 of 2 active projects on the Free plan", for PMs and Admins. */
    usage: string | null;
    hrefFor?: (href: string) => string;
    preview?: boolean;
}) => {
    const active = projects.filter((p) => !p.archivedAt);
    const archived = projects.filter((p) => p.archivedAt);
    const tabs: { key: Tab; label: string; count: number }[] = [
        { key: "active", label: "Active", count: active.length },
        ...(canCreate || drafts.length ? [{ key: "drafts" as Tab, label: "Drafts", count: drafts.length }] : []),
        { key: "archived", label: "Archived", count: archived.length },
    ];

    return (
        <PageFrame
            title="Projects"
            description="Every project you can see, with its health and what's next."
            actions={
                canCreate ? (
                    <Button size="sm" iconLeading={Plus} href={hrefFor("/projects/new")}>
                        New project
                    </Button>
                ) : undefined
            }
        >
            <div className="flex hw-rise flex-wrap items-end gap-4 border-b border-secondary">
                <nav aria-label="Project lists" className="-mb-px flex gap-5">
                    {tabs.map((t) => (
                        <a
                            key={t.key}
                            href={hrefFor(t.key === "active" ? "/projects" : `/projects?tab=${t.key}`)}
                            aria-current={tab === t.key ? "page" : undefined}
                            className={cx(
                                "flex items-center gap-2 border-b-2 pb-3 text-sm font-semibold transition",
                                tab === t.key ? "border-fg-brand-primary text-brand-secondary" : "border-transparent text-tertiary hover:text-secondary",
                            )}
                        >
                            {t.label}
                            <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-tertiary ring-1 ring-secondary">{t.count}</span>
                        </a>
                    ))}
                </nav>
                <span className="flex-1" />
                {usage && <p className="pb-3 text-sm text-tertiary">{usage}</p>}
            </div>

            {notice && (
                <div className="mt-6">
                    <FormAlert tone="success">{notice}</FormAlert>
                </div>
            )}
            <div className="mt-6">
                {tab === "drafts" ? (
                    <DraftList drafts={drafts} hrefFor={hrefFor} preview={preview} />
                ) : (
                    <ProjectList projects={tab === "archived" ? archived : active} archived={tab === "archived"} canCreate={canCreate} hrefFor={hrefFor} />
                )}
            </div>
            {tab === "archived" && deleted.length > 0 && <RecentlyDeleted rows={deleted} preview={preview} />}
        </PageFrame>
    );
};

const ProjectList = ({
    projects,
    archived,
    canCreate,
    hrefFor,
}: {
    projects: ProjectRowView[];
    archived: boolean;
    canCreate: boolean;
    hrefFor: (h: string) => string;
}) => {
    const [search, setSearch] = useState("");
    const [status, setStatus] = useState("all");
    const [client, setClient] = useState("all");
    const [pm, setPm] = useState("all");
    const [health, setHealth] = useState("all");
    const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "health", desc: false });

    const rows = useMemo(() => projects.map((p) => ({ ...p, health: healthOf(p, p.health ?? null) })), [projects]);
    const clients = useMemo(() => [...new Set(rows.map((r) => r.clientName).filter((c): c is string => Boolean(c)))].sort(), [rows]);
    const pms = useMemo(() => {
        const m = new Map<string, string>();
        rows.forEach((r) => r.pmIds.forEach((id, i) => m.set(id, r.pmNames[i] ?? "PM")));
        return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
    }, [rows]);

    const shown = useMemo(() => {
        const q = search.trim().toLowerCase();
        const filtered = rows.filter(
            (r) =>
                (!q || r.name.toLowerCase().includes(q) || (r.clientName ?? "").toLowerCase().includes(q)) &&
                (status === "all" || (STATUS[r.status] ?? r.status) === status) &&
                (client === "all" || (client === "internal" ? r.kind === "internal" : r.clientName === client)) &&
                (pm === "all" || r.pmIds.includes(pm)) &&
                (health === "all" || r.health === health),
        );
        const value = (r: (typeof filtered)[number]): string | number => {
            switch (sort.key) {
                case "health":
                    return HEALTH[r.health].rank;
                case "name":
                    return r.name.toLowerCase();
                case "client":
                    return (r.clientName ?? "~").toLowerCase();
                case "pm":
                    return (r.pmNames[0] ?? "~").toLowerCase();
                case "milestone":
                    return r.nextMilestone?.date ?? "9999";
                case "status":
                    return STATUS[r.status] ?? r.status;
                case "updated":
                    return -new Date(r.updatedAt).getTime();
            }
        };
        return [...filtered].sort((a, b) => {
            const x = value(a);
            const y = value(b);
            const c = x < y ? -1 : x > y ? 1 : -new Date(a.updatedAt).getTime() + new Date(b.updatedAt).getTime();
            return sort.desc ? -c : c;
        });
    }, [rows, search, status, client, pm, health, sort]);

    if (projects.length === 0)
        return archived ? (
            <div className="flex hw-rise flex-col items-center gap-3 rounded-xl border border-dashed border-secondary px-6 py-14 text-center">
                <span className="flex size-10 items-center justify-center rounded-lg bg-secondary text-fg-quaternary ring-1 ring-secondary">
                    <Archive className="size-5" />
                </span>
                <p className="font-display text-md font-semibold text-primary">No archived projects</p>
                <p className="max-w-sm text-sm text-tertiary">Paused or finished projects you archive move here, read only. Restore brings one back.</p>
            </div>
        ) : (
            <PreviewEmptyState
                icon={Folder}
                title="No projects yet"
                description={
                    canCreate
                        ? "Create a project to bring its documents, plan, team and daily updates into one place."
                        : "Projects you're added to will show here. In this workspace, only Admins and chosen people create projects."
                }
                actions={
                    canCreate && (
                        <Button size="md" iconLeading={Plus} href={hrefFor("/projects/new")}>
                            New project
                        </Button>
                    )
                }
                preview={<GhostTable rows={6} />}
            />
        );

    const header = (key: SortKey, label: string, className?: string) => (
        <th className={cx("px-4 py-3 font-medium", className)} aria-sort={sort.key === key ? (sort.desc ? "descending" : "ascending") : undefined}>
            <button
                type="button"
                onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : false }))}
                className="inline-flex items-center gap-1 transition hover:text-secondary"
            >
                {label}
                {sort.key === key && (sort.desc ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
            </button>
        </th>
    );

    return (
        <div className="flex flex-col gap-4">
            <div className="flex hw-rise flex-wrap items-center gap-3">
                <Input
                    aria-label="Search projects"
                    icon={SearchLg}
                    value={search}
                    onChange={setSearch}
                    placeholder="Search by name or client"
                    className="w-full sm:w-72"
                />
                <Select
                    value={status}
                    onChange={setStatus}
                    options={[
                        { value: "all", label: "Any status" },
                        ...[...new Set(rows.map((r) => STATUS[r.status] ?? r.status))].map((s) => ({ value: s, label: s })),
                    ]}
                    className="sm:w-40"
                />
                <Select
                    value={client}
                    onChange={setClient}
                    options={[{ value: "all", label: "Any client" }, { value: "internal", label: "Internal" }, ...clients.map((c) => ({ value: c, label: c }))]}
                    className="sm:w-44"
                />
                <Select
                    value={pm}
                    onChange={setPm}
                    options={[{ value: "all", label: "Any PM" }, ...pms.map(([id, name]) => ({ value: id, label: name }))]}
                    className="sm:w-44"
                />
                <Select
                    value={health}
                    onChange={setHealth}
                    options={[{ value: "all", label: "Any health" }, ...(Object.keys(HEALTH) as Health[]).map((h) => ({ value: h, label: HEALTH[h].label }))]}
                    className="sm:w-44"
                />
            </div>

            <div className="hw-rise overflow-x-auto rounded-xl border border-secondary" style={{ animationDelay: "60ms" }}>
                <table className="w-full min-w-[860px] text-left text-sm">
                    <thead className="border-b border-secondary bg-secondary text-xs text-tertiary">
                        <tr>
                            {header("name", "Project", "pl-5")}
                            {header("pm", "PM")}
                            {header("health", "Health")}
                            <th className="px-4 py-3 font-medium">Progress</th>
                            {header("milestone", "Next milestone")}
                            {header("status", "Status")}
                            {header("updated", "Updated", "pr-5 text-right")}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-secondary">
                        {shown.map((p) => (
                            <tr key={p.id} className="group relative transition hover:bg-primary_hover">
                                <td className="py-3.5 pr-4 pl-5">
                                    <a href={hrefFor(`/projects/${p.id}`)} className="flex items-center gap-3 after:absolute after:inset-0">
                                        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary font-display text-sm font-semibold text-secondary ring-1 ring-secondary">
                                            {p.name.slice(0, 1).toUpperCase()}
                                        </span>
                                        <span className="min-w-0">
                                            <span className="block truncate font-semibold text-primary">{p.name}</span>
                                            <span className="flex items-center gap-1 text-xs text-tertiary">
                                                {p.kind === "client" ? <Building07 className="size-3" /> : <Users01 className="size-3" />}
                                                {p.kind === "client" ? (p.clientName ?? "Client project") : "Internal"}
                                            </span>
                                        </span>
                                    </a>
                                </td>
                                <td className="px-4 py-3.5 text-secondary">
                                    {p.pmNames.length ? p.pmNames.join(", ") : <span className="text-quaternary">No PM</span>}
                                </td>
                                <td className="px-4 py-3.5">
                                    <span className="inline-flex items-center gap-1.5 text-secondary">
                                        <span className={cx("size-2 rounded-full", HEALTH[p.health].dot)} /> {HEALTH[p.health].label}
                                    </span>
                                </td>
                                <td className="px-4 py-3.5">
                                    {p.progress !== null && p.progress !== undefined ? (
                                        <span className="flex items-center gap-2">
                                            <span className="h-1.5 w-16 overflow-hidden rounded-full bg-secondary">
                                                <span className="block h-full rounded-full bg-brand-solid" style={{ width: `${p.progress}%` }} />
                                            </span>
                                            <span className="text-secondary tabular-nums">{p.progress}%</span>
                                            {p.daysAhead ? (
                                                <span className={cx("text-xs", p.daysAhead < 0 ? "text-warning-primary" : "text-tertiary")}>
                                                    {p.daysAhead < 0 ? `${-p.daysAhead}d behind` : `${p.daysAhead}d ahead`}
                                                </span>
                                            ) : null}
                                        </span>
                                    ) : (
                                        <span className="text-quaternary">{p.hasBaseline ? "Not tracked yet" : "No baseline"}</span>
                                    )}
                                </td>
                                <td className="px-4 py-3.5">
                                    {p.nextMilestone ? (
                                        <span className="flex items-center gap-1.5 text-secondary">
                                            <Diamond01 className="size-3.5 shrink-0 text-fg-quaternary" />
                                            <span className="truncate">{p.nextMilestone.title}</span>
                                            <span className="shrink-0 text-tertiary">{short(p.nextMilestone.date)}</span>
                                        </span>
                                    ) : (
                                        <span className="text-quaternary">None</span>
                                    )}
                                </td>
                                <td className="px-4 py-3.5 text-secondary">{p.archivedAt ? "Archived" : (STATUS[p.status] ?? p.status)}</td>
                                <td className="py-3.5 pr-5 pl-4 text-right text-tertiary">{ago(p.updatedAt)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                {shown.length === 0 && <p className="px-5 py-10 text-center text-sm text-tertiary">No projects match these filters.</p>}
            </div>
        </div>
    );
};

const DraftList = ({ drafts, hrefFor, preview }: { drafts: DraftRowView[]; hrefFor: (h: string) => string; preview?: boolean }) =>
    drafts.length === 0 ? (
        <div className="flex hw-rise flex-col items-center gap-3 rounded-xl border border-dashed border-secondary px-6 py-14 text-center">
            <span className="flex size-10 items-center justify-center rounded-lg bg-secondary text-fg-quaternary ring-1 ring-secondary">
                <Edit05 className="size-5" />
            </span>
            <p className="font-display text-md font-semibold text-primary">No drafts</p>
            <p className="max-w-sm text-sm text-tertiary">
                A project you start and don't finish is saved here as you type. Only you see your drafts, for 30 days.
            </p>
        </div>
    ) : (
        <div className="flex flex-col gap-3">
            <p className="text-sm text-tertiary">Only you see your drafts. They're kept for 30 days and don't count toward your project limit.</p>
            <ul className="flex hw-rise flex-col divide-y divide-secondary rounded-xl border border-secondary">
                {drafts.map((d) => (
                    <li key={d.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-fg-quaternary ring-1 ring-secondary">
                            <Edit05 className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-primary">{d.title ?? "Untitled project"}</p>
                            <p className="text-xs text-tertiary">
                                Saved {ago(d.updatedAt)} · Last step: {STEP_LABELS[d.step]}
                            </p>
                        </div>
                        <form action={preview ? undefined : discardDraftAction.bind(null, d.id)}>
                            <Button type="submit" size="sm" color="tertiary" iconLeading={Trash01} aria-label={`Discard ${d.title ?? "draft"}`}>
                                Discard
                            </Button>
                        </form>
                        <Button size="sm" color="secondary" href={hrefFor(`/projects/new/${d.id}?step=${d.step}`)}>
                            Continue
                        </Button>
                    </li>
                ))}
            </ul>
        </div>
    );
