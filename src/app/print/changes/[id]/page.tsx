import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/hourswise/changes/print-button";
import { todayIn } from "@/lib/time-zones";
import { CHANGE_STATUS_LABELS, CHANGE_TYPE_LABELS, effectText } from "@/server/domain/change";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Change Log" };

/** The Change Log laid out for paper and PDF (M11.07): each change with how it was agreed and its effect on the end date. */
export default async function PrintChangesPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
    const { company, services } = await requireWorkspace();
    const [overview, view] = await Promise.all([services.projects.overview(id), services.changes.log(company, id)]);
    if (!overview || !view) notFound();
    return (
        <main className="mx-auto max-w-5xl bg-primary p-8 text-primary print:p-0">
            <div className="mb-6 flex items-start justify-between gap-4">
                <div>
                    <p className="text-sm text-tertiary">{overview.project.name}</p>
                    <h1 className="font-display text-2xl font-semibold">Change Log</h1>
                    <p className="text-sm text-tertiary">
                        As of {todayIn(company.timezone ?? null)}. {view.rows.length} change requests.
                    </p>
                </div>
                <div className="flex gap-2 print:hidden">
                    <a
                        href={`/projects/${id}/changes`}
                        className="rounded-lg px-3 py-2 text-sm font-semibold text-tertiary ring-1 ring-secondary hover:text-secondary"
                    >
                        Back
                    </a>
                    <PrintButton />
                </div>
            </div>
            {view.rows.length === 0 ? (
                <p className="text-sm text-tertiary">No change requests yet.</p>
            ) : (
                <table className="w-full border-collapse text-left text-sm">
                    <thead>
                        <tr className="border-b border-primary text-xs text-tertiary">
                            <th className="py-2 pr-3">ID</th>
                            <th className="py-2 pr-3">Request</th>
                            <th className="py-2 pr-3">Status</th>
                            <th className="py-2 pr-3">How agreed</th>
                            <th className="py-2 pr-3">End date</th>
                            {view.canSeeBudget && <th className="py-2 pr-3">Cost change</th>}
                            <th className="py-2">Baseline</th>
                        </tr>
                    </thead>
                    <tbody>
                        {view.rows.map((r) => (
                            <tr key={r.id} className="break-inside-avoid border-b border-secondary align-top" data-change-row={r.code}>
                                <td className="py-2 pr-3 whitespace-nowrap">{r.code}</td>
                                <td className="py-2 pr-3">
                                    <span className="font-semibold">{r.title}</span>
                                    <span className="block text-xs text-tertiary">
                                        {r.requestedBy}, {r.requestedOn}
                                        {r.types.length ? `, ${r.types.map((t) => CHANGE_TYPE_LABELS[t]).join(", ")}` : ""}
                                    </span>
                                </td>
                                <td className="py-2 pr-3">{CHANGE_STATUS_LABELS[r.status]}</td>
                                <td className="py-2 pr-3">{r.agreed ?? "Not yet"}</td>
                                <td className="py-2 pr-3 whitespace-nowrap">{effectText(r.endEffect)}</td>
                                {view.canSeeBudget && <td className="py-2 pr-3 whitespace-nowrap">{r.cost ?? "None"}</td>}
                                <td className="py-2">{r.baselineVersion ? `v${r.baselineVersion}` : "None"}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
        </main>
    );
}
