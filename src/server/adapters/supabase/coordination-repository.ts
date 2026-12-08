import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { ActionItem, Attendee, LogEntry, Placement } from "@/server/domain/coordination";
import type { CoordinationRepository, NewActionItem, NewLogEntry } from "@/server/ports";
import { GENERIC_ERROR, type Result, fail, ok } from "@/server/result";

const ENTRY_COLUMNS =
    "id, project_id, kind, meeting_id, title, occurred_on, attendees, notes, decided_by, decided_by_user, context, source_document_id, source_link, client_visible, origin, created_by, created_at, updated_at, log_entry_links(plan_item_id, risk_id, document_id, change_request_id)";

type EntryRow = {
    id: string;
    project_id: string;
    kind: LogEntry["kind"];
    meeting_id: string | null;
    title: string;
    occurred_on: string;
    attendees: unknown;
    notes: string | null;
    decided_by: string | null;
    decided_by_user: string | null;
    context: string | null;
    source_document_id: string | null;
    source_link: string | null;
    client_visible: boolean;
    origin: LogEntry["origin"];
    created_by: string | null;
    created_at: string;
    updated_at: string;
    log_entry_links: { plan_item_id: string | null; risk_id: string | null; document_id: string | null; change_request_id: string | null }[] | null;
};

const toEntry = (r: EntryRow): LogEntry => {
    const links = r.log_entry_links ?? [];
    return {
        id: r.id,
        projectId: r.project_id,
        kind: r.kind,
        meetingId: r.meeting_id,
        title: r.title,
        occurredOn: r.occurred_on,
        attendees: Array.isArray(r.attendees) ? (r.attendees as Attendee[]) : [],
        notes: r.notes,
        decidedBy: r.decided_by,
        decidedByUserId: r.decided_by_user,
        context: r.context,
        sourceDocumentId: r.source_document_id,
        sourceLink: r.source_link,
        clientVisible: r.client_visible,
        origin: r.origin,
        createdBy: r.created_by,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        links: {
            planItemIds: links.map((l) => l.plan_item_id).filter((x): x is string => !!x),
            riskIds: links.map((l) => l.risk_id).filter((x): x is string => !!x),
            documentIds: links.map((l) => l.document_id).filter((x): x is string => !!x),
            changeRequestIds: links.map((l) => l.change_request_id).filter((x): x is string => !!x),
        },
    };
};

const entryColumns = (e: Partial<NewLogEntry>) => {
    const map: Record<string, unknown> = {};
    if (e.kind !== undefined) map.kind = e.kind;
    if (e.meetingId !== undefined) map.meeting_id = e.meetingId;
    if (e.title !== undefined) map.title = e.title.trim();
    if (e.occurredOn !== undefined) map.occurred_on = e.occurredOn;
    if (e.attendees !== undefined) map.attendees = e.attendees;
    if (e.notes !== undefined) map.notes = e.notes;
    if (e.decidedBy !== undefined) map.decided_by = e.decidedBy;
    if (e.decidedByUserId !== undefined) map.decided_by_user = e.decidedByUserId;
    if (e.context !== undefined) map.context = e.context;
    if (e.sourceDocumentId !== undefined) map.source_document_id = e.sourceDocumentId;
    if (e.sourceLink !== undefined) map.source_link = e.sourceLink;
    if (e.clientVisible !== undefined) map.client_visible = e.clientVisible;
    if (e.origin !== undefined) map.origin = e.origin;
    return map;
};

const ACTION_COLUMNS =
    "id, project_id, title, owner_id, owner_name, due_date, status, source, log_entry_id, plan_item_id, risk_id, source_quote, completed_at, created_by, created_at, kind, details, questions, answers, subject_type, subject_id, subject_version, summary, response, response_reason, responded_by, responded_at, shared_link, client_note, document_ids, submitted_at, confirmed_at, for_client, escalated_at, escalation_round, client_followup, client_followup_at";
