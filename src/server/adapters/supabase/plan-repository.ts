import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import { requirementCode } from "@/server/domain/documents";
import { type Baseline, type BaselineKind, type BaselineRecord, type PlanItem, type PlanSnapshot, normaliseItem } from "@/server/domain/plan";
import { NEEDS_EVIDENCE_MESSAGE } from "@/server/domain/quality";
import type { AssignedItem, BaselineSummary, NewPlanItem, OwnerChoice, PlanDraft, PlanRepository, PlanRequirement } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";

type ItemRow = {
    id: string;
    parent_id: string | null;
    type: PlanItem["type"];
    title: string;
    description: string | null;
    owner_id: string | null;
    owner_role: string | null;
    source_requirement: string | null;
    start_date: string | null;
    end_date: string | null;
    sort_order: number;
    created_by_ai: boolean;
    status: PlanItem["status"];
    priority: PlanItem["priority"];
    effort_hours: number | string | null;
    client_visible: boolean;
    checklist: PlanItem["checklist"];
    basis: PlanItem["basis"];
    review: "pending" | null;
    assumption_refs: number[];
    percent_complete: number | null;
};

const ITEM_COLUMNS =
    "id, parent_id, type, title, description, owner_id, owner_role, source_requirement, start_date, end_date, sort_order, created_by_ai, status, priority, effort_hours, client_visible, checklist, basis, review, assumption_refs, percent_complete";

const toItem = (r: ItemRow, requirementIds: string[]): PlanItem => ({
    id: r.id,
    parentId: r.parent_id,
    type: r.type,
    title: r.title,
    description: r.description,
    ownerId: r.owner_id,
    ownerRole: r.owner_role,
    sourceRequirement: r.source_requirement,
    startDate: r.start_date,
    endDate: r.end_date,
    sortOrder: r.sort_order,
    createdByAi: r.created_by_ai,
    status: r.status,
    priority: r.priority,
    effortHours: r.effort_hours === null ? null : Number(r.effort_hours),
    percentComplete: r.percent_complete ?? null,
    clientVisible: r.client_visible,
    checklist: Array.isArray(r.checklist) ? r.checklist : [],
    basis: r.basis,
    review: r.review,
    assumptionRefs: r.assumption_refs ?? [],
    requirementIds,
});

const COLUMN: Record<Exclude<keyof NewPlanItem, "requirementIds">, string> = {
    parentId: "parent_id",
    type: "type",
    title: "title",
    description: "description",
    ownerId: "owner_id",
    ownerRole: "owner_role",
    sourceRequirement: "source_requirement",
    startDate: "start_date",
    endDate: "end_date",
    sortOrder: "sort_order",
    createdByAi: "created_by_ai",
    status: "status",
    priority: "priority",
    effortHours: "effort_hours",
    percentComplete: "percent_complete",
    clientVisible: "client_visible",
    checklist: "checklist",
    basis: "basis",
    review: "review",
    assumptionRefs: "assumption_refs",
};

const toRow = (i: Partial<NewPlanItem>) => {
    const row: Record<string, unknown> = {};
    for (const [key, column] of Object.entries(COLUMN)) {
        const value = i[key as keyof typeof COLUMN];
        if (value !== undefined) row[column] = value;
    }
    return row;
};

const SAVE_FAILED = "We couldn't save that change. Please try again.";
const BASELINE_REASONS: Record<string, string> = {
    not_pm: "Only the project's PM can approve the plan or change the baseline.",
    record_incomplete: "Fill in why, who agreed, how and when.",
    no_baseline: "Approve the plan first.",
    not_found: "We couldn't find that project.",
};

type BaselineRow = {
    version: number;
    approved_at: string;
    approved_by: string;
    kind: BaselineKind;
    reason: string | null;
    agreed_by_user: string | null;
    agreed_by_name: string | null;
    agreed_how: BaselineRecord["agreedHow"];
    agreed_on: string | null;
    attachment_path: string | null;
    changes: unknown;
    client_response: Baseline["clientResponse"];
    snapshot?: PlanSnapshot;
};
const BASELINE_COLUMNS =
    "version, approved_at, approved_by, kind, reason, agreed_by_user, agreed_by_name, agreed_how, agreed_on, attachment_path, changes, client_response";

