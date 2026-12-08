/**
 * Spec B, M07 Planning and Baseline: the plan service's acceptance criteria, run on an in-memory
 * plan store with a stand-in AI. The database side is checked in supabase/checks/20261210090000_planning_and_baseline.sql.
 */
import { MemoryPlanRepository } from "../adapters/memory/plan-repository";
import type { CompanyRecord } from "../domain/company";
import type { SummaryPartView } from "../domain/documents";
import type { ProjectRecord } from "../domain/project";
import type { AuthUser } from "../domain/user";
import { ok } from "../result";
import { type BaselineDecision, PlanService } from "./plan-service";

const assert = (c: boolean, m: string) => {
    if (!c) {
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};

const PM = "11111111-1111-4111-8111-111111111111";
const PRIYA = "22222222-2222-4222-8222-222222222222";
const user: AuthUser = { id: PM, email: "pm@acme.test", fullName: "Ankit", emailVerified: true };
const company = { id: "c1", name: "Acme", role: "admin", settings: {} } as unknown as CompanyRecord;
const ctx = { user, company };
const project = (over: Partial<ProjectRecord> = {}) =>
    ({
        id: "p1",
        companyId: "c1",
        name: "Patient Booking",
        kind: "client",
        clientName: "Northwind",
        status: "active",
        startDate: "2027-01-05",
        endDate: "2027-04-30",
        planChanges: null,
        ...over,
    }) as ProjectRecord;

type Setup = { aiPlan?: unknown; aiOk?: boolean; summary?: SummaryPartView[]; notProject?: boolean; proj?: Partial<ProjectRecord> };
function setup(opts: Setup = {}) {
    const repo = new MemoryPlanRepository();
    repo.owners = [
        { userId: PM, name: "Ankit", email: "pm@acme.test", role: "pm" },
        { userId: PRIYA, name: "Priya", email: "priya@acme.test", role: "member" },
    ];
    const calls = {
        ai: 0,
        notified: [] as { type: string; recipients: string[] }[],
        summaryFor: [] as (readonly string[] | null)[],
        prompts: [] as string[],
        decisions: [] as { changes: string[]; reason: string; version: number }[],
    };
    let proj = project(opts.proj);
    const projects = {
        findById: async () => proj,
        setStatus: async (_id: string, status: ProjectRecord["status"]) => {
            proj = { ...proj, status };
            return ok(null);
        },
    };
    const sources = {
        summaryFor: async (_p: string, ids: readonly string[] | null) => {
            calls.summaryFor.push(ids);
            return {
                parts: opts.summary ?? [],
                documents: [{ id: "d1", title: "SOW.docx", outcome: opts.notProject ? "not_project" : "read" }],
                chosenNotProject: Boolean(opts.notProject),
                readings: [],
            };
        },
    };
    const ai = {
        status: async () =>
            opts.aiOk === false
                ? { available: false, reason: "disabled", message: "AI is switched off for this workspace. You can continue manually." }
                : { available: true },
        askJSON: async (_c: unknown, req: { prompt: string; documents?: unknown[] }) => {
            calls.ai++;
            calls.prompts.push(req.prompt);
            if (req.documents?.length) throw new Error("a document was sent to AI again");
            return { ok: true, data: opts.aiPlan, model: "m" };
        },
    };
    const history = { recordEvent: async () => undefined, recordPatch: async () => undefined };
    const notifications = { notify: async (_s: unknown, e: { type: string; recipients: string[] }) => calls.notified.push(e) };
    const audience = { audience: async () => ["client-paul"] };
    const decisions = {
        recordAppliedChange: async (_c: unknown, _p: string, d: { changes: string[]; reason: string; version: number }) => void calls.decisions.push(d),
    };
    const raised: { ops: unknown[]; lines: string[] }[] = [];
    const capture = {
        captureFromPlan: async (_c: unknown, _p: unknown, ops: unknown[], lines: string[]) => (
            raised.push({ ops, lines }),
            { ok: true as const, data: { id: "cr1", number: 4 } }
        ),
    };
    const service = new PlanService(
        repo,
        projects as never,
        sources as never,
        ai as never,
        history as never,
        notifications,
        audience,
        decisions,
        capture as never,
    );
    return { repo, service, calls, raised };
}

const apply: BaselineDecision = {
    kind: "apply_now",
    reason: "Client asked to move the launch",
    agreedByUser: null,
    agreedByName: "Paul",
    agreedHow: "email",
    agreedOn: "2027-01-10",
    attachmentPath: null,
};

(async () => {
    /* ------------------------- M07.01 Manual plan ------------------------- */
    {
        const { repo, service } = setup();
        const phase = await service.addItem(ctx, "p1", {
            type: "phase",
            parentId: null,
            title: "Build",
            description: null,
            ownerId: null,
            startDate: null,
            endDate: null,
            status: "not_started",
            priority: "normal",
            effortHours: null,
            checklist: [],
            requirementIds: [],
        });
        const phaseId = phase.ok ? phase.data.id! : "";
        let after: string | null = null;
        for (let n = 1; n <= 10; n++) {
            const r = await service.addItem(ctx, "p1", {
                type: "task",
                parentId: phaseId,
                title: `Task ${n}`,
                description: null,
                ownerId: null,
                startDate: null,
                endDate: null,
                status: "not_started",
                priority: "normal",
                effortHours: null,
                checklist: [],
                requirementIds: [],
                afterId: after,
            });
            after = r.ok ? (r.data.id ?? null) : null;
        }
        const tasks = repo.items.filter((i) => i.parentId === phaseId).sort((a, b) => a.sortOrder - b.sortOrder);
        assert(
            tasks.length === 10 && tasks.map((t) => t.title).join() === Array.from({ length: 10 }, (_, n) => `Task ${n + 1}`).join(),
            "typing 10 tasks with Enter makes 10 tasks in the current phase, in typing order",
        );
        assert(
            tasks.every((t) => !t.clientVisible) && repo.items.find((i) => i.id === phaseId)!.clientVisible,
            "tasks are internal by default; phases client visible",
        );
        assert(tasks[1].startDate! > tasks[0].endDate!, "each new task starts after the one before it");

        const other = await service.addItem(ctx, "p1", {
            type: "phase",
            parentId: null,
            title: "Test",
            description: null,
            ownerId: null,
            startDate: null,
            endDate: null,
            status: "not_started",
            priority: "normal",
            effortHours: null,
            checklist: [],
            requirementIds: [],
        });
        const otherId = other.ok ? other.data.id! : "";
        const t3 = tasks[2];
        const moved = await service.moveItem(ctx, "p1", t3.id, { parentId: otherId, index: 0 });
        const t3After = repo.items.find((i) => i.id === t3.id)!;
        assert(
            moved.ok && t3After.parentId === otherId && t3After.startDate === t3.startDate && t3After.endDate === t3.endDate,
            "a task dragged to another phase belongs to it and keeps its dates",
        );

        const reorder = await service.moveItem(ctx, "p1", tasks[9].id, { parentId: phaseId, index: 0 });
        const first = repo.items.filter((i) => i.parentId === phaseId).sort((a, b) => a.sortOrder - b.sortOrder)[0];
        assert(reorder.ok && first.id === tasks[9].id, "reordering within a phase");

        const backwards = await service.updateItem(ctx, "p1", tasks[0].id, { endDate: "2027-01-01" });
        assert(
            !backwards.ok &&
                backwards.error.fieldErrors?.endDate === "The end date is before the start date." &&
                repo.items.find((i) => i.id === tasks[0].id)!.endDate === tasks[0].endDate,
            "end before start: a field message, and the item keeps its dates",
        );

        const asks = await service.deleteItem(ctx, "p1", phaseId);
        assert(!asks.ok && asks.error.code === "has_items", "deleting a phase with items asks to move or delete them");
        const movedOut = await service.deleteItem(ctx, "p1", phaseId, { moveTo: otherId });
        assert(
            movedOut.ok && repo.items.filter((i) => i.parentId === otherId).length === 10 && !repo.items.some((i) => i.id === phaseId),
            "Move them: the items go to the other phase, the phase is deleted",
        );
    }

    /* ------------------------- M07.06 Owners ------------------------- */
    {
        const { repo, service, calls } = setup();
        const ph = await service.addItem(ctx, "p1", {
            type: "phase",
            parentId: null,
            title: "Design",
            description: null,
            ownerId: null,
            startDate: null,
            endDate: null,
            status: "not_started",
            priority: "normal",
            effortHours: null,
            checklist: [],
            requirementIds: [],
        });
        const t = await service.addItem(ctx, "p1", {
            type: "task",
            parentId: ph.ok ? ph.data.id! : "",
            title: "Wireframes",
            description: null,
            ownerId: null,
            startDate: null,
            endDate: null,
            status: "not_started",
            priority: "normal",
            effortHours: null,
            checklist: [],
            requirementIds: [],
        });
        const id = t.ok ? t.data.id! : "";
        await service.updateItem(ctx, "p1", id, { ownerId: PRIYA });
        assert(
            repo.items.find((i) => i.id === id)!.ownerId === PRIYA && calls.notified.some((n) => n.type === "plan_assigned" && n.recipients[0] === PRIYA),
            "a task assigned to Priya is hers and she is notified",
        );
        assert(
            (await service.assignedTo(PRIYA, "c1")).some((i) => i.title === "Wireframes"),
            "Priya sees it in My work",
        );
        const outsider = await service.updateItem(ctx, "p1", id, { ownerId: "33333333-3333-4333-8333-333333333333" });
        assert(!outsider.ok && outsider.error.code === "not_member", "owners are project members only");
    }

    /* ------------------------- M07.02 Dependencies ------------------------- */
    {
        const { repo, service } = setup();
        const ph = await service.addItem(ctx, "p1", {
            type: "phase",
            parentId: null,
            title: "Build",
            description: null,
            ownerId: null,
            startDate: null,
            endDate: null,
            status: "not_started",
            priority: "normal",
            effortHours: null,
            checklist: [],
            requirementIds: [],
        });
        const base = {
            parentId: ph.ok ? ph.data.id! : "",
            description: null,
            ownerId: null,
            status: "not_started" as const,
            priority: "normal" as const,
            effortHours: null,
            checklist: [],
            requirementIds: [],
        };
        const a = await service.addItem(ctx, "p1", { ...base, type: "task", title: "Design", startDate: "2027-01-05", endDate: "2027-01-08" });
        const b = await service.addItem(ctx, "p1", { ...base, type: "task", title: "Build", startDate: "2027-01-11", endDate: "2027-01-15" });
        const A = a.ok ? a.data.id! : "";
        const B = b.ok ? b.data.id! : "";
        await service.addDependency(ctx, "p1", A, B);
        const loop = await service.addDependency(ctx, "p1", B, A);
        assert(
            !loop.ok && loop.error.message === "This would make Build wait for itself.",
            `a loop is refused in plain words: ${!loop.ok && loop.error.message}`,
        );
        const r = await service.updateItem(ctx, "p1", A, { endDate: "2027-01-12" });
        assert(
            r.ok && r.data.saved && r.data.flagged === 1 && repo.items.find((i) => i.id === B)!.startDate === "2027-01-11",
            "moving A past B's start flags B; B is not moved automatically",
        );
        const shifted = await service.shiftDependents(ctx, "p1", A);
        assert(shifted.ok && repo.items.find((i) => i.id === B)!.startDate === "2027-01-13", "Shift dependents moves B in one click");
    }

    /* ------------------------- M07.07 Approve and change control ------------------------- */
    {
        const { repo, service, calls, raised } = setup();
        const ph = await service.addItem(ctx, "p1", {
            type: "phase",
            parentId: null,
            title: "Launch",
            description: null,
            ownerId: null,
            startDate: null,
            endDate: null,
            status: "not_started",
            priority: "normal",
            effortHours: null,
            checklist: [],
            requirementIds: [],
        });
        const parentId = ph.ok ? ph.data.id! : "";
        for (let n = 1; n <= 5; n++)
            await service.addItem(ctx, "p1", {
                type: "task",
                parentId,
                title: `Task ${n}`,
                description: null,
                ownerId: null,
                startDate: null,
                endDate: null,
                status: "not_started",
                priority: "normal",
                effortHours: null,
                checklist: [],
                requirementIds: [],
            });
        const ms = await service.addItem(ctx, "p1", {
            type: "milestone",
            parentId,
            title: "Go live",
            description: null,
            ownerId: null,
            startDate: "2027-04-20",
            endDate: null,
            status: "not_started",
            priority: "normal",
            effortHours: null,
            checklist: [],
            requirementIds: [],
        });
        const msId = ms.ok ? ms.data.id! : "";
        const approved = await service.approve(ctx, "p1");
        assert(approved.ok && approved.data.version === 1, "5 tasks without owners: baseline v1 is saved");
        const out = await service.outstanding("p1", {});
        assert(Boolean(out?.items.some((o) => o.code === "no_owner" && o.itemIds.length === 5)), "the 5 appear as outstanding planning items for the overview");

        const free = await service.updateItem(ctx, "p1", repo.items.find((i) => i.title === "Task 1")!.id, { status: "in_progress", ownerId: PRIYA });
        assert(free.ok && free.data.saved, "status and owner changes after approval are free edits");

        const asked = await service.updateItem(ctx, "p1", msId, { startDate: "2027-04-27" });
        assert(
            asked.ok &&
                !asked.data.saved &&
                "changes" in asked.data &&
                asked.data.changes.some((c: string) => c.startsWith("Milestone Go live: +5")) &&
                repo.items.find((i) => i.id === msId)!.startDate === "2027-04-20",
            "dragging a milestone 5 days later asks first and saves nothing",
        );
        const cr = await service.updateItem(ctx, "p1", msId, { startDate: "2027-04-27" }, { kind: "change_request" });
        assert(
            cr.ok &&
                !cr.data.saved &&
                "changeRequestId" in cr.data &&
                cr.data.number === 4 &&
                JSON.stringify(raised[0]?.ops) === JSON.stringify([{ op: "move", itemId: msId, startDate: "2027-04-27", endDate: "2027-04-27" }]) &&
                repo.items.find((i) => i.id === msId)!.startDate === "2027-04-20",
            "M11.01 AC: Raise a change request from a dragged milestone fills in the milestone and its new date, and saves nothing",
        );
        const applied = await service.updateItem(ctx, "p1", msId, { startDate: "2027-04-27" }, apply);
        const v2 = repo.saved[1];
        assert(
            applied.ok &&
                applied.data.saved &&
                applied.data.version === 2 &&
                v2.kind === "apply_now" &&
                v2.record.agreedByName === "Paul" &&
                v2.record.changes.length > 0,
            "Apply now saves baseline v2 with what, why, who, how and when",
        );
        assert(repo.saved[0].snapshot.items.find((i) => i.id === msId)!.startDate === "2027-04-20", "v1 is kept");
        assert(
            calls.decisions.length === 1 && calls.decisions[0].version === 2 && calls.decisions[0].reason === "Client asked to move the launch",
            "Spec C M09.01: Apply now also records a Decision in the log",
        );
        assert(
            calls.notified.some((n) => n.type === "plan_changed" && n.recipients.includes("client-paul")),
            "client users on the project are informed",
        );

        const strict = setup({ proj: { planChanges: "change_request" } });
        await strict.service.addItem(ctx, "p1", {
            type: "phase",
            parentId: null,
            title: "A",
            description: null,
            ownerId: null,
            startDate: null,
            endDate: null,
            status: "not_started",
            priority: "normal",
            effortHours: null,
            checklist: [],
            requirementIds: [],
        });
        const sph = strict.repo.items[0].id;
        await strict.service.addItem(ctx, "p1", {
            type: "milestone",
            parentId: sph,
            title: "M",
            description: null,
            ownerId: null,
            startDate: "2027-02-01",
            endDate: null,
            status: "not_started",
            priority: "normal",
            effortHours: null,
            checklist: [],
            requirementIds: [],
        });
        await strict.service.approve(ctx, "p1");
        const blocked = await strict.service.updateItem(ctx, "p1", strict.repo.items[1].id, { startDate: "2027-02-08" }, apply);
        assert(!blocked.ok && blocked.error.code === "change_request_only", "with Always through a change request, Apply now is refused");

        repo.approver = false;
        const editor = await service.updateItem(ctx, "p1", msId, { startDate: "2027-05-04" }, apply);
        assert(
            !editor.ok && editor.error.code === "needs_pm" && repo.items.find((i) => i.id === msId)!.startDate === "2027-04-27",
            "a Team Member allowed to edit can't change the agreed plan; nothing is saved",
        );
        const editorFree = await service.updateItem(ctx, "p1", repo.items.find((i) => i.title === "Task 2")!.id, { status: "in_progress" });
        assert(editorFree.ok && editorFree.data.saved, "a Team Member allowed to edit makes free edits");
        repo.approver = true;

        const cmp = await service.compare("p1", 1, 2, {});
        assert(
            cmp.ok && cmp.data.moved.length === 1 && cmp.data.moved[0].id === msId && cmp.data.moved[0].endDays === 5 && cmp.data.endDays === 5,
            "comparing v1 and v2 shows exactly that milestone, +5 working days, and the end date effect",
        );
    }
    {
        const { service } = setup();
        await service.addItem(ctx, "p1", {
            type: "phase",
            parentId: null,
            title: "Empty",
            description: null,
            ownerId: null,
            startDate: null,
            endDate: null,
            status: "not_started",
            priority: "normal",
            effortHours: null,
            checklist: [],
            requirementIds: [],
        });
        const r = await service.approve(ctx, "p1");
        assert(!r.ok && r.error.code === "not_ready", "a phase with no items blocks approval");
    }

    /* ------------------------- M07.05 AI draft and review ------------------------- */
    const aiPlan = {
        phases: [
            {
                title: "Discovery",
                items: [
                    { key: "d1", type: "task", title: "Kickoff", basis: "suggested", start: 0, duration: 2, dependsOn: [] },
                    {
                        key: "d2",
                        type: "milestone",
                        title: "Scope signed",
                        basis: "document",
                        source: "R01",
                        start: 2,
                        duration: 0,
                        dependsOn: ["d1"],
                        assumptionRefs: [0],
                    },
                ],
            },
            {
                title: "Build",
                items: [
                    {
                        key: "b1",
                        type: "task",
                        title: "Booking flow",
                        basis: "document",
                        source: "R02 booking",
                        start: 3,
                        duration: 10,
                        ownerRole: "Developer",
                        dependsOn: ["d2"],
                    },
                    { key: "b2", type: "deliverable", title: "Web app", basis: "document", source: "R02", start: 13, duration: 1, dependsOn: ["b1"] },
                ],
            },
            {
                title: "Launch",
                items: [
                    {
                        key: "l1",
                        type: "milestone",
                        title: "Go live",
                        basis: "document",
                        source: "Go live 30 April",
                        start: 200,
                        duration: 0,
                        dependsOn: ["b2"],
                    },
                ],
            },
        ],
        assumptions: ["Client review takes 5 working days."],
    };
    const summary: SummaryPartView[] = [
        {
            part: "scope",
            value: { kind: "text", text: "A booking web app for 14 clinics.", source: "SOW.docx, section 1" },
            checkedByPm: false,
            conflict: null,
        },
    ];
    {
        const { repo, service, calls } = setup({ aiPlan, summary });
        repo.reqs = [
            { id: "44444444-4444-4444-8444-444444444444", code: "R01", statement: "Scope sign off" },
            { id: "55555555-5555-4555-8555-555555555555", code: "R02", statement: "Online booking" },
        ];
        const r = await service.draft(ctx, "p1", { documentIds: ["d1"], startDate: "2027-01-05", detail: "tasks", mode: "add" });
        const pending = repo.items.filter((i) => i.review === "pending");
        assert(
            r.ok && calls.ai === 1 && calls.summaryFor[0]?.join() === "d1",
            "the draft uses the project summary of the chosen documents; no document is read again",
        );
        assert(
            pending.filter((i) => i.type !== "phase").every((i) => i.basis === "document" || i.basis === "suggested"),
            "every item has a source or is Suggested",
        );
        assert(
            pending.every((i) => !i.startDate || i.startDate >= "2027-01-05"),
            "with a start date of 5 January, no item starts before it",
        );
        assert(calls.prompts[0].includes("Start date: 2027-01-05"), "AI is given the confirmed start date");
        assert(
            pending.find((i) => i.title === "Booking flow")!.requirementIds[0] === "55555555-5555-4555-8555-555555555555" &&
                pending.find((i) => i.title === "Booking flow")!.ownerRole === "Developer",
            "a requirement code links the item; the owner is a role until the PM picks a person",
        );
        assert(r.ok && r.data.warnings.some((w) => w.includes("after the project end date")), "a draft longer than the project says so");
        assert(repo.items.filter((i) => i.review === null).length === 0, "nothing joins the plan while drafting");

        const discovery = pending.find((i) => i.title === "Discovery")!;
        const build = pending.find((i) => i.title === "Build")!;
        await service.decide("p1", [discovery.id], "keep");
        await service.decide("p1", [build.id], "remove");
        const counts = await service.reviewCounts("p1");
        const done = await service.finishReview(ctx, "p1");
        const plan = repo.items.filter((i) => i.review === null);
        assert(
            counts.kept === 2 && done.ok && plan.length === 3 && plan.every((i) => i.title === "Discovery" || i.parentId === discovery.id),
            `keeping one phase and removing another: only the kept phase's items are in the plan (${plan.map((i) => i.title)})`,
        );
        assert(!repo.items.some((i) => i.review === "pending") && repo.draft === null, "removed and unreviewed items are discarded");
    }
    {
        const { calls, service } = setup({ aiPlan, notProject: true });
        const r = await service.draft(ctx, "p1", { documentIds: ["d1"], startDate: "2027-01-05", detail: "tasks", mode: "add" });
        assert(
            !r.ok && r.error.code === "not_project" && r.error.message.includes("typical plan") && calls.ai === 0,
            "the meeting minutes: no plan is drafted, both alternatives are offered",
        );
        const typical = await service.draft(ctx, "p1", { documentIds: null, startDate: "2027-01-05", detail: "milestones", mode: "add" }, true);
        assert(typical.ok && typical.data.suggested === typical.data.items, "a typical plan: every item Suggested");
    }
    {
        const { repo, service } = setup({ aiPlan, summary });
        await service.draft(ctx, "p1", { documentIds: null, startDate: "2027-01-05", detail: "milestones", mode: "add" });
        assert(
            repo.items.filter((i) => i.type !== "phase").every((i) => i.type === "milestone"),
            "Phases and milestones only: no tasks or deliverables",
        );
        await service.discardDraft("p1");
        assert(repo.items.length === 0 && repo.draft === null, "discarding the draft leaves the plan as it was");
    }
    {
        const { service } = setup({ aiOk: false });
        const r = await service.draft(ctx, "p1", { documentIds: null, startDate: "2027-01-05", detail: "tasks", mode: "add" });
        assert(!r.ok && r.error.code === "ai_unavailable" && r.error.message.includes("Plan manually"), "AI off: a plain message with the manual route");
    }
    {
        const { repo, service } = setup({ aiPlan, summary });
        await service.addItem(ctx, "p1", {
            type: "phase",
            parentId: null,
            title: "Old",
            description: null,
            ownerId: null,
            startDate: null,
            endDate: null,
            status: "not_started",
            priority: "normal",
            effortHours: null,
            checklist: [],
            requirementIds: [],
        });
        await service.draft(ctx, "p1", { documentIds: null, startDate: "2027-01-05", detail: "tasks", mode: "replace" });
        assert(
            repo.items.some((i) => i.title === "Old" && i.review === null),
            "Replace: the current plan is untouched while drafting",
        );
        await service.keepAll("p1");
        await service.finishReview(ctx, "p1");
        assert(!repo.items.some((i) => i.title === "Old") && repo.items.length > 0, "Replace: Finish review swaps the old plan for the kept draft");
    }
})();
