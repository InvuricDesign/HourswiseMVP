import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { ChangeFact, DigestSystemRepository, DigestWorkspace, EscalationRecord, GovernanceRepository, ProjectMessage, Stakeholder } from "@/server/ports";
import { GENERIC_ERROR, type Result, fail, ok } from "@/server/result";

type Row = Record<string, unknown>;
const SAVE_FAILED = "We couldn't save that. Please try again.";
const CLIENT_VISIBLE = new Set(["sent", "approved", "acknowledged", "client_rejected", "applied"]);

const toEscalation = (r: Row): EscalationRecord => ({
    id: r.id as string,
    projectId: r.project_id as string,
    kind: r.kind as EscalationRecord["kind"],
    actionItemId: (r.action_item_id as string | null) ?? null,
    riskId: (r.risk_id as string | null) ?? null,
    recipients: (r.recipients as string[]) ?? [],
    message: r.message as string,
    round: r.round as number,
    daysOverdue: (r.days_overdue as number | null) ?? null,
    sentBy: r.sent_by as string,
    sentAt: r.sent_at as string,
});

const toStakeholder = (r: Row): Stakeholder => ({
    id: r.id as string,
    projectId: r.project_id as string,
    name: r.name as string,
    email: (r.email as string | null) ?? null,
    organisation: (r.organisation as string | null) ?? null,
    role: (r.role as string | null) ?? null,
    note: (r.note as string | null) ?? null,
    timezone: (r.timezone as string | null) ?? null,
});

const toMessage = (r: Row): ProjectMessage => ({
    id: r.id as string,
    projectId: r.project_id as string,
    kind: r.kind as ProjectMessage["kind"],
    purpose: r.purpose as ProjectMessage["purpose"],
    subject: r.subject as string,
    body: r.body as string,
    recipients: (r.recipients as ProjectMessage["recipients"]) ?? [],
    channel: r.channel as ProjectMessage["channel"],
    delivery: r.delivery as ProjectMessage["delivery"],
    occurredOn: r.occurred_on as string,
    aiDrafted: Boolean(r.ai_drafted),
    logEntryId: (r.log_entry_id as string | null) ?? null,
    createdBy: r.created_by as string,
    createdAt: r.created_at as string,
});

/** Governance, stakeholders, messages and escalations (Spec D M13). Works with a person's client or the privileged one. */
export class SupabaseGovernanceRepository implements GovernanceRepository {
    constructor(private readonly db: SupabaseClient) {}

    async governance(projectId: string) {
        const { data } = await this.db.from("projects").select("governance, plan_changes, company_id").eq("id", projectId).maybeSingle();
        return data ? { stored: data.governance ?? {}, planChanges: data.plan_changes ?? null, companyId: data.company_id as string } : null;
    }

    async setGovernance(projectId: string, value: Record<string, unknown>): Promise<Result<null>> {
        const { data, error } = await this.db.from("projects").update({ governance: value }).eq("id", projectId).select("id");
        if (!error && !data?.length) return fail("forbidden", "Only the project's PM can change this.");
        return error ? fail("update_failed", SAVE_FAILED) : ok(null);
    }

    async escalations(projectIds: string[], since: string | null = null) {
        if (!projectIds.length) return [];
        let q = this.db.from("escalations").select("*").in("project_id", projectIds).order("sent_at", { ascending: false }).limit(500);
        if (since) q = q.gte("sent_at", since);
        const { data } = await q;
        return ((data ?? []) as Row[]).map(toEscalation);
    }

    async addEscalation(companyId: string, e: Omit<EscalationRecord, "id" | "sentAt">): Promise<Result<{ id: string }>> {
        const { data, error } = await this.db
            .from("escalations")
            .insert({
                company_id: companyId,
                project_id: e.projectId,
                kind: e.kind,
                action_item_id: e.actionItemId,
                risk_id: e.riskId,
                recipients: e.recipients,
                message: e.message,
                round: e.round,
                days_overdue: e.daysOverdue,
                sent_by: e.sentBy,
            })
            .select("id")
            .single();
        if (error)
            return fail(error.code === "42501" ? "forbidden" : "insert_failed", error.code === "42501" ? "Only the project's PM can escalate." : SAVE_FAILED);
        return ok({ id: data.id as string });
    }

