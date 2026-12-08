import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { Availability, LeaveEntry } from "@/server/domain/availability";
import type { RiskItem } from "@/server/domain/risk";
import type { AvailabilityRepository, NewRisk, ProgressAnswer, ProgressRepository, RiskPatch, RiskRepository, TaskUpdate } from "@/server/ports";
import { GENERIC_ERROR, type Result, fail, ok } from "@/server/result";

/* ------------------------------ Progress (M08.01) ------------------------------ */

export class SupabaseProgressRepository implements ProgressRepository {
    constructor(private readonly db: SupabaseClient) {}

    async update(
        itemId: string,
        status: string,
        percent: number | null,
        source: "task" | "my_work" | "check_in" | "pm",
        note: string | null,
    ): Promise<ProgressAnswer> {
        const { data, error } = await this.db.rpc("update_task_progress", {
            p_item: itemId,
            p_status: status,
            p_percent: percent,
            p_source: source,
            p_note: note,
        });
        const r = data as {
            ok: boolean;
            reason?: string;
            project_id?: string;
            company_id?: string;
            owner_id?: string | null;
            previous_status?: string;
            previous_by?: string | null;
            title?: string;
        } | null;
        if (error || !r) return { ok: false, reason: "failed" };
        if (!r.ok) return { ok: false, reason: r.reason ?? "failed" };
        return {
            ok: true,
            projectId: r.project_id!,
            companyId: r.company_id!,
            ownerId: r.owner_id ?? null,
            previousStatus: r.previous_status ?? "not_started",
            previousBy: r.previous_by ?? null,
            title: r.title ?? "",
        };
    }

    async updates(projectId: string, opts: { since?: string; itemId?: string; limit?: number } = {}): Promise<TaskUpdate[]> {
        let q = this.db
            .from("task_updates")
            .select("id, project_id, plan_item_id, updated_by, source, status, percent_complete, previous_status, note, created_at, plan_items(title)")
            .eq("project_id", projectId)
            .order("created_at", { ascending: false })
            .limit(opts.limit ?? 200);
        if (opts.since) q = q.gte("created_at", opts.since);
        if (opts.itemId) q = q.eq("plan_item_id", opts.itemId);
        const { data } = await q;
        const rows = (data ?? []) as unknown as {
            id: string;
            project_id: string;
            plan_item_id: string;
            updated_by: string | null;
            source: string;
            status: string;
            percent_complete: number | null;
            previous_status: string | null;
            note: string | null;
            created_at: string;
            plan_items: { title: string } | null;
        }[];
        const names = await namesOf(
            this.db,
            rows.map((r) => r.updated_by),
        );
        return rows.map((r) => ({
            id: r.id,
            projectId: r.project_id,
            itemId: r.plan_item_id,
            itemTitle: r.plan_items?.title ?? "A task",
            by: r.updated_by,
            byName: r.updated_by ? (names.get(r.updated_by) ?? null) : null,
            source: r.source,
            status: r.status,
            percent: r.percent_complete,
            previousStatus: r.previous_status,
            note: r.note,
            at: r.created_at,
        }));
    }
}

export async function namesOf(db: SupabaseClient, ids: (string | null)[]) {
    const unique = [...new Set(ids.filter((x): x is string => Boolean(x)))];
    if (!unique.length) return new Map<string, string>();
    const { data } = await db.from("profiles").select("id, full_name, email").in("id", unique);
    return new Map((data ?? []).map((p) => [p.id as string, (p.full_name as string | null) ?? (p.email as string)]));
}

/* ------------------------------ Register (M10) ------------------------------ */

const RISK_COLUMNS =
    "id, project_id, type, title, description, status, owner_id, likelihood, impact, severity, waiting_on, waiting_on_user, waiting_on_text, outcome, target_date, origin, opened_at, closed_at, created_by, created_at, risk_links(plan_item_id)";

type RiskRow = {
    id: string;
    project_id: string;
    type: RiskItem["type"];
    title: string;
    description: string | null;
    status: RiskItem["status"];
    owner_id: string | null;
    likelihood: RiskItem["likelihood"];
    impact: RiskItem["impact"];
    severity: RiskItem["severity"];
    waiting_on: RiskItem["waitingOn"];
    waiting_on_user: string | null;
    waiting_on_text: string | null;
    outcome: string | null;
    target_date: string | null;
    origin: RiskItem["origin"];
    opened_at: string;
    closed_at: string | null;
    created_by: string | null;
    created_at: string;
    risk_links: { plan_item_id: string }[] | null;
};

const toRisk = (r: RiskRow): RiskItem => ({
    id: r.id,
    projectId: r.project_id,
    type: r.type,
    title: r.title,
    description: r.description,
    status: r.status,
    ownerId: r.owner_id,
    likelihood: r.likelihood,
    impact: r.impact,
    severity: r.severity,
    waitingOn: r.waiting_on,
    waitingOnUserId: r.waiting_on_user,
    waitingOnText: r.waiting_on_text,
    outcome: r.outcome,
    targetDate: r.target_date,
    origin: r.origin,
    linkedItemIds: (r.risk_links ?? []).map((l) => l.plan_item_id),
    openedAt: r.opened_at,
    closedAt: r.closed_at,
    createdBy: r.created_by,
    createdAt: r.created_at,
});

