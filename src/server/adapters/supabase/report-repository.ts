import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import { type ReportSection, type ReportTemplate, normaliseSections } from "@/server/domain/reports";
import { ratingOf } from "@/server/domain/risk";
import type { PortalReport, ReportPatch, ReportRawFacts, ReportRecipient, ReportRecord, ReportRepository } from "@/server/ports";
import { GENERIC_ERROR, type Result, fail, ok } from "@/server/result";

type Row = Record<string, unknown>;
const s = (v: unknown) => (v as string | null) ?? null;

const REASONS: Record<string, string> = {
    report_frozen: "This report was shared, so it can't change. Make a new version to edit it.",
    audience_locked: "Reports exist from this template, so its audience can't change. Copy it instead.",
};
const failed = (error: { message?: string } | null): Result<never> => {
    const key = Object.keys(REASONS).find((k) => error?.message?.includes(k));
    return fail(key ?? "failed", key ? REASONS[key] : GENERIC_ERROR);
};

const toTemplate = (r: Row): ReportTemplate => ({
    id: r.id as string,
    projectId: s(r.project_id),
    key: r.key as ReportTemplate["key"],
    name: r.name as string,
    audience: r.audience as ReportTemplate["audience"],
    sections: normaliseSections(r.sections),
    intro: s(r.intro),
    showLogo: r.show_logo !== false,
    sourceId: s(r.source_id),
});

const toReport = (r: Row): ReportRecord => ({
    id: r.id as string,
    projectId: r.project_id as string,
    templateId: s(r.template_id),
    templateKey: r.template_key as ReportRecord["templateKey"],
    title: r.title as string,
    audience: r.audience as ReportRecord["audience"],
    periodStart: r.period_start as string,
    periodEnd: r.period_end as string,
    status: r.status as ReportRecord["status"],
    version: r.version as number,
    parentId: s(r.parent_id),
    intro: s(r.intro),
    showLogo: r.show_logo !== false,
    summary: s(r.summary),
    summaryAi: !!r.summary_ai,
    sections: Array.isArray(r.sections) ? (r.sections as ReportSection[]) : [],
    accepted: (r.accepted as string[]) ?? [],
    generatedAt: r.generated_at as string,
    verifiedAt: s(r.verified_at),
    verifiedBy: s(r.verified_by),
    sharedAt: s(r.shared_at),
    sharedBy: s(r.shared_by),
    recipients: Array.isArray(r.recipients) ? (r.recipients as ReportRecipient[]) : [],
    createdBy: s(r.created_by),
    createdAt: r.created_at as string,
});

/** Reports and templates (Spec D M15). Row level security and the guards decide who may change what. */
export class SupabaseReportRepository implements ReportRepository {
    constructor(private readonly db: SupabaseClient) {}

    async seedTemplates(companyId: string) {
        await this.db.rpc("seed_report_templates", { p_company: companyId });
    }

    async templates(companyId: string, projectId: string | null) {
        let q = this.db.from("report_templates").select("*").eq("company_id", companyId).order("created_at");
        q = projectId ? q.or(`project_id.is.null,project_id.eq.${projectId}`) : q.is("project_id", null);
        const { data } = await q;
        return ((data as Row[] | null) ?? []).map(toTemplate);
    }

    async saveTemplate(companyId: string, userId: string, t: Omit<ReportTemplate, "id"> & { id?: string }) {
        const row = {
            name: t.name.trim(),
            audience: t.audience,
            sections: t.sections,
            intro: t.intro?.trim() || null,
            show_logo: t.showLogo,
        };
        if (t.id) {
            const { error } = await this.db.from("report_templates").update(row).eq("id", t.id);
            return error ? failed(error) : ok({ id: t.id });
        }
        const { data, error } = await this.db
            .from("report_templates")
            .insert({ ...row, company_id: companyId, project_id: t.projectId, key: t.key, source_id: t.sourceId, created_by: userId })
            .select("id")
            .single();
        return error || !data ? failed(error) : ok({ id: data.id as string });
    }