type ActionRow = {
    id: string;
    project_id: string;
    title: string;
    owner_id: string | null;
    owner_name: string | null;
    due_date: string | null;
    status: ActionItem["status"];
    source: ActionItem["source"];
    log_entry_id: string | null;
    plan_item_id: string | null;
    risk_id: string | null;
    source_quote: string | null;
    completed_at: string | null;
    created_by: string | null;
    created_at: string;
    kind?: ActionItem["kind"];
    details?: string | null;
    questions?: unknown;
    answers?: unknown;
    subject_type?: ActionItem["subjectType"];
    subject_id?: string | null;
    subject_version?: number | null;
    summary?: string | null;
    response?: ActionItem["response"];
    response_reason?: string | null;
    responded_by?: string | null;
    responded_at?: string | null;
    shared_link?: string | null;
    client_note?: string | null;
    document_ids?: string[] | null;
    submitted_at?: string | null;
    confirmed_at?: string | null;
    escalated_at?: string | null;
    escalation_round?: number | null;
    client_followup?: string | null;
    client_followup_at?: string | null;
    for_client?: boolean;
};
const toAction = (r: ActionRow): ActionItem => ({
    id: r.id,
    projectId: r.project_id,
    title: r.title,
    ownerId: r.owner_id,
    ownerName: r.owner_name,
    dueDate: r.due_date,
    status: r.status,
    source: r.source,
    logEntryId: r.log_entry_id,
    planItemId: r.plan_item_id,
    riskId: r.risk_id,
    sourceQuote: r.source_quote,
    completedAt: r.completed_at,
    createdBy: r.created_by,
    createdAt: r.created_at,
    kind: r.kind ?? "task",
    details: r.details ?? null,
    questions: Array.isArray(r.questions) ? (r.questions as ActionItem["questions"]) : [],
    answers: Array.isArray(r.answers) ? (r.answers as string[]) : null,
    subjectType: r.subject_type ?? null,
    subjectId: r.subject_id ?? null,
    subjectVersion: r.subject_version ?? null,
    summary: r.summary ?? null,
    response: r.response ?? null,
    responseReason: r.response_reason ?? null,
    respondedBy: r.responded_by ?? null,
    respondedAt: r.responded_at ?? null,
    sharedLink: r.shared_link ?? null,
    clientNote: r.client_note ?? null,
    documentIds: r.document_ids ?? [],
    submittedAt: r.submitted_at ?? null,
    confirmedAt: r.confirmed_at ?? null,
    escalatedAt: r.escalated_at ?? null,
    escalationRound: r.escalation_round ?? 0,
    clientFollowUp: r.client_followup ?? null,
    clientFollowUpAt: r.client_followup_at ?? null,
    forClient: !!r.for_client,
});
const actionColumns = (a: Partial<NewActionItem>) => {
    const map: Record<string, unknown> = {};
    if (a.title !== undefined) map.title = a.title.trim();
    if (a.ownerId !== undefined) map.owner_id = a.ownerId;
    if (a.ownerName !== undefined) map.owner_name = a.ownerName;
    if (a.dueDate !== undefined) map.due_date = a.dueDate;
    if (a.status !== undefined) map.status = a.status;
    if (a.source !== undefined) map.source = a.source;
    if (a.logEntryId !== undefined) map.log_entry_id = a.logEntryId;
    if (a.planItemId !== undefined) map.plan_item_id = a.planItemId;
    if (a.riskId !== undefined) map.risk_id = a.riskId;
    if (a.sourceQuote !== undefined) map.source_quote = a.sourceQuote;
    if (a.kind !== undefined) map.kind = a.kind;
    if (a.details !== undefined) map.details = a.details;
    if (a.questions !== undefined) map.questions = a.questions;
    if (a.subjectType !== undefined) map.subject_type = a.subjectType;
    if (a.subjectId !== undefined) map.subject_id = a.subjectId;
    if (a.subjectVersion !== undefined) map.subject_version = a.subjectVersion;
    if (a.summary !== undefined) map.summary = a.summary;
    if (a.confirmedAt !== undefined) map.confirmed_at = a.confirmedAt;
    return map;
};

const denied = (code?: string, message?: string) =>
    code === "42501" || /not_author|pm_only|status_only/.test(message ?? "")
        ? fail(
              "not_allowed",
              /status_only/.test(message ?? "")
                  ? "You can mark it done or reopen it. Ask the PM to change the rest."
                  : "Only the author or the project's PM can change this.",
          )
        : code === "23514" && /owner_not_member/.test(message ?? "")
          ? fail("invalid", "The owner has to be on the project. Add them on the Team page first.")
          : fail("save_failed", GENERIC_ERROR);

export class SupabaseCoordinationRepository implements CoordinationRepository {
    constructor(private readonly db: SupabaseClient) {}

    async entries(projectId: string) {
        const { data } = await this.db
            .from("project_log_entries")
            .select(ENTRY_COLUMNS)
            .eq("project_id", projectId)
            .order("occurred_on", { ascending: false })
            .order("created_at", { ascending: false })
            .limit(1000);
        return ((data ?? []) as unknown as EntryRow[]).map(toEntry);
    }

    async entry(id: string) {
        const { data } = await this.db.from("project_log_entries").select(ENTRY_COLUMNS).eq("id", id).maybeSingle();
        return data ? toEntry(data as unknown as EntryRow) : null;
    }