/** PlanRepository backed by Supabase. Row level security limits rows to people on the project; writes are PM only. */
export class SupabasePlanRepository implements PlanRepository {
    constructor(private readonly db: SupabaseClient) {}

    async load(projectId: string): Promise<PlanSnapshot> {
        const [items, deps, links] = await Promise.all([
            this.db.from("plan_items").select(ITEM_COLUMNS).eq("project_id", projectId).order("sort_order").order("created_at"),
            this.db.from("plan_dependencies").select("id, predecessor_id, successor_id, lag_days").eq("project_id", projectId),
            this.db.from("requirement_links").select("plan_item_id, requirement_id").eq("project_id", projectId),
        ]);
        const linked = new Map<string, string[]>();
        for (const l of links.data ?? []) (linked.get(l.plan_item_id) ?? linked.set(l.plan_item_id, []).get(l.plan_item_id)!).push(l.requirement_id);
        return {
            items: ((items.data ?? []) as ItemRow[]).map((r) => toItem(r, linked.get(r.id) ?? [])),
            dependencies: (deps.data ?? []).map((d) => ({ id: d.id, predecessorId: d.predecessor_id, successorId: d.successor_id, lagDays: d.lag_days ?? 0 })),
        };
    }

    /**
     * Inserts items in two passes (phases first, then their children) so children can
     * point at the new phase ids. `key` lets callers map their temporary ids to real ones.
     */
    async addItems(
        projectId: string,
        companyId: string,
        items: (Partial<NewPlanItem> & Pick<NewPlanItem, "type" | "title"> & { key?: string })[],
    ): Promise<Result<Map<string, string>>> {
        const ids = new Map<string, string>();
        const insert = async (batch: typeof items) => {
            if (!batch.length) return true;
            const rows = batch.map(({ key: _key, requirementIds: _r, ...i }) => ({
                ...toRow({ ...i, parentId: i.parentId ? (ids.get(i.parentId) ?? i.parentId) : null }),
                project_id: projectId,
                company_id: companyId,
            }));
            const { data, error } = await this.db.from("plan_items").insert(rows).select("id");
            if (error || !data) return false;
            data.forEach((row, n) => batch[n].key && ids.set(batch[n].key!, row.id as string));
            return true;
        };
        const phases = items.filter((i) => i.type === "phase");
        const rest = items.filter((i) => i.type !== "phase");
        if (!(await insert(phases)) || !(await insert(rest))) return fail("save_failed", SAVE_FAILED);
        const links = rest.flatMap((i) =>
            i.key && i.requirementIds?.length
                ? i.requirementIds.map((r) => ({ requirement_id: r, plan_item_id: ids.get(i.key!)!, project_id: projectId, company_id: companyId }))
                : [],
        );
        if (links.length) await this.db.from("requirement_links").upsert(links, { onConflict: "requirement_id,plan_item_id", ignoreDuplicates: true });
        return ok(ids);
    }

    async updateItem(itemId: string, patch: Partial<NewPlanItem>): Promise<Result<null>> {
        const row = toRow(patch);
        if (!Object.keys(row).length) return ok(null);
        const { error } = await this.db.from("plan_items").update(row).eq("id", itemId);
        if (error?.message.includes("owner_not_member")) return fail("not_member", "Pick someone on the project team, or invite them to the project first.");
        if (error?.message.includes("needs_evidence")) return fail("needs_evidence", NEEDS_EVIDENCE_MESSAGE);
        return error ? fail("save_failed", SAVE_FAILED) : ok(null);
    }

    async updateDates(changes: { id: string; startDate: string; endDate: string }[]): Promise<Result<null>> {
        const results = await Promise.all(
            changes.map((c) => this.db.from("plan_items").update({ start_date: c.startDate, end_date: c.endDate }).eq("id", c.id)),
        );
        return results.some((r) => r.error) ? fail("save_failed", SAVE_FAILED) : ok(null);
    }

