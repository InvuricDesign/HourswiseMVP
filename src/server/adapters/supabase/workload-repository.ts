import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { WorkloadTask } from "@/server/domain/workload";
import type { WorkloadRepository } from "@/server/ports";

type Row = {
    item_id: string | null;
    project_id: string | null;
    project_name: string | null;
    title: string | null;
    owner_id: string;
    type: string;
    status: string;
    start_date: string;
    end_date: string;
    effort_hours: number | string | null;
    visible: boolean;
};

export class SupabaseWorkloadRepository implements WorkloadRepository {
    constructor(private readonly db: SupabaseClient) {}

    async items(companyId: string, userIds: string[], from: string, to: string): Promise<WorkloadTask[]> {
        if (!userIds.length) return [];
        const { data, error } = await this.db.rpc("workload_items", { p_company: companyId, p_users: userIds.slice(0, 500), p_from: from, p_to: to });
        if (error || !Array.isArray(data)) return [];
        return (data as Row[]).map((r) => ({
            id: r.item_id,
            projectId: r.project_id,
            projectName: r.project_name,
            title: r.title,
            ownerId: r.owner_id,
            type: r.type,
            status: r.status,
            startDate: r.start_date,
            endDate: r.end_date,
            effortHours: r.effort_hours === null ? null : Number(r.effort_hours),
            visible: r.visible,
        }));
    }

    async unowned(companyId: string, to: string, projectIds?: string[]) {
        let q = this.db
            .from("plan_items")
            .select("id, project_id, title, start_date, projects!inner(name, archived_at, deleted_at)")
            .eq("company_id", companyId)
            .is("owner_id", null)
            .is("review", null)
            .eq("type", "task")
            .not("status", "in", "(done,cancelled)")
            .not("start_date", "is", null)
            .lt("start_date", to)
            .is("projects.archived_at", null)
            .is("projects.deleted_at", null)
            .order("start_date")
            .limit(100);
        if (projectIds) q = q.in("project_id", projectIds);
        const { data } = await q;
        return ((data ?? []) as unknown as { id: string; project_id: string; title: string; start_date: string; projects: { name: string } }[]).map((r) => ({
            id: r.id,
            projectId: r.project_id,
            projectName: r.projects.name,
            title: r.title,
            startDate: r.start_date,
        }));
    }
}