    async removeTemplate(id: string) {
        const { error } = await this.db.from("report_templates").delete().eq("id", id);
        return error ? failed(error) : ok(null);
    }

    async list(projectId: string) {
        const { data } = await this.db.from("reports").select("*").eq("project_id", projectId).order("created_at", { ascending: false });
        return ((data as Row[] | null) ?? []).map(toReport);
    }

    async listForCompany(companyId: string) {
        const { data } = await this.db
            .from("reports")
            .select("*, projects(name)")
            .eq("company_id", companyId)
            .order("created_at", { ascending: false })
            .limit(200);
        return ((data as Row[] | null) ?? []).map((r) => ({
            ...toReport(r),
            projectName: ((r.projects as { name?: string } | null)?.name ?? "Project") as string,
        }));
    }

    async get(id: string) {
        const { data } = await this.db.from("reports").select("*").eq("id", id).maybeSingle();
        return data ? toReport(data as Row) : null;
    }

    async create(companyId: string, userId: string, r: Parameters<ReportRepository["create"]>[2]) {
        const { data, error } = await this.db
            .from("reports")
            .insert({
                project_id: r.projectId,
                company_id: companyId,
                template_id: r.templateId,
                template_key: r.templateKey,
                title: r.title,
                audience: r.audience,
                period_start: r.periodStart,
                period_end: r.periodEnd,
                version: r.version,
                parent_id: r.parentId,
                intro: r.intro,
                show_logo: r.showLogo,
                summary: r.summary,
                summary_ai: r.summaryAi,
                sections: r.sections,
                created_by: userId,
            })
            .select("id")
            .single();
        return error || !data ? failed(error) : ok({ id: data.id as string });
    }

    async update(id: string, patch: ReportPatch) {
        const map: Record<keyof ReportPatch, string> = {
            title: "title",
            intro: "intro",
            summary: "summary",
            summaryAi: "summary_ai",
            sections: "sections",
            accepted: "accepted",
            generatedAt: "generated_at",
            verifiedAt: "verified_at",
            verifiedBy: "verified_by",
        };
        const row: Row = {};
        for (const [k, v] of Object.entries(patch)) if (v !== undefined) row[map[k as keyof ReportPatch]] = v;
        const { error } = await this.db.from("reports").update(row).eq("id", id);
        return error ? failed(error) : ok(null);
    }

    async remove(id: string) {
        const { error } = await this.db.from("reports").delete().eq("id", id);
        return error ? failed(error) : ok(null);
    }

    async share(id: string, projectId: string, companyId: string, userId: string, recipients: ReportRecipient[]) {
        const users = [...new Set(recipients.map((r) => r.userId).filter((u): u is string => !!u))];
        if (users.length) {
            const { error } = await this.db
                .from("report_shares")
                .insert(users.map((u) => ({ report_id: id, user_id: u, project_id: projectId, company_id: companyId })));
            if (error) return failed(error);
        }
        const { error } = await this.db
            .from("reports")
            .update({ status: "shared", shared_at: new Date().toISOString(), shared_by: userId, recipients })
            .eq("id", id)
            .eq("status", "draft");
        return error ? failed(error) : ok(null);
    }

    async lastEnd(projectId: string, templateKey: string) {
        const { data } = await this.db
            .from("reports")
            .select("period_end")
            .eq("project_id", projectId)
            .eq("template_key", templateKey)
            .eq("status", "shared")
            .order("period_end", { ascending: false })
            .limit(1)
            .maybeSingle();
        return (data?.period_end as string | undefined) ?? null;
    }

