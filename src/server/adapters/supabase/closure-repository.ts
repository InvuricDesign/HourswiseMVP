import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { ClosureException } from "@/server/domain/closure";
import type { ClosurePatch, ClosureRawFacts, ClosureRecord, ClosureRepository, PortalClosure } from "@/server/ports";
import { GENERIC_ERROR, type Result, fail, ok } from "@/server/result";

type Row = Record<string, unknown>;
const s = (v: unknown) => (v as string | null) ?? null;

const REASONS: Record<string, string> = {
    not_allowed: "Only the project's PM or an Admin can do that.",
    not_found: "We couldn't find that. It may have been withdrawn.",
    answered: "This was already answered.",
    reason_needed: "Say why, so the PM knows what to fix.",
    note_needed: "Write your question first.",
    acceptance_needed: "Record the client's acceptance first, or say why you are closing without it.",
    not_started: "Start closure first.",
    limit: "Your plan has no room for another active project. Close or archive one first, or upgrade.",
    invalid: "Something isn't right. Refresh and try again.",
};
const answer = (data: unknown, error: unknown): Result<null> => {
    const a = data as { ok: boolean; reason?: string } | null;
    if (error || !a) return fail("failed", GENERIC_ERROR);
    return a.ok ? ok(null) : fail(a.reason ?? "failed", REASONS[a.reason ?? ""] ?? GENERIC_ERROR);
};
const failed = (error: { message?: string } | null): Result<never> => {
    const key = Object.keys(REASONS).find((k) => error?.message?.includes(k));
    return fail(key ?? "failed", key ? REASONS[key] : GENERIC_ERROR);
};

const toClosure = (r: Row): ClosureRecord => ({
    projectId: r.project_id as string,
    startedAt: r.started_at as string,
    internalSummary: s(r.internal_summary),
    clientSummary: s(r.client_summary),
    lessons: s(r.lessons),
    aiDrafted: (r.ai_drafted as ClosureRecord["aiDrafted"]) ?? {},
    acceptanceStatus: r.acceptance_status as ClosureRecord["acceptanceStatus"],
    acceptanceVersion: (r.acceptance_version as number) ?? 0,
    acceptanceApprover: s(r.acceptance_approver),
    acceptanceReason: s(r.acceptance_reason),
    acceptanceBy: s(r.acceptance_by),
    acceptanceAt: s(r.acceptance_at),
    handoverNotes: s(r.handover_notes),
    handoverReceiver: s(r.handover_receiver),
    handoverStatus: r.handover_status as ClosureRecord["handoverStatus"],
    handoverQuestion: s(r.handover_question),
    handoverSentAt: s(r.handover_sent_at),
    handoverAnsweredAt: s(r.handover_answered_at),
});

/** Closure and handover (Spec D M17). The database decides who may write; the checklist is worked out in code. */
export class SupabaseClosureRepository implements ClosureRepository {
    constructor(private readonly db: SupabaseClient) {}

    async get(projectId: string) {
        const { data } = await this.db.from("project_closures").select("*").eq("project_id", projectId).maybeSingle();
        return data ? toClosure(data as Row) : null;
    }

    async start(companyId: string, userId: string, projectId: string) {
        const { error } = await this.db.from("project_closures").insert({ project_id: projectId, company_id: companyId, started_by: userId });
        if (error?.code === "23505") return ok(null);
        return error ? failed(error) : ok(null);
    }

    async update(projectId: string, patch: ClosurePatch) {
        const map: Record<keyof ClosurePatch, string> = {
            internalSummary: "internal_summary",
            clientSummary: "client_summary",
            lessons: "lessons",
            aiDrafted: "ai_drafted",
            acceptanceStatus: "acceptance_status",
            acceptanceVersion: "acceptance_version",
            acceptanceApprover: "acceptance_approver",
            handoverNotes: "handover_notes",
            handoverReceiver: "handover_receiver",
            handoverStatus: "handover_status",
            handoverSentAt: "handover_sent_at",
        };
        const row: Row = {};
        for (const [k, v] of Object.entries(patch)) if (v !== undefined) row[map[k as keyof ClosurePatch]] = v;
        const { error } = await this.db.from("project_closures").update(row).eq("project_id", projectId);
        return error ? failed(error) : ok(null);
    }

    async exceptions(projectId: string) {
        const { data } = await this.db.from("closure_exceptions").select("*").eq("project_id", projectId).order("created_at");
        return ((data as Row[] | null) ?? []).map((r): ClosureException => ({
            id: r.id as string,
            itemKey: r.item_key as string,
            itemTitle: r.item_title as string,
            reason: r.reason as string,
            impact: r.impact as string,
            clientFacing: !!r.client_facing,
            createdAt: r.created_at as string,
        }));
    }

