"use client";

import { AlertTriangle } from "@untitledui/icons";
import { RequestUpgrade } from "@/components/hourswise/plan/request-upgrade";
import { Section } from "@/components/hourswise/settings/settings-kit";
import type { PlanUsageView } from "@/server/services/billing-service";
import { cx } from "@/utils/cx";

const NAMES: Record<string, string> = {
    active_projects: "Active projects",
    ai_credits_per_month: "AI credits this period",
    internal_members: "Team members",
    client_users: "Client users",
    storage_gb: "Storage (GB)",
    file_size_mb: "Largest file (MB)",
};
const HINTS: Record<string, string> = {
    active_projects: "Active, on hold and archived projects. Drafts, closed and deleted projects don't count.",
    ai_credits_per_month: "Small AI steps use 1 credit, medium 2, large 5. A failed step uses none.",
    file_size_mb: "The largest single file you can upload.",
};
const FEATURES: Record<string, string> = {
    home_start_box: "Home start box",
    project_summary: "Project summary",
    project_next_steps: "Next steps",
    project_assistant: "Project assistant",
    message_draft: "Message drafts",
    change_broadcast: "Change announcements",
    change_client_summary: "Change summaries for clients",
    insight_wording: "Insights",
    end_of_day_summary: "End of day summaries",
    client_questions: "Client questions",
    document_compare: "Document comparison",
    change_impact: "Change impact",
    risk_scan: "Risk scan",
    report_narrative: "Report narrative",
    test_cases: "Test cases",
    meeting_actions: "Meeting notes",
    resource_recommendations: "Workload suggestions",
    closure_summary: "Closing summary",
    handover_notes: "Handover notes",
    closure_requirements: "Requirement checks",
    document_reading: "Reading documents",
    plan_draft: "Plan drafts",
};
const fmt = (n: number) => String(Math.round(n * 1000) / 1000);
const day = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/** Plan and usage (Spec D M19.02): the plan, each limit with used and remaining, the next reset, AI credits and plan history. */
export const PlanUsage = ({ view, canRequest = true, preview = false }: { view: PlanUsageView | null; canRequest?: boolean; preview?: boolean }) => {
    if (!view)
        return (
            <Section title="Plan">
                <p className="text-sm text-tertiary">We couldn&apos;t load your plan. Refresh to try again.</p>
            </Section>
        );
    const warn = view.limits.filter((l) => l.level !== "ok");
    const ai = view.ai;
    return (
        <div className="flex flex-col gap-6">
            <Section
                title={`${view.planName} plan`}
                description="Payments arrive later. To get more now, request an upgrade and the Hourswise team will be in touch."
            >
                {warn.length > 0 && (
                    <div className="flex items-start gap-2 rounded-lg bg-warning-primary p-3 text-sm text-warning-primary" role="status">
                        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                        <span>
                            {warn.map((l) => `${NAMES[l.key]}: ${l.level === "reached" ? "limit reached" : "over 80% used"}`).join(". ")}. Nothing you already
                            have is locked; only new {warn.length === 1 ? "use of that limit is" : "use of those limits is"} blocked at 100%.
                        </span>
                    </div>
                )}
                <ul className="divide-y divide-secondary rounded-xl border border-secondary" aria-label="Limits">
                    {view.limits.map((l) => {
                        const share = l.limit ? Math.min(1, l.used / l.limit) : 0;
                        const ceiling = l.key === "file_size_mb";
                        return (
                            <li key={l.key} className="flex flex-col gap-2 px-4 py-3">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                                    <span className="font-medium text-primary">{NAMES[l.key]}</span>
                                    <span className="text-tertiary">
                                        {ceiling
                                            ? (l.limit ?? "No limit")
                                            : l.limit === null
                                              ? `${fmt(l.used)} used, no limit`
                                              : `${fmt(l.used)} of ${l.limit} used, ${fmt(l.remaining ?? 0)} left`}
                                    </span>
                                </div>
                                {l.limit !== null && !ceiling && (
                                    <div className="h-1.5 overflow-hidden rounded-full bg-tertiary">
                                        <div
                                            className={cx(
                                                "h-full rounded-full",
                                                l.level === "reached" ? "bg-error-solid" : l.level === "near" ? "bg-warning-solid" : "bg-brand-solid",
                                            )}
                                            style={{ width: `${share * 100}%` }}
                                        />
                                    </div>
                                )}
                                {HINTS[l.key] && <span className="text-xs text-quaternary">{HINTS[l.key]}</span>}
                            </li>
                        );
                    })}
                </ul>
                {ai && (
                    <p className="text-sm text-tertiary">
                        AI credits reset on {day(ai.nextReset)}. This period started on {day(ai.periodStart)}.
                    </p>
                )}
                {canRequest && (
                    <div className="flex flex-wrap items-center gap-3">
                        <RequestUpgrade preview={preview} />
                        {view.lastRequest && <span className="text-xs text-quaternary">Last request sent {day(view.lastRequest.at)}.</span>}
                    </div>
                )}
            </Section>

            {ai && (
                <Section title="AI credits" description="Where this period's credits went, and the last three periods for comparison.">
                    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                        <div className="flex flex-col gap-2">
                            <h3 className="text-sm font-semibold text-secondary">By feature</h3>
                            {ai.byFeature.length === 0 ? (
                                <p className="text-sm text-tertiary">No AI used this period yet.</p>
                            ) : (
                                <ul className="flex flex-col gap-1.5" aria-label="Credits by feature">
                                    {ai.byFeature.map((f) => (
                                        <li key={f.feature} className="flex justify-between text-sm">
                                            <span className="text-secondary">{FEATURES[f.feature] ?? f.feature.replace(/_/g, " ")}</span>
                                            <span className="text-tertiary">
                                                {fmt(f.credits)} credits, {f.runs} {f.runs === 1 ? "run" : "runs"}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                        <div className="flex flex-col gap-2">
                            <h3 className="text-sm font-semibold text-secondary">By project</h3>
                            {ai.byProject.length === 0 ? (
                                <p className="text-sm text-tertiary">No AI used this period yet.</p>
                            ) : (
                                <ul className="flex flex-col gap-1.5" aria-label="Credits by project">
                                    {ai.byProject.map((p) => (
                                        <li key={p.projectId ?? "none"} className="flex justify-between text-sm">
                                            <span className="text-secondary">{p.name ?? "Not tied to a project"}</span>
                                            <span className="text-tertiary">{fmt(p.credits)} credits</span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    </div>
                    <div className="flex flex-col gap-2">
                        <h3 className="text-sm font-semibold text-secondary">Earlier periods</h3>
                        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-3" aria-label="Earlier periods">
                            {ai.periods.map((p) => (
                                <li key={p.start} className="flex flex-col rounded-lg border border-secondary px-3 py-2">
                                    <span className="text-xs text-tertiary">
                                        {day(p.start)} to {day(p.end)}
                                    </span>
                                    <span className="text-sm font-semibold text-primary">{fmt(p.credits)} credits</span>
                                </li>
                            ))}
                        </ul>
                    </div>
                </Section>
            )}

            <Section title="Plan history" description="Changes the Hourswise team made to your plan or limits, with the reason.">
                {view.changes.length === 0 ? (
                    <p className="text-sm text-tertiary">No changes yet. Your workspace has been on the {view.planName} plan since it was created.</p>
                ) : (
                    <ul className="flex flex-col gap-2" aria-label="Plan history">
                        {view.changes.map((c) => (
                            <li key={c.id} className="text-sm">
                                <span className="text-primary">
                                    {c.oldPlan && c.oldPlan !== c.newPlan ? `Plan changed from ${c.oldPlan} to ${c.newPlan}` : "Limits changed"}
                                    {Object.keys(c.newOverrides).length > 0 &&
                                        `: ${Object.entries(c.newOverrides)
                                            .map(([k, v]) => `${NAMES[k] ?? k} ${v ?? "no limit"}`)
                                            .join(", ")}`}
                                </span>
                                <span className="block text-xs text-tertiary">
                                    {day(c.at)} by {c.by ?? "the Hourswise team"}. {c.reason}
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
            </Section>
        </div>
    );
};
