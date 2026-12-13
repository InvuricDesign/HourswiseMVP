import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { DefectRecord, DemoFeedback, DemoRecord, EvidenceRecord, EvidenceRule, SignOffRecord, TestCase, TestRun } from "@/server/domain/quality";
import type { DefectPatch, NewDefect, NewDemo, NewEvidence, PortalDefect, PortalDemo, PortalQualityRepository, QualityRepository } from "@/server/ports";
import { GENERIC_ERROR, type Result, fail, ok } from "@/server/result";

type Row = Record<string, unknown>;

/** Database refusals in plain words. */
const REASONS: Record<string, string> = {
    not_allowed: "Only the PM can do that here.",
    owner_not_member: "Pick an owner who is on the project team.",
    not_found: "We couldn't find that. It may have been removed.",
    read_only: "This project is read only.",
    invalid: "Something isn't right. Check it and try again.",
    unknown_case: "A test case changed while you were running it. Reload and run again.",
};

const failed = (error: { message?: string } | null): Result<never> => {
    const key = Object.keys(REASONS).find((k) => error?.message?.includes(k));
    return fail(key ?? "failed", key ? REASONS[key] : GENERIC_ERROR);
};

type Answer = { ok: boolean; reason?: string } & Record<string, unknown>;
const answer = <T>(data: unknown, error: unknown, pick: (a: Answer) => T): Result<T> => {
    const a = data as Answer | null;
    if (error || !a) return fail("failed", GENERIC_ERROR);
    if (!a.ok) return fail(a.reason ?? "failed", REASONS[a.reason ?? ""] ?? GENERIC_ERROR);
    return ok(pick(a));
};

const s = (v: unknown) => (v as string | null) ?? null;

const toDefect = (r: Row): DefectRecord => ({
    id: r.id as string,
    projectId: r.project_id as string,
    number: r.number as number,
    title: r.title as string,
    steps: s(r.steps),
    expected: s(r.expected),
    actual: s(r.actual),
    severity: r.severity as DefectRecord["severity"],
    status: r.status as DefectRecord["status"],
    statusReason: s(r.status_reason),
    planItemId: s(r.plan_item_id),
    requirementId: s(r.requirement_id),
    ownerId: s(r.owner_id),
    reportedBy: s(r.reported_by),
    fromClient: !!r.from_client,
    origin: r.origin as DefectRecord["origin"],
    demoId: s(r.demo_id),
    signOffId: s(r.sign_off_id),
    testResultId: s(r.test_result_id),
    attachments: Array.isArray(r.attachments) ? (r.attachments as DefectRecord["attachments"]) : [],
    closedAt: s(r.closed_at),
    createdAt: r.created_at as string,
});

const toEvidence = (r: Row): EvidenceRecord => ({
    id: r.id as string,
    planItemId: r.plan_item_id as string,
    kind: r.kind as EvidenceRecord["kind"],
    fileName: s(r.file_name),
    filePath: s(r.file_path),
    link: s(r.link),
    testRunId: s(r.test_run_id),
    demoId: s(r.demo_id),
    note: s(r.note),
    status: r.status as EvidenceRecord["status"],
    reviewComment: s(r.review_comment),
    addedBy: s(r.added_by),
    createdAt: r.created_at as string,
});

const toDemo = (r: Row): DemoRecord => ({
    id: r.id as string,
    projectId: r.project_id as string,
    planItemId: s(r.plan_item_id),
    title: r.title as string,
    link: s(r.link),
    filePath: s(r.file_path),
    fileName: s(r.file_name),
    notes: s(r.notes),
    sharedWith: (r.shared_with as string[]) ?? [],
    sharedAt: s(r.shared_at),
    createdBy: s(r.created_by),
    createdAt: r.created_at as string,
});

const toSignOff = (r: Row): SignOffRecord => ({
    id: r.id as string,
    projectId: r.project_id as string,
    planItemIds: (r.plan_item_ids as string[]) ?? [],
    titles: (r.titles as string[]) ?? [],
    summary: r.summary as string,
    criticalOpen: (r.critical_open as number) ?? 0,
    version: r.version as number,
    status: r.status as SignOffRecord["status"],
    recipients: (r.recipients as string[]) ?? [],
    responseBy: s(r.response_by),
    responseAt: s(r.response_at),
    responseReason: s(r.response_reason),
    sentBy: s(r.sent_by),
    sentAt: r.sent_at as string,
});