    async addEntry(companyId: string, createdBy: string, e: NewLogEntry): Promise<Result<{ id: string }>> {
        const { data, error } = await this.db
            .from("project_log_entries")
            .insert({ ...entryColumns(e), project_id: e.projectId, company_id: companyId, created_by: createdBy })
            .select("id")
            .single();
        if (error || !data) return denied(error?.code, error?.message);
        const id = (data as { id: string }).id;
        if (e.links) {
            const linked = await this.setLinks(id, e.links);
            if (!linked.ok) return linked;
        }
        return ok({ id });
    }

    private async setLinks(entryId: string, links: LogEntry["links"]): Promise<Result<null>> {
        await this.db.from("log_entry_links").delete().eq("entry_id", entryId);
        const rows = [
            ...links.planItemIds.map((plan_item_id) => ({ entry_id: entryId, plan_item_id })),
            ...links.riskIds.map((risk_id) => ({ entry_id: entryId, risk_id })),
            ...links.documentIds.map((document_id) => ({ entry_id: entryId, document_id })),
            ...(links.changeRequestIds ?? []).map((change_request_id) => ({ entry_id: entryId, change_request_id })),
        ];
        if (!rows.length) return ok(null);
        const { error } = await this.db.from("log_entry_links").insert(rows);
        return error ? fail("save_failed", "The entry is saved, but its links aren't. Try linking again.") : ok(null);
    }

    async updateEntry(id: string, patch: Partial<NewLogEntry>) {
        const cols = entryColumns(patch);
        if (Object.keys(cols).length) {
            const { data, error } = await this.db.from("project_log_entries").update(cols).eq("id", id).select("id");
            if (error) return denied(error.code, error.message);
            if (!data?.length) return fail("not_allowed", "Only the author or the project's PM can change this.");
        }
        return patch.links ? this.setLinks(id, patch.links) : ok(null);
    }

    async removeEntry(id: string) {
        const { data, error } = await this.db.from("project_log_entries").delete().eq("id", id).select("id");
        if (error) return denied(error.code, error.message);
        return data?.length ? ok(null) : fail("not_allowed", "Only the author or the project's PM can delete this.");
    }

    async actions(projectId: string) {
        const { data } = await this.db
            .from("action_items")
            .select(ACTION_COLUMNS)
            .eq("project_id", projectId)
            .order("created_at", { ascending: false })
            .limit(1000);
        return ((data ?? []) as ActionRow[]).map(toAction);
    }

    async actionsOwnedBy(companyId: string, userId: string) {
        const { data } = await this.db
            .from("action_items")
            .select(`${ACTION_COLUMNS}, projects!inner(name, archived_at, deleted_at)`)
            .eq("company_id", companyId)
            .eq("owner_id", userId)
            .eq("status", "open")
            .is("projects.archived_at", null)
            .is("projects.deleted_at", null)
            .limit(300);
        return ((data ?? []) as unknown as (ActionRow & { projects: { name: string } })[]).map((r) => ({ ...toAction(r), projectName: r.projects.name }));
    }

    async action(id: string) {
        const { data } = await this.db.from("action_items").select(ACTION_COLUMNS).eq("id", id).maybeSingle();
        return data ? toAction(data as ActionRow) : null;
    }

    async addActions(companyId: string, createdBy: string, items: NewActionItem[]): Promise<Result<{ ids: string[] }>> {
        if (!items.length) return ok({ ids: [] });
        const { data, error } = await this.db
            .from("action_items")
            .insert(items.map((a) => ({ ...actionColumns(a), project_id: a.projectId, company_id: companyId, created_by: createdBy })))
            .select("id");
        if (error || !data) return denied(error?.code, error?.message);
        return ok({ ids: (data as { id: string }[]).map((r) => r.id) });
    }

    async updateAction(id: string, patch: Partial<NewActionItem>) {
        const { data, error } = await this.db.from("action_items").update(actionColumns(patch)).eq("id", id).select("id");
        if (error) return denied(error.code, error.message);
        return data?.length ? ok(null) : fail("not_allowed", "Only the owner, its author or the PM can change this action.");
    }

    /** Client actions (owned by client users) on these projects that are still waiting on someone. */
    async clientActions(projectIds: string[]) {
        if (!projectIds.length) return [];
        const { data } = await this.db
            .from("action_items")
            .select(ACTION_COLUMNS)
            .in("project_id", projectIds)
            .eq("for_client", true)
            .in("status", ["open", "waiting"])
            .limit(2000);
        return ((data ?? []) as ActionRow[]).map(toAction);
    }