    async facts(projectId: string, period: { start: string; end: string }): Promise<ReportRawFacts> {
        const from = `${period.start}T00:00:00Z`;
        const to = `${period.end}T23:59:59Z`;
        const [items, done, risks, changes, actions, decisions, missed] = await Promise.all([
            this.db
                .from("plan_items")
                .select("id, type, title, start_date, end_date, status, client_visible")
                .eq("project_id", projectId)
                .is("review", null)
                .order("sort_order"),
            this.db.from("task_updates").select("plan_item_id").eq("project_id", projectId).eq("status", "done").gte("created_at", from).lte("created_at", to),
            this.db
                .from("project_risks")
                .select("id, type, title, likelihood, impact, severity, client_visible, waiting_on, opened_at")
                .eq("project_id", projectId)
                .in("status", ["open", "mitigating"]),
            this.db
                .from("change_requests")
                .select("number, title, client_summary, status, source, sent_at, applied_at, created_at")
                .eq("project_id", projectId)
                .order("number"),
            this.db
                .from("action_items")
                .select("title, owner_id, owner_name, due_date, status")
                .eq("project_id", projectId)
                .eq("for_client", true)
                .in("status", ["open", "waiting"]),
            this.db
                .from("project_log_entries")
                .select("title, occurred_on, client_visible")
                .eq("project_id", projectId)
                .eq("kind", "decision")
                .gte("occurred_on", period.start)
                .lte("occurred_on", period.end),
            this.db.rpc("report_missed_check_ins", { p_project: projectId, p_from: period.start, p_to: period.end }),
        ]);
        const owners = [...new Set(((actions.data as Row[] | null) ?? []).map((a) => a.owner_id as string).filter(Boolean))];
        const { data: people } = owners.length ? await this.db.from("profiles").select("id, full_name, email").in("id", owners) : { data: [] };
        const names = new Map(
            ((people as Row[] | null) ?? []).map((p) => [p.id as string, ((p.full_name as string | null) || (p.email as string)) ?? "Client"]),
        );
        const latest = (c: Row) => [c.applied_at, c.sent_at, c.created_at].filter(Boolean).sort().at(-1) as string;
        return {
            items: ((items.data as Row[] | null) ?? []).map((i) => ({
                id: i.id as string,
                type: i.type as ReportRawFacts["items"][number]["type"],
                title: i.title as string,
                startDate: s(i.start_date),
                endDate: s(i.end_date),
                status: i.status as string,
                clientVisible: !!i.client_visible,
            })),
            doneInPeriod: [...new Set(((done.data as Row[] | null) ?? []).map((d) => d.plan_item_id as string))],
            risks: ((risks.data as Row[] | null) ?? []).map((r) => ({
                id: r.id as string,
                type: r.type as "risk" | "issue" | "blocker",
                title: r.title as string,
                rating:
                    r.type === "risk" && (!r.likelihood || !r.impact)
                        ? null
                        : ratingOf({ type: r.type as "risk", likelihood: r.likelihood as never, impact: r.impact as never, severity: r.severity as never }),
                clientVisible: !!r.client_visible,
                waitingOnClient: r.waiting_on === "client",
                openedAt: r.opened_at as string,
            })),
            changes: ((changes.data as Row[] | null) ?? []).map((c) => ({
                number: c.number as number,
                title: c.title as string,
                clientSummary: s(c.client_summary),
                status: c.status as string,
                sharedWithClient: !!c.sent_at || c.source === "portal",
                at: latest(c),
            })),
            clientActions: ((actions.data as Row[] | null) ?? []).map((a) => ({
                title: a.title as string,
                owner: names.get(a.owner_id as string) ?? (s(a.owner_name) || "Client"),
                dueDate: s(a.due_date),
                status: a.status as "open" | "waiting",
            })),
            decisions: ((decisions.data as Row[] | null) ?? []).map((d) => ({
                title: d.title as string,
                occurredOn: d.occurred_on as string,
                clientVisible: !!d.client_visible,
            })),
            missedCheckIns: (missed.data as number | null) ?? 0,
        };
    }