/** Quality and testing (Spec D M16) for the team. Row level security and the guards decide who may change what. */
export class SupabaseQualityRepository implements QualityRepository {
    constructor(private readonly db: SupabaseClient) {}

    async evidenceRule(projectId: string): Promise<EvidenceRule> {
        const { data } = await this.db.from("projects").select("evidence_rule").eq("id", projectId).maybeSingle();
        return ((data?.evidence_rule as EvidenceRule | undefined) ?? "deliverables") as EvidenceRule;
    }

    async setEvidenceRule(projectId: string, rule: EvidenceRule) {
        const { data, error } = await this.db.rpc("set_evidence_rule", { p_project: projectId, p_rule: rule });
        return answer(data, error, () => null);
    }

    async defects(projectId: string) {
        const { data } = await this.db.from("defects").select("*").eq("project_id", projectId).order("number", { ascending: false });
        return ((data as Row[] | null) ?? []).map(toDefect);
    }

    async defect(id: string) {
        const { data } = await this.db.from("defects").select("*").eq("id", id).maybeSingle();
        return data ? toDefect(data as Row) : null;
    }

    async addDefect(companyId: string, userId: string, projectId: string, d: NewDefect) {
        const { data, error } = await this.db
            .from("defects")
            .insert({
                project_id: projectId,
                company_id: companyId,
                number: 0,
                title: d.title.trim(),
                steps: d.steps?.trim() || null,
                expected: d.expected?.trim() || null,
                actual: d.actual?.trim() || null,
                severity: d.severity,
                plan_item_id: d.planItemId ?? null,
                requirement_id: d.requirementId ?? null,
                owner_id: d.ownerId ?? null,
                reported_by: userId,
                origin: d.origin,
                demo_id: d.demoId ?? null,
                sign_off_id: d.signOffId ?? null,
                test_result_id: d.testResultId ?? null,
            })
            .select("id, number")
            .single();
        if (error || !data) return failed(error);
        return ok({ id: data.id as string, number: data.number as number });
    }

    async updateDefect(id: string, patch: DefectPatch) {
        const row: Row = {};
        const map: Record<keyof DefectPatch, string> = {
            title: "title",
            steps: "steps",
            expected: "expected",
            actual: "actual",
            severity: "severity",
            status: "status",
            statusReason: "status_reason",
            planItemId: "plan_item_id",
            requirementId: "requirement_id",
            ownerId: "owner_id",
            attachments: "attachments",
        };
        for (const [k, v] of Object.entries(patch)) if (v !== undefined) row[map[k as keyof DefectPatch]] = v;
        const { error } = await this.db.from("defects").update(row).eq("id", id);
        return error ? failed(error) : ok(null);
    }

    async evidence(projectId: string) {
        const { data } = await this.db.from("evidence").select("*").eq("project_id", projectId).order("created_at", { ascending: false });
        return ((data as Row[] | null) ?? []).map(toEvidence);
    }

    async addEvidence(companyId: string, userId: string, projectId: string, e: NewEvidence) {
        const { data, error } = await this.db
            .from("evidence")
            .insert({
                project_id: projectId,
                company_id: companyId,
                plan_item_id: e.planItemId,
                kind: e.kind,
                file_path: e.filePath ?? null,
                file_name: e.fileName ?? null,
                link: e.link ?? null,
                test_run_id: e.testRunId ?? null,
                demo_id: e.demoId ?? null,
                note: e.note?.trim() || null,
                added_by: userId,
            })
            .select("id")
            .single();
        if (error || !data) return failed(error);
        return ok({ id: data.id as string });
    }

    async reviewEvidence(id: string, status: "verified" | "sent_back", comment: string | null) {
        const { error } = await this.db
            .from("evidence")
            .update({ status, review_comment: comment?.trim() || null })
            .eq("id", id);
        return error ? failed(error) : ok(null);
    }

    async removeEvidence(id: string) {
        const { error, count } = await this.db.from("evidence").delete({ count: "exact" }).eq("id", id);
        if (error) return failed(error);
        return count ? ok(null) : fail("not_allowed", "Verified evidence stays. Only the person who added it or the PM can remove it.");
    }

    async cases(projectId: string) {
        const { data } = await this.db.from("test_cases").select("*").eq("project_id", projectId).order("sort_order").order("created_at");
        return ((data as Row[] | null) ?? []).map((r): TestCase => ({
            id: r.id as string,
            planItemId: r.plan_item_id as string,
            title: r.title as string,
            steps: s(r.steps),
            expected: s(r.expected),
            requirementId: s(r.requirement_id),
            origin: r.origin as TestCase["origin"],
            sortOrder: r.sort_order as number,
        }));
    }