const RISK_REASONS: Record<string, string> = {
    owner_not_member: "The owner must be on the project team.",
    pm_only: "Only the project's PM or an Admin can accept or close an item.",
};
const riskError = (error: { message?: string; code?: string } | null, fallback: string) => {
    const key = Object.keys(RISK_REASONS).find((k) => error?.message?.includes(k));
    if (key) return fail(key, RISK_REASONS[key]);
    if (error?.code === "42501") return fail("not_allowed", "You can't change items on this project.");
    return fail("save_failed", fallback);
};

export class SupabaseRiskRepository implements RiskRepository {
    constructor(private readonly db: SupabaseClient) {}

    async list(projectId: string) {
        const { data } = await this.db.from("project_risks").select(RISK_COLUMNS).eq("project_id", projectId).order("opened_at", { ascending: false });
        return ((data ?? []) as unknown as RiskRow[]).map(toRisk);
    }

    async find(riskId: string) {
        const { data } = await this.db.from("project_risks").select(RISK_COLUMNS).eq("id", riskId).maybeSingle();
        return data ? toRisk(data as unknown as RiskRow) : null;
    }

    async openBlockers(projectIds: string[]) {
        const out = new Map<string, RiskItem[]>();
        if (!projectIds.length) return out;
        const { data } = await this.db
            .from("project_risks")
            .select(RISK_COLUMNS)
            .in("project_id", projectIds)
            .eq("type", "blocker")
            .in("status", ["open", "mitigating"]);
        for (const r of ((data ?? []) as unknown as RiskRow[]).map(toRisk)) (out.get(r.projectId) ?? out.set(r.projectId, []).get(r.projectId)!).push(r);
        return out;
    }

    async mine(companyId: string) {
        const { data } = await this.db.from("project_risks").select(RISK_COLUMNS).eq("company_id", companyId).in("status", ["open", "mitigating"]).limit(500);
        return ((data ?? []) as unknown as RiskRow[]).map(toRisk);
    }

    async create(companyId: string, createdBy: string, r: NewRisk): Promise<Result<{ id: string }>> {
        const { data, error } = await this.db
            .from("project_risks")
            .insert({
                project_id: r.projectId,
                company_id: companyId,
                type: r.type,
                title: r.title.trim(),
                description: r.description,
                status: r.status ?? "open",
                owner_id: r.ownerId,
                likelihood: r.type === "risk" ? r.likelihood : null,
                impact: r.type === "risk" ? r.impact : null,
                severity: r.type === "risk" ? null : r.severity,
                waiting_on: r.waitingOn,
                waiting_on_user: r.waitingOnUserId,
                waiting_on_text: r.waitingOnText,
                outcome: r.outcome ?? null,
                target_date: r.targetDate,
                origin: r.origin,
                converted_from: r.convertedFrom ?? null,
                created_by: createdBy,
            })
            .select("id")
            .single();
        if (error || !data) return riskError(error, "We couldn't save it. Try again.");
        if (r.linkedItemIds.length) {
            const links = await this.db.from("risk_links").insert(r.linkedItemIds.map((id) => ({ risk_id: data.id, plan_item_id: id })));
            if (links.error) return fail("save_failed", "It was saved, but the linked tasks weren't. Link them again.");
        }
        return ok({ id: data.id as string });
    }

    async update(riskId: string, patch: RiskPatch): Promise<Result<null>> {
        const row: Record<string, unknown> = {};
        const map: [keyof RiskPatch, string][] = [
            ["title", "title"],
            ["description", "description"],
            ["status", "status"],
            ["ownerId", "owner_id"],
            ["likelihood", "likelihood"],
            ["impact", "impact"],
            ["severity", "severity"],
            ["waitingOn", "waiting_on"],
            ["waitingOnUserId", "waiting_on_user"],
            ["waitingOnText", "waiting_on_text"],
            ["outcome", "outcome"],
            ["targetDate", "target_date"],
        ];
        for (const [k, c] of map) if (patch[k] !== undefined) row[c] = patch[k];
        if (patch.clientVisible !== undefined) row.client_visible = patch.clientVisible;
        if (Object.keys(row).length) {
            const { data, error } = await this.db.from("project_risks").update(row).eq("id", riskId).select("id");
            if (error) return riskError(error, "We couldn't save that. Try again.");
            if (!data?.length) return fail("not_allowed", "You can't change items on this project.");
        }
        if (patch.linkedItemIds) {
            const del = await this.db.from("risk_links").delete().eq("risk_id", riskId);
            if (del.error) return fail("save_failed", GENERIC_ERROR);
            if (patch.linkedItemIds.length) {
                const ins = await this.db.from("risk_links").insert(patch.linkedItemIds.map((id) => ({ risk_id: riskId, plan_item_id: id })));
                if (ins.error) return fail("save_failed", "We couldn't link those tasks. Try again.");
            }
        }
        return ok(null);
    }