    async stakeholders(projectId: string) {
        const { data } = await this.db.from("project_stakeholders").select("*").eq("project_id", projectId).order("name");
        return ((data ?? []) as Row[]).map(toStakeholder);
    }

    async addStakeholder(companyId: string, by: string, s: Omit<Stakeholder, "id">): Promise<Result<{ id: string }>> {
        const { data, error } = await this.db
            .from("project_stakeholders")
            .insert({
                company_id: companyId,
                project_id: s.projectId,
                name: s.name,
                email: s.email,
                organisation: s.organisation,
                role: s.role,
                note: s.note,
                timezone: s.timezone,
                created_by: by,
            })
            .select("id")
            .single();
        if (error)
            return fail(
                error.code === "42501" ? "forbidden" : "insert_failed",
                error.code === "42501" ? "Only the project's PM can add people here." : SAVE_FAILED,
            );
        return ok({ id: data.id as string });
    }

    async updateStakeholder(id: string, patch: Partial<Omit<Stakeholder, "id" | "projectId">>): Promise<Result<null>> {
        const row: Row = {};
        for (const [k, v] of Object.entries(patch)) row[k] = v;
        const { data, error } = await this.db.from("project_stakeholders").update(row).eq("id", id).select("id");
        if (!error && !data?.length) return fail("forbidden", "Only the project's PM can change this.");
        return error ? fail("update_failed", SAVE_FAILED) : ok(null);
    }

    async removeStakeholder(id: string): Promise<Result<null>> {
        const { data, error } = await this.db.from("project_stakeholders").delete().eq("id", id).select("id");
        if (!error && !data?.length) return fail("forbidden", "Only the project's PM can remove this.");
        return error ? fail("delete_failed", GENERIC_ERROR) : ok(null);
    }

    async notes(projectId: string) {
        const { data } = await this.db.from("project_stakeholder_notes").select("user_id, note").eq("project_id", projectId);
        return new Map(((data ?? []) as Row[]).map((r) => [r.user_id as string, r.note as string]));
    }

    async setNote(projectId: string, companyId: string, userId: string, note: string | null): Promise<Result<null>> {
        if (!note?.trim()) {
            const { error } = await this.db.from("project_stakeholder_notes").delete().eq("project_id", projectId).eq("user_id", userId);
            return error ? fail("delete_failed", GENERIC_ERROR) : ok(null);
        }
        const { error } = await this.db
            .from("project_stakeholder_notes")
            .upsert({ project_id: projectId, company_id: companyId, user_id: userId, note: note.trim().slice(0, 500), updated_at: new Date().toISOString() });
        return error
            ? fail(error.code === "42501" ? "forbidden" : "update_failed", error.code === "42501" ? "Only the project's PM can change this." : SAVE_FAILED)
            : ok(null);
    }

    async messages(projectId: string) {
        const { data } = await this.db.from("project_messages").select("*").eq("project_id", projectId).order("created_at", { ascending: false }).limit(200);
        return ((data ?? []) as Row[]).map(toMessage);
    }

    async addMessage(companyId: string, m: Omit<ProjectMessage, "id" | "createdAt">): Promise<Result<{ id: string }>> {
        const { data, error } = await this.db
            .from("project_messages")
            .insert({
                company_id: companyId,
                project_id: m.projectId,
                kind: m.kind,
                purpose: m.purpose,
                subject: m.subject,
                body: m.body,
                recipients: m.recipients,
                channel: m.channel,
                delivery: m.delivery,
                occurred_on: m.occurredOn,
                ai_drafted: m.aiDrafted,
                log_entry_id: m.logEntryId,
                created_by: m.createdBy,
            })
            .select("id")
            .single();
        if (error)
            return fail(
                error.code === "42501" ? "forbidden" : "insert_failed",
                error.code === "42501" ? "Only the project's PM can send messages." : SAVE_FAILED,
            );
        return ok({ id: data.id as string });
    }

