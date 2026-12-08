import {
    type Baseline,
    type BaselineKind,
    type BaselineRecord,
    type PlanDependency,
    type PlanItem,
    type PlanSnapshot,
    normaliseItem,
} from "@/server/domain/plan";
import type { BaselineSummary, NewPlanItem, OwnerChoice, PlanDraft, PlanRepository, PlanRequirement } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";

/**
 * PlanRepository kept in memory: for the service tests and the AI check, which run without a database.
 * It mirrors the database's rules that matter to the services: owners must be on the team, a milestone
 * is one day, baselines are numbered and an Apply now needs its record.
 */
export class MemoryPlanRepository implements PlanRepository {
    items: PlanItem[] = [];
    deps: PlanDependency[] = [];
    draft: PlanDraft | null = null;
    saved: Baseline[] = [];
    owners: OwnerChoice[] = [];
    reqs: PlanRequirement[] = [];
    private n = 0;

    async load(): Promise<PlanSnapshot> {
        return {
            items: this.items.map((i) => ({ ...i, checklist: [...i.checklist], requirementIds: [...i.requirementIds] })),
            dependencies: this.deps.map((d) => ({ ...d })),
        };
    }

    private fix(i: PlanItem): PlanItem {
        return i.type === "milestone" && i.startDate ? { ...i, endDate: i.startDate } : i;
    }

    async addItems(_p: string, _c: string, items: (Partial<NewPlanItem> & Pick<NewPlanItem, "type" | "title"> & { key?: string })[]) {
        const ids = new Map<string, string>();
        for (const it of [...items.filter((i) => i.type === "phase"), ...items.filter((i) => i.type !== "phase")]) {
            const id = `i${++this.n}`;
            const { key, ...rest } = it;
            if (rest.ownerId && !this.owners.some((o) => o.userId === rest.ownerId)) return fail("not_member", "Pick someone on the project team.");
            this.items.push(this.fix(normaliseItem({ ...rest, id, parentId: rest.parentId ? (ids.get(rest.parentId) ?? rest.parentId) : null })));
            if (key) ids.set(key, id);
        }
        return ok(ids);
    }

    async updateItem(id: string, patch: Partial<NewPlanItem>): Promise<Result<null>> {
        if (patch.ownerId && !this.owners.some((o) => o.userId === patch.ownerId))
            return fail("not_member", "Pick someone on the project team, or invite them to the project first.");
        this.items = this.items.map((i) => (i.id === id ? this.fix({ ...i, ...patch }) : i));
        return ok(null);
    }

    async updateDates(changes: { id: string; startDate: string; endDate: string }[]) {
        const m = new Map(changes.map((c) => [c.id, c]));
        this.items = this.items.map((i) => (m.has(i.id) ? this.fix({ ...i, ...m.get(i.id)! }) : i));
        return ok(null);
    }

    async moveItems(changes: { id: string; parentId: string | null; sortOrder: number }[]) {
        const m = new Map(changes.map((c) => [c.id, c]));
        this.items = this.items.map((i) => (m.has(i.id) ? { ...i, parentId: m.get(i.id)!.parentId, sortOrder: m.get(i.id)!.sortOrder } : i));
        return ok(null);
    }

    async deleteItems(ids: string[]) {
        const gone = new Set(ids);
        this.items.forEach((i) => i.parentId && gone.has(i.parentId) && gone.add(i.id));
        this.items = this.items.filter((i) => !gone.has(i.id));
        this.deps = this.deps.filter((d) => !gone.has(d.predecessorId) && !gone.has(d.successorId));
        return ok(null);
    }

    async clear() {
        this.items = [];
        this.deps = [];
        return ok(null);
    }

    async addDependency(_p: string, _c: string, predecessorId: string, successorId: string, lagDays = 0) {
        this.deps = this.deps.filter((d) => !(d.predecessorId === predecessorId && d.successorId === successorId));
        this.deps.push({ id: `${predecessorId}:${successorId}`, predecessorId, successorId, lagDays });
        return ok(null);
    }

