import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import { type AgreedRecord, type ChangeStatus, type ChangeType, emptyImpact, impactSchema } from "@/server/domain/change";
import type { ScanFact, ScanSuggestion } from "@/server/domain/risk-scan";
import type { ChangeAttachment, ChangeCost, ChangeRepository, ChangeRequestRecord, NewChangeRequest, RiskScanRecord, RiskScanRepository } from "@/server/ports";
import { GENERIC_ERROR, type Result, fail, ok } from "@/server/result";

type Row = Record<string, unknown>;

const COLUMNS =
    "id, project_id, company_id, number, title, description, requested_by_user, requested_by_name, requested_on, reason, types, source, source_document_id, source_log_entry_id, impact, affected_item_ids, end_effect_days, status, decided_by, decided_at, decision_reason, defer_until, version, send_kind, sent_version, sent_at, sent_by, recipients, due_on, show_cost, client_summary, response, response_by, response_version, response_at, response_reason, applied_at, applied_by, baseline_version, agreed, created_item_ids, broadcast_at, attachments, created_by, created_at";

const toRecord = (r: Row): ChangeRequestRecord => {
    const impact = impactSchema.safeParse(r.impact ?? {});
    return {
        id: r.id as string,
        projectId: r.project_id as string,
        companyId: r.company_id as string,
        number: r.number as number,
        title: r.title as string,
        description: (r.description as string | null) ?? null,
        requestedByUser: (r.requested_by_user as string | null) ?? null,
        requestedByName: (r.requested_by_name as string | null) ?? null,
        requestedOn: r.requested_on as string,
        reason: (r.reason as string | null) ?? null,
        types: (r.types as ChangeType[]) ?? [],
        source: r.source as ChangeRequestRecord["source"],
        sourceDocumentId: (r.source_document_id as string | null) ?? null,
        sourceLogEntryId: (r.source_log_entry_id as string | null) ?? null,
        impact: impact.success ? impact.data : emptyImpact(),
        affectedItemIds: (r.affected_item_ids as string[]) ?? [],
        endEffectDays: (r.end_effect_days as number | null) ?? null,
        status: r.status as ChangeStatus,
        decidedBy: (r.decided_by as string | null) ?? null,
        decidedAt: (r.decided_at as string | null) ?? null,
        decisionReason: (r.decision_reason as string | null) ?? null,
        deferUntil: (r.defer_until as string | null) ?? null,
        version: r.version as number,
        sendKind: (r.send_kind as ChangeRequestRecord["sendKind"]) ?? null,
        sentVersion: (r.sent_version as number | null) ?? null,
        sentAt: (r.sent_at as string | null) ?? null,
        sentBy: (r.sent_by as string | null) ?? null,
        recipients: (r.recipients as string[]) ?? [],
        dueOn: (r.due_on as string | null) ?? null,
        showCost: !!r.show_cost,
        clientSummary: (r.client_summary as string | null) ?? null,
        response: (r.response as ChangeRequestRecord["response"]) ?? null,
        responseBy: (r.response_by as string | null) ?? null,
        responseVersion: (r.response_version as number | null) ?? null,
        responseAt: (r.response_at as string | null) ?? null,
        responseReason: (r.response_reason as string | null) ?? null,
        appliedAt: (r.applied_at as string | null) ?? null,
        appliedBy: (r.applied_by as string | null) ?? null,
        baselineVersion: (r.baseline_version as number | null) ?? null,
        agreed: (r.agreed as AgreedRecord | null) ?? null,
        createdItemIds: (r.created_item_ids as string[]) ?? [],
        broadcastAt: (r.broadcast_at as string | null) ?? null,
        attachments: Array.isArray(r.attachments) ? (r.attachments as ChangeAttachment[]) : [],
        createdBy: (r.created_by as string | null) ?? null,
        createdAt: r.created_at as string,
    };
};

const FIELD: Record<string, string> = {
    title: "title",
    description: "description",
    requestedByUser: "requested_by_user",
    requestedByName: "requested_by_name",
    requestedOn: "requested_on",
    reason: "reason",
    types: "types",
    source: "source",
    sourceDocumentId: "source_document_id",
    sourceLogEntryId: "source_log_entry_id",
    impact: "impact",
    affectedItemIds: "affected_item_ids",
    endEffectDays: "end_effect_days",
    status: "status",
    decidedBy: "decided_by",
    decidedAt: "decided_at",
    decisionReason: "decision_reason",
    deferUntil: "defer_until",
    version: "version",
    sendKind: "send_kind",
    sentVersion: "sent_version",
    sentAt: "sent_at",
    sentBy: "sent_by",
    recipients: "recipients",
    dueOn: "due_on",
    showCost: "show_cost",
    clientSummary: "client_summary",
    appliedAt: "applied_at",
    appliedBy: "applied_by",
    baselineVersion: "baseline_version",
    agreed: "agreed",
    createdItemIds: "created_item_ids",
    broadcastAt: "broadcast_at",
    attachments: "attachments",
};

const toRow = (patch: Record<string, unknown>) =>
    Object.fromEntries(
        Object.entries(patch)
            .filter(([k, v]) => FIELD[k] && v !== undefined)
            .map(([k, v]) => [FIELD[k], v]),
    );

const reasonFor = (message: string | undefined): Result<never> => {
    if (message?.includes("pm_only")) return fail("not_pm", "Only the project's PM or an Admin can do that.");
    if (message?.includes("applied_final")) return fail("applied", "This change is already applied and can't be edited.");
    if (message?.includes("client_only")) return fail("client_only", "Only the client can answer this request.");
    return fail("save_failed", GENERIC_ERROR);
};

