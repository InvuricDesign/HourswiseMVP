import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { Baseline, PlanItem, PlanSnapshot } from "@/server/domain/plan";
import type { NewPlanItem, PlanDraft, PlanRepository } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";

type ItemRow = {
    id: string;
    parent_id: string | null;
    type: PlanItem["type"];
    title: string;
    description: string | null;
    owner_name: string | null;
    source_requirement: string | null;
    start_date: string | null;
    end_date: string | null;
    sort_order: number;
    created_by_ai: boolean;
};

const ITEM_COLUMNS = "id, parent_id, type, title, description, owner_name, source_requirement, start_date, end_date, sort_order, created_by_ai";

const toItem = (r: ItemRow): PlanItem => ({
    id: r.id,
    parentId: r.parent_id,
    type: r.type,
    title: r.title,
    description: r.description,
    ownerName: r.owner_name,
    sourceRequirement: r.source_requirement,
    startDate: r.start_date,
    endDate: r.end_date,
    sortOrder: r.sort_order,
    createdByAi: r.created_by_ai,
});

const toRow = (i: Partial<NewPlanItem>) => {
    const row: Record<string, unknown> = {};
    if (i.parentId !== undefined) row.parent_id = i.parentId;
    if (i.type !== undefined) row.type = i.type;
    if (i.title !== undefined) row.title = i.title;
    if (i.description !== undefined) row.description = i.description;
    if (i.ownerName !== undefined) row.owner_name = i.ownerName;
    if (i.sourceRequirement !== undefined) row.source_requirement = i.sourceRequirement;
    if (i.startDate !== undefined) row.start_date = i.startDate;
    if (i.endDate !== undefined) row.end_date = i.endDate;
    if (i.sortOrder !== undefined) row.sort_order = i.sortOrder;
    if (i.createdByAi !== undefined) row.created_by_ai = i.createdByAi;
    return row;
};

const SAVE_FAILED = "We couldn't save that change. Please try again.";

/** PlanRepository backed by Supabase. Row level security limits rows to the user's companies. */
export class SupabasePlanRepository implements PlanRepository {
    constructor(private readonly db: SupabaseClient) {}

    async load(projectId: string): Promise<PlanSnapshot> {
        const [items, deps] = await Promise.all([
            this.db.from("plan_items").select(ITEM_COLUMNS).eq("project_id", projectId).order("sort_order").order("created_at"),
            this.db.from("plan_dependencies").select("id, predecessor_id, successor_id").eq("project_id", projectId),
        ]);
        return {
            items: ((items.data ?? []) as ItemRow[]).map(toItem),
            dependencies: (deps.data ?? []).map((d) => ({ id: d.id, predecessorId: d.predecessor_id, successorId: d.successor_id })),
        };
    }

    /**
     * Inserts items in two passes (phases first, then their children) so children can
     * point at the new phase ids. `key` lets callers map their temporary ids to real ones.
     */
    async addItems(projectId: string, companyId: string, items: (NewPlanItem & { key?: string })[]): Promise<Result<Map<string, string>>> {
        const ids = new Map<string, string>();
        const insert = async (batch: (NewPlanItem & { key?: string })[]) => {
            if (!batch.length) return true;
            const rows = batch.map((i) => ({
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
        return ok(ids);
    }

    async updateItem(itemId: string, patch: Partial<NewPlanItem>): Promise<Result<null>> {
        const { error } = await this.db.from("plan_items").update(toRow(patch)).eq("id", itemId);
        return error ? fail("save_failed", SAVE_FAILED) : ok(null);
    }

    async updateDates(changes: { id: string; startDate: string; endDate: string }[]): Promise<Result<null>> {
        const results = await Promise.all(
            changes.map((c) => this.db.from("plan_items").update({ start_date: c.startDate, end_date: c.endDate }).eq("id", c.id)),
        );
        return results.some((r) => r.error) ? fail("save_failed", SAVE_FAILED) : ok(null);
    }

    async deleteItem(itemId: string): Promise<Result<null>> {
        const { error } = await this.db.from("plan_items").delete().eq("id", itemId);
        return error ? fail("delete_failed", "We couldn't delete that item. Please try again.") : ok(null);
    }

    async clear(projectId: string): Promise<Result<null>> {
        const { error } = await this.db.from("plan_items").delete().eq("project_id", projectId);
        return error ? fail("delete_failed", "We couldn't clear the plan. Please try again.") : ok(null);
    }

    async addDependency(projectId: string, companyId: string, predecessorId: string, successorId: string): Promise<Result<null>> {
        const { error } = await this.db
            .from("plan_dependencies")
            .upsert(
                { project_id: projectId, company_id: companyId, predecessor_id: predecessorId, successor_id: successorId },
                { onConflict: "predecessor_id,successor_id", ignoreDuplicates: true },
            );
        return error ? fail("save_failed", SAVE_FAILED) : ok(null);
    }

    async removeDependency(predecessorId: string, successorId: string): Promise<Result<null>> {
        const { error } = await this.db.from("plan_dependencies").delete().eq("predecessor_id", predecessorId).eq("successor_id", successorId);
        return error ? fail("delete_failed", SAVE_FAILED) : ok(null);
    }

    async latestBaseline(projectId: string): Promise<Baseline | null> {
        const { data } = await this.db
            .from("plan_baselines")
            .select("version, approved_at, approved_by, snapshot")
            .eq("project_id", projectId)
            .order("version", { ascending: false })
            .limit(1)
            .maybeSingle();
        if (!data) return null;
        const { data: profile } = await this.db.from("profiles").select("full_name").eq("id", data.approved_by).maybeSingle();
        return { version: data.version, approvedAt: data.approved_at, approvedByName: profile?.full_name ?? null, snapshot: data.snapshot as PlanSnapshot };
    }

    async saveBaseline(projectId: string, companyId: string, approvedBy: string, snapshot: PlanSnapshot): Promise<Result<{ version: number }>> {
        const current = await this.latestBaseline(projectId);
        const version = (current?.version ?? 0) + 1;
        const { error } = await this.db
            .from("plan_baselines")
            .insert({ project_id: projectId, company_id: companyId, approved_by: approvedBy, version, snapshot });
        return error ? fail("approve_failed", "We couldn't approve the plan. Please try again.") : ok({ version });
    }

    async findDraft(projectId: string): Promise<PlanDraft | null> {
        const { data } = await this.db.from("plan_drafts").select("previous, assumptions, created_at").eq("project_id", projectId).maybeSingle();
        return data ? { previous: data.previous as PlanSnapshot, assumptions: (data.assumptions as string[]) ?? [], createdAt: data.created_at } : null;
    }

    async saveDraft(projectId: string, companyId: string, createdBy: string, previous: PlanSnapshot, assumptions: string[]): Promise<Result<null>> {
        const existing = await this.findDraft(projectId);
        const { error } = existing
            ? await this.db.from("plan_drafts").update({ assumptions }).eq("project_id", projectId)
            : await this.db.from("plan_drafts").insert({ project_id: projectId, company_id: companyId, created_by: createdBy, previous, assumptions });
        return error ? fail("save_failed", SAVE_FAILED) : ok(null);
    }

    async deleteDraft(projectId: string): Promise<Result<null>> {
        const { error } = await this.db.from("plan_drafts").delete().eq("project_id", projectId);
        return error ? fail("save_failed", SAVE_FAILED) : ok(null);
    }
}