    async leadership(companyId: string) {
        const { data } = await this.db
            .from("company_members")
            .select("user_id, role, profiles(full_name, email)")
            .eq("company_id", companyId)
            .eq("role", "leadership");
        return ((data ?? []) as Row[]).map((r) => {
            const p = (r.profiles ?? {}) as { full_name?: string | null; email?: string };
            return { userId: r.user_id as string, name: p.full_name ?? p.email ?? "Leadership", email: p.email ?? "" };
        });
    }

    async clientHolidays(projectIds: string[]) {
        const out = new Map<string, string[]>();
        if (!projectIds.length) return out;
        const { data } = await this.db.from("projects").select("id, client_organisations(holidays)").in("id", projectIds);
        for (const r of (data ?? []) as Row[]) {
            const org = r.client_organisations as { holidays?: { day: string }[] } | null;
            out.set(
                r.id as string,
                (org?.holidays ?? []).map((h) => h.day).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
            );
        }
        return out;
    }

    async changeFacts(projectIds: string[], since: string): Promise<ChangeFact[]> {
        if (!projectIds.length) return [];
        const { data } = await this.db
            .from("change_requests")
            .select("id, project_id, number, title, status, source, sent_at, created_at, decided_at, response_at, applied_at, affected_item_ids")
            .in("project_id", projectIds)
            .or(`created_at.gte.${since},decided_at.gte.${since},sent_at.gte.${since},response_at.gte.${since},applied_at.gte.${since}`);
        return ((data ?? []) as Row[]).map((r) => {
            const at = [r.applied_at, r.response_at, r.sent_at, r.decided_at, r.created_at].filter(Boolean).sort().at(-1) as string;
            return {
                id: r.id as string,
                projectId: r.project_id as string,
                number: r.number as number,
                title: r.title as string,
                status: r.status as string,
                clientVisible: (CLIENT_VISIBLE.has(r.status as string) && !!r.sent_at) || r.source === "portal",
                at,
                itemIds: (r.affected_item_ids as string[]) ?? [],
            };
        });
    }

    async clientStatuses(projectIds: string[]) {
        const out = new Map<string, { level: string; planned: number | null; actual: number | null; at: string }>();
        if (!projectIds.length) return out;
        const { data } = await this.db.from("project_client_status").select("project_id, level, planned, actual, computed_at").in("project_id", projectIds);
        for (const r of (data ?? []) as Row[])
            out.set(r.project_id as string, {
                level: r.level as string,
                planned: (r.planned as number | null) ?? null,
                actual: (r.actual as number | null) ?? null,
                at: r.computed_at as string,
            });
        return out;
    }

    async daySummaries(projectIds: string[], day: string) {
        const out = new Map<string, string>();
        if (!projectIds.length) return out;
        const { data } = await this.db.from("project_day_summaries").select("project_id, lines").in("project_id", projectIds).eq("day", day);
        for (const r of (data ?? []) as Row[]) {
            const lines = Array.isArray(r.lines)
                ? (r.lines as unknown[]).map((l) => (typeof l === "string" ? l : ((l as { text?: string })?.text ?? ""))).filter(Boolean)
                : [];
            if (lines.length) out.set(r.project_id as string, lines.join(" "));
        }
        return out;
    }

    async names(userIds: string[]) {
        const out = new Map<string, { name: string; email: string }>();
        const ids = [...new Set(userIds)].filter(Boolean);
        if (!ids.length) return out;
        const { data } = await this.db.from("profiles").select("id, full_name, email").in("id", ids);
        for (const r of (data ?? []) as Row[])
            out.set(r.id as string, { name: (r.full_name as string | null) ?? (r.email as string), email: r.email as string });
        return out;
    }
}

/** What the digest job reads and writes (service role only, Product Definition 11). */
export class SupabaseDigestSystemRepository implements DigestSystemRepository {
    readonly available = true;
    constructor(private readonly db: SupabaseClient) {}