    async moveItems(changes: { id: string; parentId: string | null; sortOrder: number }[]): Promise<Result<null>> {
        const results = await Promise.all(
            changes.map((c) => this.db.from("plan_items").update({ parent_id: c.parentId, sort_order: c.sortOrder }).eq("id", c.id)),
        );
        return results.some((r) => r.error) ? fail("save_failed", SAVE_FAILED) : ok(null);
    }

    async deleteItems(itemIds: string[]): Promise<Result<null>> {
        if (!itemIds.length) return ok(null);
        const { error } = await this.db.from("plan_items").delete().in("id", itemIds);
        return error ? fail("delete_failed", "We couldn't delete that. Please try again.") : ok(null);
    }

    async clear(projectId: string): Promise<Result<null>> {
        const { error } = await this.db.from("plan_items").delete().eq("project_id", projectId);
        return error ? fail("delete_failed", "We couldn't clear the plan. Please try again.") : ok(null);
    }

    async addDependency(projectId: string, companyId: string, predecessorId: string, successorId: string, lagDays = 0): Promise<Result<null>> {
        const { error } = await this.db
            .from("plan_dependencies")
            .upsert(
                { project_id: projectId, company_id: companyId, predecessor_id: predecessorId, successor_id: successorId, lag_days: lagDays },
                { onConflict: "predecessor_id,successor_id" },
            );
        return error ? fail("save_failed", SAVE_FAILED) : ok(null);
    }

    async setLag(predecessorId: string, successorId: string, lagDays: number): Promise<Result<null>> {
        const { error } = await this.db
            .from("plan_dependencies")
            .update({ lag_days: lagDays })
            .eq("predecessor_id", predecessorId)
            .eq("successor_id", successorId);
        return error ? fail("save_failed", SAVE_FAILED) : ok(null);
    }

    async removeDependency(predecessorId: string, successorId: string): Promise<Result<null>> {
        const { error } = await this.db.from("plan_dependencies").delete().eq("predecessor_id", predecessorId).eq("successor_id", successorId);
        return error ? fail("delete_failed", SAVE_FAILED) : ok(null);
    }

    async setRequirementLinks(projectId: string, companyId: string, itemId: string, requirementIds: string[]): Promise<Result<null>> {
        const { data } = await this.db.from("requirement_links").select("requirement_id").eq("plan_item_id", itemId);
        const current = new Set((data ?? []).map((r) => r.requirement_id as string));
        const wanted = new Set(requirementIds);
        const remove = [...current].filter((r) => !wanted.has(r));
        const add = [...wanted].filter((r) => !current.has(r));
        if (remove.length) {
            const { error } = await this.db.from("requirement_links").delete().eq("plan_item_id", itemId).in("requirement_id", remove);
            if (error) return fail("save_failed", SAVE_FAILED);
        }
        if (add.length) {
            const { error } = await this.db
                .from("requirement_links")
                .insert(add.map((r) => ({ requirement_id: r, plan_item_id: itemId, project_id: projectId, company_id: companyId })));
            if (error) return fail("save_failed", SAVE_FAILED);
        }
        return ok(null);
    }

    private async names(ids: string[]) {
        const unique = [...new Set(ids.filter(Boolean))];
        if (!unique.length) return new Map<string, string>();
        const { data } = await this.db.from("profiles").select("id, full_name, email").in("id", unique);
        return new Map((data ?? []).map((p) => [p.id as string, (p.full_name as string | null)?.trim() || (p.email as string)]));
    }

    private toBaseline(row: BaselineRow, names: Map<string, string>): Baseline {
        const snapshot = (row.snapshot ?? { items: [], dependencies: [] }) as PlanSnapshot;
        return {
            version: row.version,
            approvedAt: row.approved_at,
            approvedByName: names.get(row.approved_by) ?? null,
            kind: row.kind,
            record: {
                reason: row.reason,
                agreedByUser: row.agreed_by_user,
                agreedByName: row.agreed_by_name ?? (row.agreed_by_user ? (names.get(row.agreed_by_user) ?? null) : null),
                agreedHow: row.agreed_how,
                agreedOn: row.agreed_on,
                attachmentPath: row.attachment_path,
                changes: Array.isArray(row.changes) ? row.changes.map(String) : [],
            },
            clientResponse: row.client_response,
            snapshot: { items: (snapshot.items ?? []).map(normaliseItem), dependencies: snapshot.dependencies ?? [] },
        };
    }