export class SupabaseChangeRepository implements ChangeRepository {
    constructor(private readonly db: SupabaseClient) {}

    async list(projectId: string) {
        const { data } = await this.db.from("change_requests").select(COLUMNS).eq("project_id", projectId).order("number", { ascending: false });
        return (data ?? []).map(toRecord);
    }

    async get(id: string) {
        const { data } = await this.db.from("change_requests").select(COLUMNS).eq("id", id).maybeSingle();
        return data ? toRecord(data) : null;
    }

    async create(companyId: string, userId: string, input: NewChangeRequest): Promise<Result<{ id: string; number: number }>> {
        const { data, error } = await this.db
            .from("change_requests")
            .insert({ ...toRow(input), project_id: input.projectId, company_id: companyId, created_by: userId, number: 0 })
            .select("id, number")
            .single();
        if (error || !data) return reasonFor(error?.message);
        return ok({ id: data.id as string, number: data.number as number });
    }

    async update(id: string, patch: Parameters<ChangeRepository["update"]>[1]): Promise<Result<null>> {
        const row = toRow(patch as Record<string, unknown>);
        if (!Object.keys(row).length) return ok(null);
        const { data, error } = await this.db.from("change_requests").update(row).eq("id", id).select("id");
        if (error) return reasonFor(error.message);
        return data?.length ? ok(null) : fail("not_allowed", "You can't change this request. Ask the project's PM.");
    }

    async remove(id: string): Promise<Result<null>> {
        const { data, error } = await this.db.from("change_requests").delete().eq("id", id).select("id");
        if (error) return reasonFor(error.message);
        return data?.length ? ok(null) : fail("not_allowed", "Only a request that is still Captured can be removed, by its author or the PM.");
    }

    async costs(projectId: string) {
        const { data } = await this.db.from("change_request_costs").select("change_request_id, amount, currency, note").eq("project_id", projectId);
        return new Map(
            (data ?? []).map((r) => [
                r.change_request_id as string,
                { amount: Number(r.amount), currency: (r.currency as string | null) ?? null, note: (r.note as string | null) ?? null },
            ]),
        );
    }

    async setCost(projectId: string, companyId: string, changeId: string, userId: string, cost: ChangeCost | null): Promise<Result<null>> {
        if (!cost) {
            const { error } = await this.db.from("change_request_costs").delete().eq("change_request_id", changeId);
            return error ? reasonFor(error.message) : ok(null);
        }
        const { error } = await this.db.from("change_request_costs").upsert({
            change_request_id: changeId,
            project_id: projectId,
            company_id: companyId,
            amount: cost.amount,
            currency: cost.currency,
            note: cost.note,
            updated_by: userId,
            updated_at: new Date().toISOString(),
        });
        return error ? reasonFor(error.message) : ok(null);
    }

    async deferredDue(projectIds: string[], today: string) {
        if (!projectIds.length) return [];
        const { data } = await this.db
            .from("change_requests")
            .select("id, project_id, number, title, defer_until")
            .in("project_id", projectIds)
            .eq("status", "deferred")
            .lte("defer_until", today);
        return (data ?? []).map((r) => ({
            id: r.id as string,
            projectId: r.project_id as string,
            number: r.number as number,
            title: r.title as string,
            deferUntil: r.defer_until as string,
        }));
    }
}

export class SupabaseRiskScanRepository implements RiskScanRepository {
    constructor(private readonly db: SupabaseClient) {}

    async latest(projectId: string): Promise<RiskScanRecord | null> {
        const { data } = await this.db
            .from("risk_scans")
            .select("id, facts_hash, facts, suggestions, created_at")
            .eq("project_id", projectId)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
        if (!data) return null;
        return {
            id: data.id as string,
            factsHash: data.facts_hash as string,
            facts: (data.facts as ScanFact[]) ?? [],
            suggestions: (data.suggestions as ScanSuggestion[]) ?? [],
            createdAt: data.created_at as string,
        };
    }

    async save(companyId: string, userId: string, projectId: string, scan: Omit<RiskScanRecord, "id" | "createdAt">): Promise<Result<{ id: string }>> {
        const { data, error } = await this.db
            .from("risk_scans")
            .insert({
                project_id: projectId,
                company_id: companyId,
                created_by: userId,
                facts_hash: scan.factsHash,
                facts: scan.facts,
                suggestions: scan.suggestions,
            })
            .select("id")
            .single();
        return error || !data ? fail("save_failed", GENERIC_ERROR) : ok({ id: data.id as string });
    }

    async updateSuggestions(scanId: string, suggestions: ScanSuggestion[]): Promise<Result<null>> {
        const { error } = await this.db.from("risk_scans").update({ suggestions }).eq("id", scanId);
        return error ? fail("save_failed", GENERIC_ERROR) : ok(null);
    }

    async dismissed(projectId: string) {
        const { data } = await this.db.from("risk_scan_dismissals").select("signature").eq("project_id", projectId);
        return new Set((data ?? []).map((r) => r.signature as string));
    }

    async dismiss(projectId: string, companyId: string, userId: string, d: { signature: string; title: string; reason: string | null }): Promise<Result<null>> {
        const { error } = await this.db
            .from("risk_scan_dismissals")
            .upsert(
                { project_id: projectId, company_id: companyId, dismissed_by: userId, signature: d.signature, title: d.title.slice(0, 300), reason: d.reason },
                { onConflict: "project_id,signature", ignoreDuplicates: true },
            );
        return error ? fail("save_failed", GENERIC_ERROR) : ok(null);
    }
}
