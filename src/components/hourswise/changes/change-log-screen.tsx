"use client";

import { Download01, FileCheck02, Plus, Printer } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { Button } from "@/components/base/buttons/button";
import { Pill } from "@/components/hourswise/people/people-kit";
import { GhostTable, PreviewEmptyState } from "@/components/hourswise/previews";
import { CHANGE_STATUS_LABELS, CHANGE_TYPE_LABELS, type ChangeStatus, effectText } from "@/server/domain/change";
import type { ChangeLogView } from "@/server/services/change-service";
import { cx } from "@/utils/cx";

export const STATUS_TONE: Record<ChangeStatus, "neutral" | "brand" | "success" | "warning" | "muted"> = {
    captured: "neutral",
    assessed: "neutral",
    proceeding: "brand",
    deferred: "muted",
    sent: "warning",
    approved: "success",
    acknowledged: "success",
    rejected: "muted",
    client_rejected: "warning",
    applied: "success",
};

const TABS = [
    { id: "", label: "All" },
    { id: "open", label: "Open" },
    { id: "waiting", label: "Waiting on client" },
    { id: "applied", label: "Applied" },
    { id: "rejected", label: "Rejected" },
];

const fmt = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/** Changes section, Change Log (M11.07): every request with its status, how it was agreed and what it did to the end date. */
export const ChangeLogScreen = ({
    projectId,
    view,
    filter,
    preview = false,
}: {
    projectId: string;
    view: ChangeLogView;
    filter: { status: string; type: string };
    preview?: boolean;
}) => {
    const router = useRouter();
    const go = (next: { status: string; type: string }) => {
        if (preview) return;
        const q = new URLSearchParams(Object.entries(next).filter(([, v]) => v) as [string, string][]);
        router.push(`/projects/${projectId}/changes${q.size ? `?${q}` : ""}`);
    };
    const href = (path: string) => (preview ? "#" : path);
    const newButton = view.canWork && (
        <Button size="sm" iconLeading={Plus} href={href(`/projects/${projectId}/changes/new`)}>
            New change request
        </Button>
    );

    if (view.total === 0)
        return (
            <PreviewEmptyState
                icon={FileCheck02}
                title="No change requests yet"
                description="Every change to the agreed scope or plan lives here, with its impact, who agreed and the baseline it made."
                actions={
                    view.canWork ? (
                        <Button iconLeading={Plus} href={href(`/projects/${projectId}/changes/new`)}>
                            New change request
                        </Button>
                    ) : undefined
                }
                preview={<GhostTable rows={5} />}
            />
        );

    return (
        <div className="flex flex-col gap-4">
            <div className="flex hw-rise flex-wrap items-center gap-3">
                <nav className="flex flex-wrap gap-1 rounded-lg bg-secondary p-1" aria-label="Filter by status">
                    {TABS.map((t) => (
                        <button
                            key={t.id}
                            type="button"
                            aria-pressed={filter.status === t.id}
                            onClick={() => go({ ...filter, status: t.id })}
                            className={cx(
                                "rounded-md px-3 py-1.5 text-sm font-semibold transition",
                                filter.status === t.id ? "bg-primary text-primary shadow-xs ring-1 ring-secondary" : "text-tertiary hover:text-secondary",
                            )}
                        >
                            {t.label}
                        </button>
                    ))}
                </nav>
                <select
                    aria-label="Filter by type"
                    value={filter.type}
                    onChange={(e) => go({ ...filter, type: e.target.value })}
                    className="h-9 rounded-lg bg-primary px-3 text-sm text-secondary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand"
                >
                    <option value="">All types</option>
                    {Object.entries(CHANGE_TYPE_LABELS).map(([v, l]) => (
                        <option key={v} value={v}>
                            {l}
                        </option>
                    ))}
                </select>
                <span className="ml-auto flex flex-wrap gap-2">
                    <Button size="sm" color="secondary" iconLeading={Download01} href={href(`/projects/${projectId}/changes/export`)}>
                        Export CSV
                    </Button>
                    <Button size="sm" color="secondary" iconLeading={Printer} href={href(`/print/changes/${projectId}`)}>
                        PDF
                    </Button>
                    {newButton}
                </span>
            </div>

            {view.rows.length === 0 ? (
                <p className="rounded-xl border border-secondary bg-primary p-5 text-sm text-tertiary">
                    No change requests match. Choose All to see every request.
                </p>
            ) : (
                <div className="hw-rise overflow-x-auto rounded-xl border border-secondary bg-primary" style={{ animationDelay: "60ms" }}>
                    <table className="w-full min-w-[880px] text-left text-sm">
                        <thead className="border-b border-secondary bg-secondary text-xs font-medium text-tertiary">
                            <tr>
                                <th className="px-4 py-3">ID</th>
                                <th className="px-4 py-3">Request</th>
                                <th className="px-4 py-3">Status</th>
                                <th className="px-4 py-3">How agreed</th>
                                <th className="px-4 py-3">End date</th>
                                {view.canSeeBudget && <th className="px-4 py-3">Cost change</th>}
                                <th className="px-4 py-3">Baseline</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-secondary">
                            {view.rows.map((r) => (
                                <tr key={r.id} data-change-row={r.code} className="transition hover:bg-primary_hover">
                                    <td className="px-4 py-3 font-medium whitespace-nowrap text-tertiary">{r.code}</td>
                                    <td className="px-4 py-3">
                                        <a href={href(`/projects/${projectId}/changes/${r.id}`)} className="font-semibold text-primary hover:underline">
                                            {r.title}
                                        </a>
                                        <p className="text-xs text-tertiary">
                                            {r.requestedBy}, {fmt(r.requestedOn)}
                                            {r.types.length ? ` · ${r.types.map((t) => CHANGE_TYPE_LABELS[t]).join(", ")}` : ""}
                                        </p>
                                    </td>
                                    <td className="px-4 py-3">
                                        <Pill tone={STATUS_TONE[r.status]}>{CHANGE_STATUS_LABELS[r.status]}</Pill>
                                        {r.progress && (
                                            <p className="mt-1 text-xs text-tertiary">
                                                {r.progress.done} of {r.progress.total} done
                                            </p>
                                        )}
                                    </td>
                                    <td className="px-4 py-3 text-secondary">{r.agreed ?? <span className="text-quaternary">Not yet</span>}</td>
                                    <td
                                        className={cx(
                                            "px-4 py-3 whitespace-nowrap",
                                            r.endEffect && r.endEffect > 0 ? "text-warning-primary" : "text-secondary",
                                        )}
                                    >
                                        {r.endEffect === null ? <span className="text-quaternary">Not worked out</span> : effectText(r.endEffect)}
                                    </td>
                                    {view.canSeeBudget && (
                                        <td className="px-4 py-3 whitespace-nowrap text-secondary">
                                            {r.cost ?? <span className="text-quaternary">None</span>}
                                        </td>
                                    )}
                                    <td className="px-4 py-3 text-secondary">
                                        {r.baselineVersion ? `v${r.baselineVersion}` : <span className="text-quaternary">None</span>}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
};