    async addException(
        companyId: string,
        userId: string,
        projectId: string,
        e: { itemKey: string; itemTitle: string; reason: string; impact: string; clientFacing: boolean },
    ) {
        const { error } = await this.db.from("closure_exceptions").upsert(
            {
                project_id: projectId,
                company_id: companyId,
                item_key: e.itemKey,
                item_title: e.itemTitle.slice(0, 300),
                reason: e.reason.trim(),
                impact: e.impact.trim(),
                client_facing: e.clientFacing,
                created_by: userId,
            },
            { onConflict: "project_id,item_key" },
        );
        return error ? failed(error) : ok(null);
    }

    async removeException(id: string) {
        const { error } = await this.db.from("closure_exceptions").delete().eq("id", id);
        return error ? failed(error) : ok(null);
    }

    async facts(projectId: string): Promise<ClosureRawFacts> {
        const [project, reqs, links, items, risks, closedRisks, actions, changes, signOffs, decisions, docs, contacts, baseline] = await Promise.all([
            this.db.from("projects").select("scope_summary, end_date").eq("id", projectId).maybeSingle(),
            this.db.from("project_requirements").select("id, number, statement, status").eq("project_id", projectId).eq("suggested", false).order("number"),
            this.db.from("requirement_links").select("requirement_id, plan_item_id").eq("project_id", projectId),
            this.db.from("plan_items").select("id, type, title, status, owner_id, end_date").eq("project_id", projectId).is("review", null).order("sort_order"),
            this.db.from("project_risks").select("id, type, title, owner_id, target_date").eq("project_id", projectId).in("status", ["open", "mitigating"]),
            this.db
                .from("project_risks")
                .select("id", { count: "exact", head: true })
                .eq("project_id", projectId)
                .in("status", ["resolved", "accepted", "closed"]),
            this.db
                .from("action_items")
                .select("id, title, owner_id, due_date, kind, subject_type")
                .eq("project_id", projectId)
                .eq("for_client", true)
                .in("status", ["open", "waiting"]),
            this.db.from("change_requests").select("id, number, title, status, sent_at, source").eq("project_id", projectId).order("number"),
            this.db.from("sign_offs").select("id, titles").eq("project_id", projectId).eq("status", "sent"),
            this.db
                .from("project_log_entries")
                .select("title, occurred_on, client_visible")
                .eq("project_id", projectId)
                .eq("kind", "decision")
                .order("occurred_on"),
            this.db
                .from("documents")
                .select("id, title, visibility, project_documents(version, storage_path, file_name)")
                .eq("project_id", projectId)
                .is("deleted_at", null),
            this.db.from("project_stakeholders").select("name, role, email").eq("project_id", projectId).order("name"),
            this.db.from("plan_baselines").select("snapshot").eq("project_id", projectId).order("version").limit(1).maybeSingle(),
        ]);
        const people = new Set<string>();
        for (const r of [...((items.data as Row[] | null) ?? []), ...((risks.data as Row[] | null) ?? []), ...((actions.data as Row[] | null) ?? [])])
            if (r.owner_id) people.add(r.owner_id as string);
        const { data: profiles } = people.size
            ? await this.db
                  .from("profiles")
                  .select("id, full_name, email")
                  .in("id", [...people])
            : { data: [] };
        const names = new Map(((profiles as Row[] | null) ?? []).map((p) => [p.id as string, ((p.full_name as string | null) || (p.email as string)) ?? null]));
        const owner = (id: unknown) => (id ? (names.get(id as string) ?? null) : null);
        const all = (items.data as Row[] | null) ?? [];
        const linked: Record<string, string[]> = {};
        for (const l of (links.data as Row[] | null) ?? []) (linked[l.requirement_id as string] ??= []).push(l.plan_item_id as string);
        const snap = (baseline.data as Row | null)?.snapshot as { items?: { type?: string; endDate?: string | null }[] } | undefined;
        const plannedEnd =
            (snap?.items ?? [])
                .map((i) => i.endDate)
                .filter((d): d is string => !!d)
                .sort()
                .at(-1) ?? s((project.data as Row | null)?.end_date);
        return {
            requirements: ((reqs.data as Row[] | null) ?? []).map((r) => ({
                id: r.id as string,
                code: `R-${String(r.number).padStart(3, "0")}`,
                statement: r.statement as string,
                status: r.status as "open" | "delivered" | "verified",
            })),
            linkedRequirements: linked,
            deliverableIds: all.filter((i) => i.type === "deliverable").map((i) => i.id as string),
            milestones: all
                .filter((i) => i.type === "milestone")
                .map((i) => ({ id: i.id as string, title: i.title as string, status: i.status as string, owner: owner(i.owner_id), endDate: s(i.end_date) })),
            tasks: all
                .filter((i) => i.type === "task" && i.status !== "done" && i.status !== "cancelled")
                .map((i) => ({ id: i.id as string, title: i.title as string, status: i.status as string, owner: owner(i.owner_id), endDate: s(i.end_date) })),
            risks: ((risks.data as Row[] | null) ?? []).map((r) => ({
                id: r.id as string,
                type: r.type as "risk",
                title: r.title as string,
                owner: owner(r.owner_id),
                targetDate: s(r.target_date),
            })),
            risksClosed: closedRisks.count ?? 0,
            clientActions: ((actions.data as Row[] | null) ?? [])
                .filter((a) => a.subject_type !== "closure" && a.subject_type !== "sign_off")
                .map((a) => ({
                    id: a.id as string,
                    title: a.title as string,
                    owner: owner(a.owner_id),
                    dueDate: s(a.due_date),
                    request: a.kind === "approve" || a.kind === "acknowledge",
                })),
            changes: ((changes.data as Row[] | null) ?? []).map((c) => ({
                id: c.id as string,
                number: c.number as number,
                title: c.title as string,
                status: c.status as string,
            })),
            allChanges: ((changes.data as Row[] | null) ?? []).map((c) => ({
                number: c.number as number,
                title: c.title as string,
                status: c.status as string,
                clientVisible: !!c.sent_at || c.source === "portal",
            })),
            changesApplied: ((changes.data as Row[] | null) ?? [])
                .filter((c) => c.status === "applied")
                .map((c) => ({ title: c.title as string, clientVisible: !!c.sent_at || c.source === "portal" })),
            signOffs: ((signOffs.data as Row[] | null) ?? []).map((x) => ({ id: x.id as string, titles: (x.titles as string[]) ?? [] })),
            decisions: ((decisions.data as Row[] | null) ?? []).map((d) => ({
                title: d.title as string,
                occurredOn: d.occurred_on as string,
                clientVisible: !!d.client_visible,
            })),
            documents: ((docs.data as Row[] | null) ?? []).flatMap((d) => {
                const versions = ((d.project_documents as Row[] | null) ?? []).sort((a, b) => (b.version as number) - (a.version as number));
                const latest = versions[0];
                return latest
                    ? [
                          {
                              id: d.id as string,
                              title: d.title as string,
                              version: latest.version as number,
                              clientVisible: d.visibility === "client",
                              path: latest.storage_path as string,
                              fileName: latest.file_name as string,
                          },
                      ]
                    : [];
            }),
            contacts: ((contacts.data as Row[] | null) ?? []).map((c) => ({ name: c.name as string, role: s(c.role), email: s(c.email) })),
            plannedEnd,
            scope: s((project.data as Row | null)?.scope_summary),
        };
    }

