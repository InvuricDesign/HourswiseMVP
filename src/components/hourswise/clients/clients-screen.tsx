"use client";

import { cx } from "@/utils/cx";
import { useState } from "react";
import { Building07, Plus, SearchLg } from "@untitledui/icons";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { PageFrame } from "@/components/hourswise/app-shell";
import { ClientForm } from "@/components/hourswise/clients/client-form";
import { Pill } from "@/components/hourswise/people/people-kit";
import { PreviewEmptyState } from "@/components/hourswise/previews";
import { GhostTable } from "@/components/hourswise/previews";

export type ClientRow = {
    id: string;
    name: string;
    logoUrl: string | null;
    website: string | null;
    archived: boolean;
    activeProjects: number;
    projects: number;
    people: number;
    /** Open client actions across its projects (Spec D M14.03). */
    pending?: number;
};

export const ClientLogo = ({ name, logoUrl, size = "md" }: { name: string; logoUrl: string | null; size?: "md" | "lg" }) =>
    logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={logoUrl}
            alt=""
            className={
                size === "lg"
                    ? "size-14 rounded-xl bg-primary object-contain ring-1 ring-secondary"
                    : "size-9 rounded-lg bg-primary object-contain ring-1 ring-secondary"
            }
        />
    ) : (
        <span
            className={`flex shrink-0 items-center justify-center rounded-lg bg-secondary font-display font-semibold text-secondary ring-1 ring-secondary ${size === "lg" ? "size-14 rounded-xl text-lg" : "size-9 text-sm"}`}
        >
            {name.slice(0, 1).toUpperCase()}
        </span>
    );

/** Clients (Spec A, M03.03): every client organisation with its projects, people and pending client actions (Spec D). */
export const ClientsScreen = ({ clients, canAdd }: { clients: ClientRow[]; canAdd: boolean }) => {
    const [adding, setAdding] = useState(false);
    const [q, setQ] = useState("");
    const [showArchived, setShowArchived] = useState(false);
    const term = q.trim().toLowerCase();
    const live = clients.filter((c) => !c.archived);
    const shown = clients.filter((c) => (showArchived || !c.archived) && (!term || c.name.toLowerCase().includes(term)));
    const archivedCount = clients.length - live.length;

    const add = canAdd ? (
        <Button size="sm" iconLeading={Plus} onClick={() => setAdding(true)}>
            Add client
        </Button>
    ) : undefined;

    return (
        <PageFrame title="Clients" description="The organisations you deliver for, their people and their projects." actions={add}>
            {clients.length === 0 ? (
                <PreviewEmptyState
                    icon={Building07}
                    title="No clients yet"
                    description="Add a client once and keep its people, holidays and projects together. Clients are also added when you create a client project."
                    actions={
                        canAdd ? (
                            <Button size="md" iconLeading={Plus} onClick={() => setAdding(true)}>
                                Add client
                            </Button>
                        ) : undefined
                    }
                    preview={<GhostTable rows={5} avatar />}
                />
            ) : (
                <>
                    <div className="flex hw-rise flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="sm:w-80">
                            <Input icon={SearchLg} placeholder="Search clients" aria-label="Search clients" value={q} onChange={setQ} />
                        </div>
                        {archivedCount > 0 && (
                            <label className="flex cursor-pointer items-center gap-2 text-sm text-tertiary">
                                <input
                                    type="checkbox"
                                    checked={showArchived}
                                    onChange={(e) => setShowArchived(e.target.checked)}
                                    className="size-4 accent-[var(--color-brand-600)]"
                                />
                                Show {archivedCount} archived
                            </label>
                        )}
                    </div>
                    <div className="hw-rise overflow-x-auto rounded-xl border border-secondary">
                        <table className="w-full min-w-[560px] text-left text-sm">
                            <thead className="border-b border-secondary bg-secondary text-xs font-medium text-tertiary">
                                <tr>
                                    <th className="px-5 py-3 font-medium">Client</th>
                                    <th className="px-5 py-3 font-medium">Projects</th>
                                    <th className="px-5 py-3 font-medium">People</th>
                                    <th className="px-5 py-3 font-medium">Pending client actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-secondary">
                                {shown.map((c) => (
                                    <tr key={c.id} className="relative transition hover:bg-primary_hover">
                                        <td className="px-5 py-3">
                                            <a href={`/clients/${c.id}`} className="flex items-center gap-3 after:absolute after:inset-0">
                                                <ClientLogo name={c.name} logoUrl={c.logoUrl} />
                                                <span className="min-w-0">
                                                    <span className="block truncate font-semibold text-primary">{c.name}</span>
                                                    <span className="block truncate text-xs text-tertiary">
                                                        {c.website?.replace(/^https?:\/\//, "") ?? "No website"}
                                                    </span>
                                                </span>
                                                {c.archived && <Pill tone="muted">Archived</Pill>}
                                            </a>
                                        </td>
                                        <td className="px-5 py-3 text-secondary">
                                            {c.projects === 0 ? (
                                                <span className="text-tertiary">None</span>
                                            ) : (
                                                `${c.activeProjects} active${c.projects > c.activeProjects ? `, ${c.projects - c.activeProjects} closed` : ""}`
                                            )}
                                        </td>
                                        <td className="px-5 py-3 text-secondary">{c.people || <span className="text-tertiary">None yet</span>}</td>
                                        <td className={cx("px-5 py-3", c.pending ? "font-medium text-secondary" : "text-tertiary")}>{c.pending || "None"}</td>
                                    </tr>
                                ))}
                                {shown.length === 0 && (
                                    <tr>
                                        <td colSpan={4} className="px-5 py-10 text-center text-tertiary">
                                            No client matches. Try another name.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </>
            )}
            {canAdd && <ClientForm open={adding} onClose={() => setAdding(false)} />}
        </PageFrame>
    );
};
