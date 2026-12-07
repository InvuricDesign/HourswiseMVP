"use client";

import { Building07, Plus, Users01 } from "@untitledui/icons";
import { Button } from "@/components/base/buttons/button";
import { PageFrame } from "@/components/hourswise/app-shell";

type Row = {
    id: string;
    name: string;
    kind: "client" | "internal";
    status: string;
    clientName: string | null;
    startDate: string | null;
    endDate: string | null;
    updatedAt: string;
};

const STATUS: Record<string, { label: string; dot: string }> = {
    setup: { label: "Setting up", dot: "bg-warning-solid" },
    planning: { label: "Planning", dot: "bg-brand-solid" },
    active: { label: "Active", dot: "bg-success-solid" },
    on_hold: { label: "On hold", dot: "bg-fg-quaternary" },
    closed: { label: "Closed", dot: "bg-fg-quaternary" },
};

const short = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : null);

export const ProjectsTable = ({ projects, canCreate = true }: { projects: Row[]; canCreate?: boolean }) => (
    <PageFrame
        title="Projects"
        description="Every project in your workspace, with its health and what needs attention."
        actions={
            canCreate ? (
                <Button size="sm" iconLeading={Plus} href="/projects/new">
                    New project
                </Button>
            ) : undefined
        }
    >
        <div className="hw-rise overflow-hidden rounded-xl border border-secondary">
            <table className="w-full text-left text-sm">
                <thead className="border-b border-secondary bg-secondary text-xs font-medium text-tertiary">
                    <tr>
                        <th className="px-5 py-3 font-medium">Project</th>
                        <th className="hidden px-5 py-3 font-medium md:table-cell">Status</th>
                        <th className="hidden px-5 py-3 font-medium md:table-cell">Dates</th>
                        <th className="px-5 py-3 text-right font-medium">Updated</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-secondary">
                    {projects.map((p) => {
                        const status = STATUS[p.status] ?? STATUS.setup;
                        const dates = p.startDate || p.endDate ? `${short(p.startDate) ?? "?"}  to  ${short(p.endDate) ?? "?"}` : "Not set";
                        return (
                            <tr key={p.id} className="group relative transition hover:bg-primary_hover">
                                <td className="px-5 py-4">
                                    <a href={`/projects/${p.id}`} className="flex items-center gap-3 after:absolute after:inset-0">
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
                                <td className="hidden px-5 py-4 md:table-cell">
                                    <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary ring-1 ring-secondary">
                                        <span className={`size-1.5 rounded-full ${status.dot}`} /> {status.label}
                                    </span>
                                </td>
                                <td className="hidden px-5 py-4 text-tertiary md:table-cell">{dates}</td>
                                <td className="px-5 py-4 text-right text-tertiary">
                                    {new Date(p.updatedAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    </PageFrame>
);