    async setRequirementStatus(requirementId: string, status: "verified" | "delivered") {
        const { error } = await this.db.from("project_requirements").update({ status }).eq("id", requirementId);
        return error ? failed(error) : ok(null);
    }

    async respond(projectId: string, response: "accepted" | "rejected", reason: string | null) {
        const { data, error } = await this.db.rpc("respond_closure", { p_project: projectId, p_response: response, p_reason: reason });
        return answer(data, error);
    }

    async respondHandover(projectId: string, response: "accepted" | "question", question: string | null) {
        const { data, error } = await this.db.rpc("respond_handover", { p_project: projectId, p_response: response, p_question: question });
        return answer(data, error);
    }

    async close(projectId: string, withoutAcceptance: string | null) {
        const { data, error } = await this.db.rpc("close_project", { p_project: projectId, p_without_acceptance: withoutAcceptance });
        return answer(data, error);
    }

    async reopen(projectId: string, reason: string) {
        const { data, error } = await this.db.rpc("reopen_project", { p_project: projectId, p_reason: reason });
        return answer(data, error);
    }

    async portalClosure(projectId: string, as: string | null) {
        const { data } = await this.db.rpc("portal_closure", { p_project: projectId, p_as: as });
        return (data as PortalClosure | null) ?? null;
    }
}