    async setLag(p: string, s: string, lagDays: number) {
        this.deps = this.deps.map((d) => (d.predecessorId === p && d.successorId === s ? { ...d, lagDays } : d));
        return ok(null);
    }

    async removeDependency(p: string, s: string) {
        this.deps = this.deps.filter((d) => !(d.predecessorId === p && d.successorId === s));
        return ok(null);
    }

    async setRequirementLinks(_p: string, _c: string, itemId: string, requirementIds: string[]) {
        this.items = this.items.map((i) => (i.id === itemId ? { ...i, requirementIds: [...requirementIds] } : i));
        return ok(null);
    }

    async loadMany(projectIds: string[]) {
        const plan = { items: this.items.filter((i) => i.review === null), dependencies: [...this.deps] };
        return new Map(projectIds.map((id) => [id, plan]));
    }

    async latestBaselines(projectIds: string[]) {
        const last = this.saved.at(-1);
        return new Map(last ? projectIds.map((id) => [id, last.snapshot]) : []);
    }

    async latestBaseline() {
        return this.saved.at(-1) ?? null;
    }

    async baselines(): Promise<BaselineSummary[]> {
        return [...this.saved].reverse().map(({ snapshot: _s, ...rest }) => rest);
    }

    async baseline(_p: string, version: number) {
        return this.saved.find((b) => b.version === version) ?? null;
    }

    async saveBaseline(_p: string, kind: BaselineKind, snapshot: PlanSnapshot, record: Partial<BaselineRecord> = {}) {
        if (kind !== "approval" && !this.saved.length) return fail("no_baseline", "Approve the plan first.");
        if (kind === "apply_now" && (!record.reason || !record.agreedHow || !record.agreedOn || !(record.agreedByUser || record.agreedByName)))
            return fail("record_incomplete", "Fill in why, who agreed, how and when.");
        const version = this.saved.length + 1;
        this.saved.push({
            version,
            approvedAt: new Date().toISOString(),
            approvedByName: "PM",
            kind,
            record: { reason: null, agreedByUser: null, agreedByName: null, agreedHow: null, agreedOn: null, attachmentPath: null, changes: [], ...record },
            clientResponse: null,
            snapshot: JSON.parse(JSON.stringify(snapshot)),
        });
        return ok({ version });
    }

    async findDraft() {
        return this.draft ? { ...this.draft, decisions: { ...this.draft.decisions }, assumptionStates: { ...this.draft.assumptionStates } } : null;
    }

    async saveDraft(_p: string, _c: string, _u: string, draft: Omit<PlanDraft, "createdAt" | "assumptionStates" | "decisions">) {
        this.draft = { ...draft, createdAt: new Date().toISOString(), assumptionStates: {}, decisions: {} };
        return ok(null);
    }

    async updateDraft(_p: string, patch: Partial<Pick<PlanDraft, "assumptionStates" | "decisions">>) {
        if (this.draft) this.draft = { ...this.draft, ...patch };
        return ok(null);
    }

    async deleteDraft() {
        this.draft = null;
        return ok(null);
    }

    async ownerChoices() {
        return this.owners;
    }

    editable = true;
    approver = true;
    async canEdit() {
        return this.editable;
    }
    async canApprove() {
        return this.approver;
    }

    async assignedTo(userId: string) {
        return this.items
            .filter((i) => i.ownerId === userId && i.review === null && i.status !== "done" && i.status !== "cancelled")
            .map((i) => ({
                id: i.id,
                projectId: "p1",
                projectName: "Project",
                type: i.type,
                title: i.title,
                startDate: i.startDate,
                endDate: i.endDate,
                status: i.status,
                priority: i.priority,
            }));
    }

    async requirements() {
        return this.reqs;
    }
}