    /** Shared client reports for the portal viewer (or a PM previewing as one). */
    async portalReports(projectId: string, as: string | null): Promise<PortalReport[]> {
        const { data } = await this.db.rpc("portal_reports", { p_project: projectId, p_as: as });
        return (data as PortalReport[] | null) ?? [];
    }

    async patternFacts(projectId: string, today: string) {
        const since = new Date(Date.parse(`${today}T00:00:00Z`) - 28 * 86400000).toISOString().slice(0, 10);
        const [items, first, updates, changes, actions, counts] = await Promise.all([
            this.db.from("plan_items").select("id, parent_id, type, title, status").eq("project_id", projectId).is("review", null),
            this.db.from("plan_baselines").select("approved_at, snapshot").eq("project_id", projectId).order("version").limit(1).maybeSingle(),
            this.db
                .from("task_updates")
                .select("plan_item_id, status, created_at")
                .eq("project_id", projectId)
                .in("status", ["in_progress", "done"])
                .order("created_at")
                .limit(5000),
            this.db
                .from("change_requests")
                .select("id, number, title, applied_at, end_effect_days, created_item_ids")
                .eq("project_id", projectId)
                .eq("status", "applied"),
            this.db
                .from("action_items")
                .select("title, created_at, completed_at, responded_at, status")
                .eq("project_id", projectId)
                .eq("for_client", true)
                .eq("status", "done"),
            this.db.rpc("project_check_in_counts", { p_project: projectId, p_from: since }),
        ]);
        const startedOn: Record<string, string> = {};
        const doneOn: Record<string, string> = {};
        for (const u of (updates.data as Row[] | null) ?? []) {
            const id = u.plan_item_id as string;
            const day = (u.created_at as string).slice(0, 10);
            if (u.status === "in_progress" && !startedOn[id]) startedOn[id] = day;
            if (u.status === "done") doneOn[id] = day;
        }
        const baseline: Record<string, { startDate: string | null; endDate: string | null }> = {};
        const snap = (first.data as Row | null)?.snapshot as { items?: { id: string; startDate?: string | null; endDate?: string | null }[] } | undefined;
        for (const i of snap?.items ?? []) baseline[i.id] = { startDate: i.startDate ?? null, endDate: i.endDate ?? null };
        const c = (counts.data as { total?: number; missed?: number } | null) ?? {};
        return {
            baselineAt: ((first.data as Row | null)?.approved_at as string | undefined) ?? null,
            baseline,
            items: ((items.data as Row[] | null) ?? []).map((i) => ({
                id: i.id as string,
                parentId: s(i.parent_id),
                type: i.type as "task",
                title: i.title as string,
                status: i.status as string,
            })),
            startedOn,
            doneOn,
            changes: ((changes.data as Row[] | null) ?? [])
                .filter((x) => x.applied_at)
                .map((x) => ({
                    id: x.id as string,
                    number: x.number as number,
                    title: x.title as string,
                    appliedAt: x.applied_at as string,
                    endDays: (x.end_effect_days as number | null) ?? null,
                    added: ((x.created_item_ids as string[] | null) ?? []).length,
                })),
            clientAnswers: ((actions.data as Row[] | null) ?? [])
                .map((a) => ({
                    title: a.title as string,
                    askedOn: (a.created_at as string).slice(0, 10),
                    doneOn: ((a.responded_at ?? a.completed_at) as string | null)?.slice(0, 10) ?? "",
                }))
                .filter((a) => a.doneOn),
            checkIns: { total: c.total ?? 0, missed: c.missed ?? 0 },
        };
    }

    async wording(projectId: string, signature: string) {
        const { data } = await this.db.from("insight_wordings").select("wording").eq("project_id", projectId).eq("signature", signature).maybeSingle();
        return (data?.wording as Record<string, string> | undefined) ?? null;
    }

    async saveWording(projectId: string, companyId: string, signature: string, wording: Record<string, string>) {
        await this.db.from("insight_wordings").insert({ project_id: projectId, company_id: companyId, signature, wording });
    }
}