    /** The PM confirms an upload or Shared elsewhere was received (M14.04). */
    async confirm(id: string, by: string): Promise<Result<null>> {
        const { data, error } = await this.db
            .from("action_items")
            .update({ status: "done", confirmed_at: new Date().toISOString(), confirmed_by: by })
            .eq("id", id)
            .eq("status", "waiting")
            .select("id");
        if (error) return fail("save_failed", GENERIC_ERROR);
        return data?.length ? ok(null) : fail("not_waiting", "This isn't waiting for confirmation any more. Refresh.");
    }

    /** Recent answers to requests (approved, acknowledged, rejected) on these projects, for Needs your attention. */
    async answeredRequests(projectIds: string[], since: string) {
        if (!projectIds.length) return [];
        const { data } = await this.db
            .from("action_items")
            .select(ACTION_COLUMNS)
            .in("project_id", projectIds)
            .not("response", "is", null)
            .gte("responded_at", since)
            .limit(500);
        return ((data ?? []) as ActionRow[]).map(toAction);
    }

    async removeAction(id: string) {
        const { data, error } = await this.db.from("action_items").delete().eq("id", id).select("id");
        if (error) return denied(error.code, error.message);
        return data?.length ? ok(null) : fail("not_allowed", "Only its author or the PM can delete this action.");
    }

    async placements(projectIds: string[]) {
        const out = new Map<string, Placement[]>();
        if (!projectIds.length) return out;
        const { data } = await this.db.from("priority_placements").select("project_id, item_kind, item_id, board_column, rank").in("project_id", projectIds);
        for (const r of (data ?? []) as {
            project_id: string;
            item_kind: Placement["itemKind"];
            item_id: string;
            board_column: Placement["column"];
            rank: number;
        }[])
            (out.get(r.project_id) ?? out.set(r.project_id, []).get(r.project_id)!).push({
                itemKind: r.item_kind,
                itemId: r.item_id,
                column: r.board_column,
                rank: r.rank,
            });
        return out;
    }

    async place(projectId: string, companyId: string, placedBy: string, placements: Placement[]) {
        if (!placements.length) return ok(null);
        const { error } = await this.db.from("priority_placements").upsert(
            placements.map((p) => ({
                project_id: projectId,
                company_id: companyId,
                item_kind: p.itemKind,
                item_id: p.itemId,
                board_column: p.column,
                rank: p.rank,
                placed_by: placedBy,
                placed_at: new Date().toISOString(),
            })),
            { onConflict: "project_id,item_kind,item_id" },
        );
        return error ? fail("not_allowed", "Only the project's PM reorders the board.") : ok(null);
    }

    async unplace(projectId: string, itemKind: "task" | "action", itemId: string) {
        const { error } = await this.db.from("priority_placements").delete().eq("project_id", projectId).eq("item_kind", itemKind).eq("item_id", itemId);
        return error ? fail("not_allowed", "Only the project's PM reorders the board.") : ok(null);
    }

    async dismissed(projectId: string) {
        const { data } = await this.db.from("coordination_dismissals").select("gap_key").eq("project_id", projectId);
        return new Set(((data ?? []) as { gap_key: string }[]).map((r) => r.gap_key));
    }

    async dismiss(projectId: string, companyId: string, key: string, by: string) {
        const { error } = await this.db
            .from("coordination_dismissals")
            .upsert({ project_id: projectId, company_id: companyId, gap_key: key.slice(0, 200), dismissed_by: by }, { onConflict: "project_id,gap_key" });
        return error ? fail("not_allowed", "Only the project's PM can dismiss gaps.") : ok(null);
    }

    async reply(checkInId: string, projectId: string, text: string) {
        const { data, error } = await this.db.rpc("reply_check_in_question", { p_check_in: checkInId, p_project: projectId, p_reply: text });
        const r = data as { ok: boolean; reason?: string; user_id?: string; question?: string } | null;
        if (error || !r) return fail("save_failed", "We couldn't send your reply. Try again.");
        if (!r.ok)
            return fail(
                r.reason ?? "failed",
                r.reason === "not_pm"
                    ? "Only the project's PM can reply."
                    : r.reason === "invalid"
                      ? "Write a reply first."
                      : "We couldn't find that question.",
            );
        return ok({ userId: r.user_id!, question: r.question ?? "" });
    }

    async doneAt(itemIds: string[]) {
        const out = new Map<string, string>();
        if (!itemIds.length) return out;
        const { data } = await this.db.from("plan_items").select("id, progress_updated_at, updated_at").in("id", itemIds).eq("status", "done");
        for (const r of (data ?? []) as { id: string; progress_updated_at: string | null; updated_at: string }[])
            out.set(r.id, r.progress_updated_at ?? r.updated_at);
        return out;
    }
}