    async addCases(
        companyId: string,
        userId: string,
        projectId: string,
        cases: { planItemId: string; title: string; steps: string | null; expected: string | null; requirementId: string | null; origin: "manual" | "ai" }[],
    ) {
        if (!cases.length) return ok(null);
        const { data: last } = await this.db
            .from("test_cases")
            .select("sort_order")
            .eq("plan_item_id", cases[0].planItemId)
            .order("sort_order", { ascending: false })
            .limit(1)
            .maybeSingle();
        const start = ((last?.sort_order as number | undefined) ?? 0) + 1;
        const { error } = await this.db.from("test_cases").insert(
            cases.map((c, i) => ({
                project_id: projectId,
                company_id: companyId,
                plan_item_id: c.planItemId,
                title: c.title.trim(),
                steps: c.steps?.trim() || null,
                expected: c.expected?.trim() || null,
                requirement_id: c.requirementId,
                origin: c.origin,
                sort_order: start + i,
                created_by: userId,
            })),
        );
        return error ? failed(error) : ok(null);
    }

    async updateCase(id: string, patch: { title?: string; steps?: string | null; expected?: string | null; requirementId?: string | null }) {
        const row: Row = {};
        if (patch.title !== undefined) row.title = patch.title.trim();
        if (patch.steps !== undefined) row.steps = patch.steps?.trim() || null;
        if (patch.expected !== undefined) row.expected = patch.expected?.trim() || null;
        if (patch.requirementId !== undefined) row.requirement_id = patch.requirementId;
        const { data, error } = await this.db.from("test_cases").update(row).eq("id", id).select("id");
        if (error) return failed(error);
        return data?.length ? ok(null) : fail("not_allowed", "You can't change this test case. Ask the project's PM.");
    }

    async removeCase(id: string) {
        const { error } = await this.db.from("test_cases").delete().eq("id", id);
        return error ? failed(error) : ok(null);
    }

    async runs(projectId: string) {
        const [{ data: runs }, { data: results }] = await Promise.all([
            this.db.from("test_runs").select("*").eq("project_id", projectId).order("created_at", { ascending: false }),
            this.db.from("test_results").select("*").eq("project_id", projectId),
        ]);
        const byRun = new Map<string, TestRun["results"]>();
        for (const r of (results as Row[] | null) ?? []) {
            const list = byRun.get(r.run_id as string) ?? [];
            list.push({
                id: r.id as string,
                caseId: s(r.case_id),
                title: r.title as string,
                result: r.result as "pass",
                note: s(r.note),
                defectId: s(r.defect_id),
            });
            byRun.set(r.run_id as string, list);
        }
        return ((runs as Row[] | null) ?? []).map((r): TestRun => ({
            id: r.id as string,
            planItemId: r.plan_item_id as string,
            runBy: s(r.run_by),
            passed: r.passed as number,
            failed: r.failed as number,
            blocked: r.blocked as number,
            createdAt: r.created_at as string,
            results: byRun.get(r.id as string) ?? [],
        }));
    }

    async recordRun(planItemId: string, results: { caseId: string; result: "pass" | "fail" | "blocked"; note: string | null }[]) {
        const { data, error } = await this.db.rpc("record_test_run", { p_item: planItemId, p_results: results });
        if (error) return failed(error);
        return answer(data, null, (a) => ({ id: a.id as string }));
    }

    async linkResultDefect(resultId: string, defectId: string) {
        const { error } = await this.db.from("test_results").update({ defect_id: defectId }).eq("id", resultId);
        return error ? failed(error) : ok(null);
    }

    async demos(projectId: string) {
        const { data } = await this.db.from("demos").select("*").eq("project_id", projectId).order("created_at", { ascending: false });
        return ((data as Row[] | null) ?? []).map(toDemo);
    }

    async feedback(projectId: string) {
        const { data } = await this.db.from("demo_feedback").select("*").eq("project_id", projectId).order("created_at");
        const rows = (data as Row[] | null) ?? [];
        const ids = [...new Set(rows.map((r) => r.author_id as string).filter(Boolean))];
        const { data: people } = ids.length ? await this.db.from("profiles").select("id, full_name, email").in("id", ids) : { data: [] };
        const names = new Map(
            ((people as Row[] | null) ?? []).map((p) => [p.id as string, ((p.full_name as string | null) || (p.email as string)) ?? "Client"]),
        );
        return rows.map((r): DemoFeedback => ({
            id: r.id as string,
            demoId: r.demo_id as string,
            authorId: s(r.author_id),
            authorName: names.get(r.author_id as string) ?? "Client",
            body: r.body as string,
            outcome: (r.outcome as DemoFeedback["outcome"]) ?? null,
            outcomeId: s(r.outcome_id),
            createdAt: r.created_at as string,
        }));
    }