    async workspaces(): Promise<DigestWorkspace[]> {
        const { data: companies } = await this.db.from("companies").select("id, name, timezone, settings").is("deleted_at", null);
        const out: DigestWorkspace[] = [];
        for (const c of (companies ?? []) as Row[]) {
            const id = c.id as string;
            const [members, projects, pm, clients, avail, unsub, checkIns, leave] = await Promise.all([
                this.db.from("company_members").select("user_id, role, profiles(full_name, email, timezone)").eq("company_id", id),
                this.db
                    .from("projects")
                    .select(
                        "id, name, kind, client_org_id, client_timezone, governance, plan_changes, health_settings, start_date, end_date, client_status_hidden, status",
                    )
                    .eq("company_id", id)
                    .is("archived_at", null)
                    .is("deleted_at", null)
                    .neq("status", "closed"),
                this.db.from("project_members").select("project_id, user_id, role").eq("company_id", id),
                this.db
                    .from("client_memberships")
                    .select("user_id, client_org_id, role, status, profiles(full_name, email)")
                    .eq("company_id", id)
                    .eq("status", "active"),
                this.db.from("member_availability").select("user_id, timezone, working_days").eq("company_id", id),
                this.db.from("digest_unsubscribes").select("user_id").eq("company_id", id),
                this.db
                    .from("check_ins")
                    .select("user_id, day")
                    .eq("company_id", id)
                    .gte("day", new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10)),
                this.db
                    .from("leave_entries")
                    .select("user_id, from_date, to_date, half_day")
                    .eq("company_id", id)
                    .gte("to_date", new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)),
            ]);
            const availability = new Map(((avail.data ?? []) as Row[]).map((r) => [r.user_id as string, r]));
            const leaveDays = new Map<string, Set<string>>();
            for (const l of (leave.data ?? []) as Row[]) {
                if (l.half_day) continue;
                const set = leaveDays.get(l.user_id as string) ?? leaveDays.set(l.user_id as string, new Set()).get(l.user_id as string)!;
                for (let d = Date.parse(`${l.from_date}T00:00:00Z`), end = Date.parse(`${l.to_date}T00:00:00Z`); d <= end && set.size < 400; d += 86_400_000)
                    set.add(new Date(d).toISOString().slice(0, 10));
            }
            const checkInDays = new Map<string, Set<string>>();
            for (const r of (checkIns.data ?? []) as Row[])
                (checkInDays.get(r.user_id as string) ?? checkInDays.set(r.user_id as string, new Set()).get(r.user_id as string)!).add(r.day as string);
            out.push({
                company: { id, name: c.name as string, timezone: (c.timezone as string | null) ?? null, settings: c.settings },
                members: ((members.data ?? []) as Row[]).map((m) => {
                    const p = (m.profiles ?? {}) as { full_name?: string | null; email?: string; timezone?: string | null };
                    const a = availability.get(m.user_id as string) as Row | undefined;
                    return {
                        userId: m.user_id as string,
                        name: p.full_name ?? p.email ?? "",
                        email: p.email ?? "",
                        role: m.role as string,
                        timezone: (a?.timezone as string | null) ?? p.timezone ?? null,
                        workingDays: (a?.working_days as number[] | null) ?? null,
                    };
                }),
                projectMembers: ((pm.data ?? []) as Row[]).map((r) => ({
                    projectId: r.project_id as string,
                    userId: r.user_id as string,
                    role: r.role as "pm" | "member" | "client",
                })),
                clientUsers: ((clients.data ?? []) as Row[]).map((r) => {
                    const p = (r.profiles ?? {}) as { full_name?: string | null; email?: string };
                    return {
                        userId: r.user_id as string,
                        name: p.full_name ?? p.email ?? "",
                        email: p.email ?? "",
                        clientOrgId: r.client_org_id as string,
                        executive: r.role === "executive",
                    };
                }),
                projects: ((projects.data ?? []) as Row[])
                    .filter((p) => p.status !== "closed")
                    .map((p) => ({
                        id: p.id as string,
                        name: p.name as string,
                        kind: p.kind as "client" | "internal",
                        clientOrgId: (p.client_org_id as string | null) ?? null,
                        clientTimezone: (p.client_timezone as string | null) ?? null,
                        governance: p.governance,
                        planChanges: (p.plan_changes as DigestWorkspace["projects"][number]["planChanges"]) ?? null,
                        healthSettings: p.health_settings,
                        startDate: (p.start_date as string | null) ?? null,
                        endDate: (p.end_date as string | null) ?? null,
                        statusHidden: Boolean(p.client_status_hidden),
                    })),
                unsubscribed: new Set(((unsub.data ?? []) as Row[]).map((r) => r.user_id as string)),
                checkIns: checkInDays,
                leaveDays,
            });
        }
        return out;
    }

    async lastRuns(companyId: string) {
        const { data } = await this.db
            .from("digest_runs")
            .select("user_id, audience, scope, period, signature, sent, created_at")
            .eq("company_id", companyId)
            .gte("created_at", new Date(Date.now() - 21 * 86_400_000).toISOString())
            .order("created_at", { ascending: true });
        const out = new Map<string, { period: string; signature: string; sent: boolean }>();
        // The latest period, and the signature of the last digest actually sent (what "nothing new" compares with).
        for (const r of (data ?? []) as Row[]) {
            const key = `${r.user_id}|${r.audience}|${r.scope}`;
            const prev = out.get(key);
            out.set(
                key,
                r.sent
                    ? { period: r.period as string, signature: r.signature as string, sent: true }
                    : { period: r.period as string, signature: prev?.signature ?? "", sent: prev?.sent ?? false },
            );
        }
        return out;
    }

    async saveRun(companyId: string, r: { userId: string; audience: string; scope: string; period: string; signature: string; sent: boolean }) {
        const { error } = await this.db
            .from("digest_runs")
            .insert({ company_id: companyId, user_id: r.userId, audience: r.audience, scope: r.scope, period: r.period, signature: r.signature, sent: r.sent });
        return !error;
    }

    async unsubscribe(companyId: string, userId: string) {
        const { error } = await this.db.from("digest_unsubscribes").upsert({ company_id: companyId, user_id: userId });
        return !error;
    }

    async openClientActions(companyId: string) {
        const { data } = await this.db
            .from("action_items")
            .select("id, project_id, title, owner_id, due_date, status, projects!inner(company_id, archived_at, deleted_at, status)")
            .eq("projects.company_id", companyId)
            .is("projects.archived_at", null)
            .neq("projects.status", "closed")
            .is("projects.deleted_at", null)
            .eq("for_client", true)
            .eq("status", "open")
            .not("due_date", "is", null)
            .not("owner_id", "is", null)
            .limit(2000);
        return ((data ?? []) as Row[]).map((r) => ({
            id: r.id as string,
            projectId: r.project_id as string,
            title: r.title as string,
            ownerId: r.owner_id as string,
            dueDate: r.due_date as string,
            status: r.status as string,
        }));
    }

    async remindersSent(actionIds: string[]) {
        const out = new Map<string, Set<"before" | "due" | "overdue">>();
        if (!actionIds.length) return out;
        const { data } = await this.db.from("client_reminders").select("action_item_id, kind").in("action_item_id", actionIds);
        for (const r of (data ?? []) as Row[])
            (out.get(r.action_item_id as string) ?? out.set(r.action_item_id as string, new Set()).get(r.action_item_id as string)!).add(
                r.kind as "before" | "due" | "overdue",
            );
        return out;
    }

    async claimReminder(companyId: string, actionId: string, kind: "before" | "due" | "overdue") {
        const { error } = await this.db.from("client_reminders").insert({ company_id: companyId, action_item_id: actionId, kind });
        return !error;
    }

    async resubscribe(companyId: string, userId: string) {
        const { error } = await this.db.from("digest_unsubscribes").delete().eq("company_id", companyId).eq("user_id", userId);
        return !error;
    }
}