    async loadMany(projectIds: string[]): Promise<Map<string, PlanSnapshot>> {
        const out = new Map<string, PlanSnapshot>(projectIds.map((id) => [id, { items: [], dependencies: [] }]));
        if (!projectIds.length) return out;
        const [items, deps] = await Promise.all([
            this.db.from("plan_items").select(`${ITEM_COLUMNS}, project_id`).in("project_id", projectIds).is("review", null),
            this.db.from("plan_dependencies").select("id, predecessor_id, successor_id, lag_days, project_id").in("project_id", projectIds),
        ]);
        for (const r of (items.data ?? []) as (ItemRow & { project_id: string })[]) out.get(r.project_id)?.items.push(toItem(r, []));
        for (const d of deps.data ?? [])
            out.get(d.project_id)?.dependencies.push({ id: d.id, predecessorId: d.predecessor_id, successorId: d.successor_id, lagDays: d.lag_days ?? 0 });
        return out;
    }

    async latestBaselines(projectIds: string[]): Promise<Map<string, PlanSnapshot>> {
        const out = new Map<string, PlanSnapshot>();
        if (!projectIds.length) return out;
        const { data } = await this.db
            .from("plan_baselines")
            .select("project_id, version, snapshot")
            .in("project_id", projectIds)
            .order("version", { ascending: false });
        for (const r of (data ?? []) as { project_id: string; snapshot: PlanSnapshot }[]) {
            if (out.has(r.project_id)) continue;
            out.set(r.project_id, { items: (r.snapshot?.items ?? []).map(normaliseItem), dependencies: r.snapshot?.dependencies ?? [] });
        }
        return out;
    }

    async latestBaseline(projectId: string): Promise<Baseline | null> {
        const { data } = await this.db
            .from("plan_baselines")
            .select(`${BASELINE_COLUMNS}, snapshot`)
            .eq("project_id", projectId)
            .order("version", { ascending: false })
            .limit(1)
            .maybeSingle();
        if (!data) return null;
        const row = data as BaselineRow;
        return this.toBaseline(row, await this.names([row.approved_by, row.agreed_by_user ?? ""]));
    }

    async baselines(projectId: string): Promise<BaselineSummary[]> {
        const { data } = await this.db.from("plan_baselines").select(BASELINE_COLUMNS).eq("project_id", projectId).order("version", { ascending: false });
        const rows = (data ?? []) as BaselineRow[];
        const names = await this.names(rows.flatMap((r) => [r.approved_by, r.agreed_by_user ?? ""]));
        return rows.map((r) => {
            const { snapshot: _s, ...rest } = this.toBaseline(r, names);
            return rest;
        });
    }

    async baseline(projectId: string, version: number): Promise<Baseline | null> {
        const { data } = await this.db
            .from("plan_baselines")
            .select(`${BASELINE_COLUMNS}, snapshot`)
            .eq("project_id", projectId)
            .eq("version", version)
            .maybeSingle();
        if (!data) return null;
        const row = data as BaselineRow;
        return this.toBaseline(row, await this.names([row.approved_by, row.agreed_by_user ?? ""]));
    }

    async saveBaseline(
        projectId: string,
        kind: BaselineKind,
        snapshot: PlanSnapshot,
        record: Partial<BaselineRecord> = {},
    ): Promise<Result<{ version: number }>> {
        const { data, error } = await this.db.rpc("save_baseline", { target_project: projectId, snapshot, baseline_kind: kind, record });
        const answer = data as { ok: boolean; version?: number; reason?: string } | null;
        if (error || !answer) return fail("approve_failed", "We couldn't save the baseline. Please try again.");
        if (!answer.ok)
            return fail(answer.reason ?? "approve_failed", BASELINE_REASONS[answer.reason ?? ""] ?? "We couldn't save the baseline. Please try again.");
        return ok({ version: answer.version! });
    }