    async addDemo(companyId: string, userId: string, projectId: string, d: NewDemo) {
        const { data, error } = await this.db
            .from("demos")
            .insert({
                project_id: projectId,
                company_id: companyId,
                plan_item_id: d.planItemId,
                title: d.title.trim(),
                link: d.link,
                file_path: d.filePath,
                file_name: d.fileName,
                notes: d.notes?.trim() || null,
                shared_with: d.sharedWith,
                shared_at: d.sharedWith.length ? new Date().toISOString() : null,
                created_by: userId,
            })
            .select("id")
            .single();
        if (error || !data) return failed(error);
        return ok({ id: data.id as string });
    }

    async shareDemo(id: string, sharedWith: string[]) {
        const { error } = await this.db.from("demos").update({ shared_with: sharedWith, shared_at: new Date().toISOString() }).eq("id", id);
        return error ? failed(error) : ok(null);
    }

    async removeDemo(id: string) {
        const { error } = await this.db.from("demos").delete().eq("id", id);
        return error ? failed(error) : ok(null);
    }

    async setFeedbackOutcome(id: string, userId: string, outcome: "noted" | "defect" | "change_request", outcomeId: string | null) {
        const { error } = await this.db
            .from("demo_feedback")
            .update({ outcome, outcome_id: outcomeId, outcome_by: userId, outcome_at: new Date().toISOString() })
            .eq("id", id);
        return error ? failed(error) : ok(null);
    }

    async signOffs(projectId: string) {
        const { data } = await this.db.from("sign_offs").select("*").eq("project_id", projectId).order("sent_at", { ascending: false });
        return ((data as Row[] | null) ?? []).map(toSignOff);
    }

    async addSignOff(
        companyId: string,
        userId: string,
        projectId: string,
        so: { planItemIds: string[]; titles: string[]; summary: string; criticalOpen: number; recipients: string[] },
    ) {
        const { data, error } = await this.db
            .from("sign_offs")
            .insert({
                project_id: projectId,
                company_id: companyId,
                plan_item_ids: so.planItemIds,
                titles: so.titles,
                summary: so.summary,
                critical_open: so.criticalOpen,
                recipients: so.recipients,
                sent_by: userId,
            })
            .select("id, version")
            .single();
        if (error || !data) return failed(error);
        return ok({ id: data.id as string, version: data.version as number });
    }
}

/** The client side of quality: demos shared with them, their feedback and the defects their organisation reported. */
export class SupabasePortalQualityRepository implements PortalQualityRepository {
    constructor(private readonly db: SupabaseClient) {}

    async demos(projectId: string, as?: string | null) {
        const { data } = await this.db.rpc("portal_demos", { p_project: projectId, p_as: as ?? null });
        return (data as PortalDemo[] | null) ?? [];
    }

    async demoFile(_projectId: string, demoId: string) {
        const { data } = await this.db.rpc("portal_demo_file", { p_demo: demoId });
        return (data as { path: string; fileName: string } | null) ?? null;
    }

    async feedback(demoId: string, body: string) {
        const { data, error } = await this.db.rpc("portal_demo_feedback", { p_demo: demoId, p_body: body });
        return answer(data, error, () => null);
    }

    async reportDefect(
        projectId: string,
        d: {
            title: string;
            steps: string | null;
            expected: string | null;
            actual: string | null;
            severity: string;
            demoId: string | null;
            signOffId: string | null;
        },
    ) {
        const { data, error } = await this.db.rpc("portal_report_defect", {
            p_project: projectId,
            p_title: d.title,
            p_steps: d.steps,
            p_expected: d.expected,
            p_actual: d.actual,
            p_severity: d.severity,
            p_demo: d.demoId,
            p_sign_off: d.signOffId,
        });
        return answer(data, error, (a) => ({ id: a.id as string, number: a.number as number }));
    }

    async defects(projectId: string, as?: string | null) {
        const { data } = await this.db.rpc("portal_defects", { p_project: projectId, p_as: as ?? null });
        return (data as PortalDefect[] | null) ?? [];
    }
}
