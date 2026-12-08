/**
 * Spec D Part 5: closure and handover (M17). The database side (close needs acceptance or a reason, read only
 * once closed, only the approver or receiver answers, reopen checks the limit) is checked in
 * supabase/checks/20261222090000_closure.sql.
 */
import {
    type ClosureException,
    type ClosureFacts,
    checkException,
    checkRequirementVerdicts,
    closeBlock,
    closureChecklist,
    handoverDraft,
    outstanding,
    summaryDraft,
} from "../domain/closure";
import { isReadOnly } from "../domain/project";
import type { ClosureRawFacts, ClosureRecord, ClosureRepository, PortalClosure } from "../ports";
import { fail, ok } from "../result";
import { ClosureService } from "./closure-service";

let failed = 0;
const assert = (c: boolean, m: string) => {
    if (!c) {
        failed++;
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};

const facts = (over: Partial<ClosureFacts> = {}): ClosureFacts => ({
    projectId: "p1",
    kind: "client",
    requirements: [],
    deliverables: [],
    milestones: [],
    tasks: [],
    defects: [],
    risks: [],
    clientActions: [],
    changes: [],
    signOffs: [],
    ...over,
});

/* ------------------------------ Domain ------------------------------ */

{
    // AC M17.01: two open High defects appear as Incomplete with owners and a link to each.
    const list = closureChecklist(
        facts({
            defects: [
                { id: "x1", number: 4, title: "Menu behind hero", severity: "high", owner: "Arjun" },
                { id: "x2", number: 9, title: "Form loses time zone", severity: "high", owner: "Neha" },
            ],
        }),
        [],
    );
    const defects = list.filter((i) => i.group === "defects");
    assert(defects.length === 2 && defects.every((d) => d.state === "incomplete"), "M17.01: open High defects are Incomplete");
    assert(defects[0].owner === "Arjun" && defects[1].owner === "Neha", "M17.01: each shows its owner");
    assert(defects[0].href === "/projects/p1/quality?tab=defects&defect=x1" && defects[0].title.startsWith("D-004"), "M17.01: each links to the defect");
    assert(!!closeBlock(list, "accepted", null), "M17.06: Close is blocked while items are open");
}

{
    const list = closureChecklist(
        facts({
            requirements: [
                { id: "r1", code: "R-001", statement: "Book a demo", status: "verified" },
                { id: "r2", code: "R-002", statement: "Fast on phones", status: "delivered" },
                { id: "r3", code: "R-003", statement: "Editors publish", status: "open" },
            ],
        }),
        [],
    );
    const states = list.map((i) => i.state).join(",");
    assert(states === "complete,unverified,incomplete", "M17.01: verified is Complete, delivered is Unverified, open is Incomplete");
}

{
    const base = { id: "d", title: "Website", owner: null, endDate: null };
    const list = closureChecklist(
        facts({
            deliverables: [
                { ...base, id: "d1", status: "done", evidence: "verified", signOff: "approved" },
                { ...base, id: "d2", status: "done", evidence: "verified", signOff: null },
                { ...base, id: "d3", status: "done", evidence: "waiting", signOff: "approved" },
                { ...base, id: "d4", status: "in_progress", evidence: "not_needed", signOff: null },
            ],
        }),
        [],
    );
    assert(
        list.map((i) => i.state).join(",") === "complete,unverified,unverified,incomplete",
        "M17.01: a deliverable is complete only when done, evidenced and signed off",
    );
    const internal = closureChecklist(
        facts({ kind: "internal", deliverables: [{ ...base, id: "d2", status: "done", evidence: "verified", signOff: null }] }),
        [],
    );
    assert(internal[0].state === "complete", "M17.01: internal projects need no client sign off");
}

{
    const list = closureChecklist(
        facts({
            changes: [
                { id: "c1", number: 2, title: "Add chat", status: "applied" },
                { id: "c2", number: 3, title: "Add login", status: "sent" },
            ],
        }),
        [],
    );
    assert(list.length === 1 && list[0].key === "change:c2", "M17.01: only open change requests are listed");
}

{
    // M17.02: an exception turns an item into Exception and unblocks Close (with acceptance).
    const f = facts({ tasks: [{ id: "t1", title: "Editor guide", status: "in_progress", owner: "Neha", endDate: null }] });
    const ex: ClosureException[] = [
        { id: "e1", itemKey: "task:t1", itemTitle: "Editor guide", reason: "Client writes it", impact: "None", clientFacing: false, createdAt: "" },
    ];
    const list = closureChecklist(f, ex);
    assert(list[0].state === "exception" && outstanding(list).length === 0, "M17.02: an accepted exception is no longer outstanding");
    assert(closeBlock(list, "accepted", null) === null, "M17.06: Close is available with every item complete or excepted and acceptance");
    assert(!!closeBlock(list, "pending", null), "M17.06: without acceptance Close needs a reason");
    assert(closeBlock(list, "rejected", "The client stopped responding") === null, "M17.06: a recorded reason lets the PM close without acceptance");
    assert(
        checkException({ reason: "", impact: "x" }) !== null && checkException({ reason: "x", impact: " " }) !== null,
        "M17.02: an exception needs a reason and an impact",
    );
}

{
    const sf = {
        projectName: "Flick",
        scope: "Website and app",
        plannedEnd: "2026-12-01",
        actualEnd: "2026-12-04",
        milestonesDone: 2,
        milestonesTotal: 2,
        deliverablesDone: 2,
        deliverablesTotal: 2,
        changesApplied: [
            { title: "Booking flow", clientVisible: true },
            { title: "Internal refactor", clientVisible: false },
        ],
        risksClosed: 3,
        risksOpen: 1,
        defectsClosed: 7,
        defectsOpen: 0,
        exceptions: [
            { title: "Live chat", clientFacing: true, reason: "next quarter" },
            { title: "Load test", clientFacing: false, reason: "no budget" },
        ],
    };
    const client = summaryDraft(sf, "client");
    const internal = summaryDraft(sf, "internal");
    assert(
        !client.includes("Internal refactor") && !client.includes("Load test") && !client.includes("Defects"),
        "M17.03: the client draft leaves internal facts out",
    );
    assert(internal.includes("Internal refactor") && internal.includes("Defects: 7 closed"), "M17.03: the internal draft has everything");
    assert(/finished on .*, \d+ days? (late|early)|on time/.test(internal), "live AI check: the draft states how late or early, so AI never works it out");
    const notes = handoverDraft({
        documents: [{ title: "SOW", version: 2 }],
        decisions: [],
        changes: [],
        exceptions: [],
        openDefects: [{ number: 3, title: "Slow page", severity: "low" }],
        contacts: [],
    });
    assert(notes.includes("SOW") && notes.includes("D-003"), "M17.05: handover notes draft from data");
    const v = checkRequirementVerdicts(
        {
            requirements: [
                { code: "R-001", verdict: "verified", evidence: "test run 12 of 12" },
                { code: "R-999", verdict: "verified" },
                { code: "R-002", verdict: "maybe" },
            ],
        },
        ["R-001", "R-002"],
    );
    assert(v.length === 1 && v[0].code === "R-001", "M17.01: AI verdicts are kept only for known requirements with a valid answer");
    assert(
        isReadOnly({ archivedAt: null, status: "closed" } as never) && !isReadOnly({ archivedAt: null, status: "active" } as never),
        "M17.06: a closed project is read only",
    );
}

/* ------------------------------ Service ------------------------------ */

class MemoryClosures implements ClosureRepository {
    record: ClosureRecord | null = null;
    exceptionList: ClosureException[] = [];
    closed: string | null | undefined = undefined;
    reopened = false;
    raw: ClosureRawFacts = {
        requirements: [],
        milestones: [],
        tasks: [{ id: "t1", title: "Editor guide", status: "in_progress", owner: null, endDate: null }],
        risks: [],
        clientActions: [],
        changes: [],
        signOffs: [],
        deliverableIds: [],
        plannedEnd: null,
        scope: null,
        changesApplied: [],
        risksClosed: 0,
        decisions: [],
        documents: [],
        contacts: [],
        allChanges: [],
        linkedRequirements: {},
    };
    async get() {
        return this.record;
    }
    async start() {
        this.record ??= {
            projectId: "p1",
            startedAt: "",
            internalSummary: null,
            clientSummary: null,
            lessons: null,
            aiDrafted: {},
            acceptanceStatus: "not_sent",
            acceptanceVersion: 0,
            acceptanceApprover: null,
            acceptanceReason: null,
            acceptanceBy: null,
            acceptanceAt: null,
            handoverNotes: null,
            handoverReceiver: null,
            handoverStatus: "not_sent",
            handoverQuestion: null,
            handoverSentAt: null,
            handoverAnsweredAt: null,
        };
        return ok(null);
    }
    async update(_p: string, patch: Partial<ClosureRecord>) {
        Object.assign(this.record!, patch);
        return ok(null);
    }
    async exceptions() {
        return this.exceptionList;
    }
    async addException(_c: string, _u: string, _p: string, e: { itemKey: string; itemTitle: string; reason: string; impact: string; clientFacing: boolean }) {
        this.exceptionList.push({ id: `e${this.exceptionList.length}`, createdAt: "", ...e });
        return ok(null);
    }
    async removeException() {
        return ok(null);
    }
    async facts() {
        return this.raw;
    }
    async setRequirementStatus() {
        return ok(null);
    }
    async respond(_p: string, response: "accepted" | "rejected") {
        this.record!.acceptanceStatus = response;
        return ok(null);
    }
    async respondHandover() {
        return ok(null);
    }
    async close(_p: string, reason: string | null) {
        this.closed = reason;
        return ok(null);
    }
    async reopen() {
        this.reopened = true;
        return ok(null);
    }
    async portalClosure(): Promise<PortalClosure | null> {
        return null;
    }
}

void (async () => {
    const repo = new MemoryClosures();
    const notified: string[] = [];
    let requested: string[] = [];
    let canManage = true;
    const service = new ClosureService(
        repo,
        { download: async () => fail("x", "x") },
        { status: async () => ({ available: false }) as never, askJSON: async () => fail("x", "AI is off.") as never },
        { notify: async (_f, e) => void notified.push(e.type) },
        { recordEvent: async () => undefined as never },
        {
            project: async () => ({ id: "p1", name: "Flick", kind: "client", status: "active", closedAt: null, closedWithoutAcceptance: null }),
            canManage: async () => canManage,
            quality: async () => ({ deliverables: [], openDefects: [], closedDefects: 0, evidenceLines: {} }),
            people: async () => ({
                members: [{ userId: "u-pm", name: "Priya" }],
                clients: [
                    { userId: "c1", name: "Charito", approver: true },
                    { userId: "c2", name: "Paul" },
                ],
            }),
            requestAcceptance: async (_c, _p, input) => {
                requested = input.recipients;
                return ok({ sent: input.recipients.length });
            },
            portalProject: async () => null,
            portalFile: async () => null,
        },
    );
    const ctx = { user: { id: "u-pm", email: "p@x", fullName: "Priya" }, company: { id: "co", name: "Hourswise", role: "member", timezone: null } } as never;
    const admin = { user: { id: "u-ad", email: "a@x", fullName: "Ankit" }, company: { id: "co", name: "Hourswise", role: "admin", timezone: null } } as never;

    canManage = false;
    assert(!(await service.start(ctx, "p1")).ok, "M17.01: only the PM or an Admin starts closure");
    canManage = true;
    assert((await service.start(ctx, "p1")).ok, "M17.01: the PM starts closure");

    const view = await service.view(ctx, "p1");
    assert(view?.checklist.length === 1 && view.block !== null, "M17.01: the open task is on the checklist and blocks Close");

    assert(
        !(await service.addException(ctx, "p1", { itemKey: "task:t1", reason: "", impact: "x", clientFacing: false })).ok,
        "M17.02: an exception needs a reason",
    );
    assert(
        !(await service.addException(ctx, "p1", { itemKey: "task:zz", reason: "r", impact: "i", clientFacing: false })).ok,
        "M17.02: only outstanding items can be excepted",
    );
    assert(
        (await service.addException(ctx, "p1", { itemKey: "task:t1", reason: "Client writes it", impact: "None", clientFacing: true })).ok,
        "M17.02: accept as an exception",
    );

    const drafted = await service.draftSummary(ctx, "p1");
    assert(
        drafted.ok && !drafted.data.ai && !!repo.record!.clientSummary && repo.record!.aiDrafted.client === true,
        "M17.03: without AI a plain draft is written and marked for review",
    );
    assert(
        !(await service.sendAcceptance(ctx, "p1", { recipients: ["c1"], approverId: null })).ok,
        "M17.04: a drafted summary must be reviewed before sending",
    );
    await service.saveText(ctx, "p1", "client", repo.record!.clientSummary);
    assert(!(await service.sendAcceptance(ctx, "p1", { recipients: ["c2"], approverId: null })).ok, "M17.04: only client users with Approver are asked");
    const sent = await service.sendAcceptance(ctx, "p1", { recipients: ["c1"], approverId: null });
    assert(sent.ok && requested.join() === "c1" && repo.record!.acceptanceStatus === "pending", "M17.04: the acceptance request goes to the client Approver");

    assert(!(await service.close(ctx, "p1", null)).ok, "M17.06: Close waits for acceptance or a reason");
    await repo.respond("p1", "accepted");
    const closed = await service.close(ctx, "p1", null);
    assert(closed.ok && repo.closed === null && notified.includes("project_closed"), "M17.06: with acceptance the project closes and the team is told");

    assert(!(await service.reopen(ctx, "p1", "More work")).ok, "M17.06: only an Admin reopens");
    assert(!(await service.reopen(admin, "p1", " ")).ok, "M17.06: reopening needs a reason");
    assert((await service.reopen(admin, "p1", "Phase two")).ok && repo.reopened, "M17.06: an Admin reopens with a reason");

    assert(!(await service.sendHandover(ctx, "p1", "nobody")).ok, "M17.05: the receiver is a member or client user");
    await service.draftHandoverNotes(ctx, "p1");
    assert(!(await service.sendHandover(ctx, "p1", "c1")).ok, "M17.05: drafted notes must be reviewed first");
    await service.saveText(ctx, "p1", "handover", repo.record!.handoverNotes);
    const handed = await service.sendHandover(ctx, "p1", "c1");
    assert(handed.ok && repo.record!.handoverStatus === "sent" && notified.includes("handover"), "M17.05: the handover is sent and the receiver told");

    console.log(failed ? `${failed} closure check(s) failed` : "all closure checks passed");
})();