    async findDraft(projectId: string): Promise<PlanDraft | null> {
        const { data } = await this.db
            .from("plan_drafts")
            .select("assumptions, created_at, mode, detail, partial, warnings, assumption_states, decisions")
            .eq("project_id", projectId)
            .maybeSingle();
        if (!data) return null;
        const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
        return {
            assumptions: list(data.assumptions),
            createdAt: data.created_at,
            mode: data.mode,
            detail: data.detail,
            partial: list(data.partial),
            warnings: list(data.warnings),
            assumptionStates: (data.assumption_states ?? {}) as PlanDraft["assumptionStates"],
            decisions: (data.decisions ?? {}) as PlanDraft["decisions"],
        };
    }

    async saveDraft(
        projectId: string,
        companyId: string,
        createdBy: string,
        draft: Omit<PlanDraft, "createdAt" | "assumptionStates" | "decisions">,
    ): Promise<Result<null>> {
        const { error } = await this.db.from("plan_drafts").upsert(
            {
                project_id: projectId,
                company_id: companyId,
                created_by: createdBy,
                previous: null,
                assumptions: draft.assumptions,
                mode: draft.mode,
                detail: draft.detail,
                partial: draft.partial,
                warnings: draft.warnings,
                assumption_states: {},
                decisions: {},
                created_at: new Date().toISOString(),
            },
            { onConflict: "project_id" },
        );
        return error ? fail("save_failed", SAVE_FAILED) : ok(null);
    }

    async updateDraft(projectId: string, patch: Partial<Pick<PlanDraft, "assumptionStates" | "decisions">>): Promise<Result<null>> {
        const row: Record<string, unknown> = {};
        if (patch.assumptionStates) row.assumption_states = patch.assumptionStates;
        if (patch.decisions) row.decisions = patch.decisions;
        const { error } = await this.db.from("plan_drafts").update(row).eq("project_id", projectId);
        return error ? fail("save_failed", SAVE_FAILED) : ok(null);
    }

    async deleteDraft(projectId: string): Promise<Result<null>> {
        const { error } = await this.db.from("plan_drafts").delete().eq("project_id", projectId);
        return error ? fail("save_failed", SAVE_FAILED) : ok(null);
    }

    async ownerChoices(projectId: string): Promise<OwnerChoice[]> {
        const { data } = await this.db.rpc("plan_owner_choices", { target_project: projectId });
        return ((data ?? []) as { user_id: string; name: string; email: string; role: "pm" | "member" }[]).map((r) => ({
            userId: r.user_id,
            name: r.name,
            email: r.email,
            role: r.role,
        }));
    }

    async canEdit(projectId: string): Promise<boolean> {
        const { data } = await this.db.rpc("can_edit_plan", { target_project: projectId });
        return data === true;
    }

    async canApprove(projectId: string): Promise<boolean> {
        const { data } = await this.db.rpc("can_manage_project", { target_project: projectId });
        return data === true;
    }

    async assignedTo(userId: string, companyId: string): Promise<AssignedItem[]> {
        const { data } = await this.db
            .from("plan_items")
            .select("id, project_id, type, title, start_date, end_date, status, priority, percent_complete, projects!inner(name, archived_at)")
            .eq("owner_id", userId)
            .eq("company_id", companyId)
            .is("review", null)
            .not("status", "in", "(done,cancelled)")
            .is("projects.archived_at", null)
            .order("end_date", { ascending: true, nullsFirst: false })
            .limit(200);
        return (data ?? []).map((r) => ({
            id: r.id as string,
            projectId: r.project_id as string,
            projectName: ((r.projects as unknown as { name: string }) ?? { name: "" }).name,
            type: r.type as PlanItem["type"],
            title: r.title as string,
            startDate: r.start_date as string | null,
            endDate: r.end_date as string | null,
            status: r.status as PlanItem["status"],
            priority: r.priority as PlanItem["priority"],
            percentComplete: (r.percent_complete as number | null) ?? null,
        }));
    }

    async requirements(projectId: string): Promise<PlanRequirement[]> {
        const { data } = await this.db
            .from("project_requirements")
            .select("id, number, statement")
            .eq("project_id", projectId)
            .eq("suggested", false)
            .order("number");
        return (data ?? []).map((r) => ({ id: r.id as string, code: requirementCode(r.number as number), statement: r.statement as string }));
    }
}