    async remove(riskId: string): Promise<Result<null>> {
        const { data, error } = await this.db.from("project_risks").delete().eq("id", riskId).select("id");
        if (error) return fail("save_failed", GENERIC_ERROR);
        return data?.length ? ok(null) : fail("not_allowed", "Only the project's PM or an Admin can delete an item.");
    }

    async projectPms(projectId: string) {
        const { data } = await this.db.from("project_members").select("user_id").eq("project_id", projectId).eq("role", "pm");
        return (data ?? []).map((r) => r.user_id as string);
    }
}

/* ------------------------------ Availability and leave (M12.01) ------------------------------ */

export class SupabaseAvailabilityRepository implements AvailabilityRepository {
    constructor(private readonly db: SupabaseClient) {}

    async availability(companyId: string, userIds?: string[]): Promise<Availability[]> {
        let q = this.db.from("member_availability").select("user_id, working_days, hours_per_day, timezone, role_title").eq("company_id", companyId);
        if (userIds) q = q.in("user_id", userIds);
        const { data } = await q;
        return (data ?? []).map((r) => ({
            userId: r.user_id as string,
            workingDays: (r.working_days as number[] | null) ?? null,
            hoursPerDay: r.hours_per_day === null ? null : Number(r.hours_per_day),
            timezone: (r.timezone as string | null) ?? null,
            roleTitle: (r.role_title as string | null) ?? null,
        }));
    }

    async saveAvailability(companyId: string, a: Availability): Promise<Result<null>> {
        const { error } = await this.db.from("member_availability").upsert({
            company_id: companyId,
            user_id: a.userId,
            working_days: a.workingDays,
            hours_per_day: a.hoursPerDay,
            timezone: a.timezone,
            role_title: a.roleTitle?.trim() || null,
            updated_at: new Date().toISOString(),
        });
        return error
            ? fail(
                  error.code === "42501" ? "not_allowed" : "save_failed",
                  error.code === "42501" ? "You can change only your own working pattern." : GENERIC_ERROR,
              )
            : ok(null);
    }

    async leave(companyId: string, opts: { userIds?: string[]; from?: string; to?: string } = {}): Promise<LeaveEntry[]> {
        let q = this.db
            .from("leave_entries")
            .select("id, user_id, from_date, to_date, half_day, kind, note, created_by")
            .eq("company_id", companyId)
            .order("from_date");
        if (opts.userIds) q = q.in("user_id", opts.userIds);
        if (opts.from) q = q.gte("to_date", opts.from);
        if (opts.to) q = q.lte("from_date", opts.to);
        const { data } = await q;
        return (data ?? []).map((r) => ({
            id: r.id as string,
            userId: r.user_id as string,
            fromDate: r.from_date as string,
            toDate: r.to_date as string,
            halfDay: r.half_day as boolean,
            kind: r.kind as LeaveEntry["kind"],
            note: (r.note as string | null) ?? null,
            createdBy: (r.created_by as string | null) ?? null,
        }));
    }

    async addLeave(companyId: string, createdBy: string, e: Omit<LeaveEntry, "id" | "createdBy">): Promise<Result<{ id: string }>> {
        const { data, error } = await this.db
            .from("leave_entries")
            .insert({
                company_id: companyId,
                user_id: e.userId,
                from_date: e.fromDate,
                to_date: e.toDate,
                half_day: e.halfDay,
                kind: e.kind,
                note: e.note,
                created_by: createdBy,
            })
            .select("id")
            .single();
        if (error?.code === "42501") return fail("not_allowed", "You can add leave for yourself, or for people on projects you lead.");
        return error || !data ? fail("save_failed", GENERIC_ERROR) : ok({ id: data.id as string });
    }

    async removeLeave(leaveId: string): Promise<Result<null>> {
        const { data, error } = await this.db.from("leave_entries").delete().eq("id", leaveId).select("id");
        if (error) return fail("save_failed", GENERIC_ERROR);
        return data?.length ? ok(null) : fail("not_allowed", "You can't remove this leave.");
    }

    async projectsOf(companyId: string, userId: string) {
        const { data } = await this.db.rpc("person_projects", { p_company: companyId, p_user: userId });
        return ((data ?? []) as { project_id: string; name: string; pm_ids: string[] | null }[]).map((r) => ({
            id: r.project_id,
            name: r.name,
            pmIds: r.pm_ids ?? [],
        }));
    }

    async canManagePerson(companyId: string, userId: string) {
        const { data } = await this.db.rpc("can_manage_person", { p_company: companyId, p_user: userId });
        return data === true;
    }
}
