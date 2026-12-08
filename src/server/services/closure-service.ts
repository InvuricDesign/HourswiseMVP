import { zipSync } from "fflate";
import { z } from "zod";
import {
    type CheckItem,
    type ClosureFacts,
    type HandoverFacts,
    type SummaryFacts,
    checkException,
    checkRequirementVerdicts,
    closeBlock,
    closureChecklist,
    handoverDraft,
    outstanding,
    summaryDraft,
} from "@/server/domain/closure";
import type { CompanyRecord } from "@/server/domain/company";
import type { EvidenceState } from "@/server/domain/quality";
import type { AuthUser } from "@/server/domain/user";
import type { ClosureRecord, ClosureRepository, DocumentStorage } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import type { AIService } from "@/server/services/ai-service";
import type { ChangeHistoryService } from "@/server/services/change-history-service";
import type { NotificationEvent, NotificationSender } from "@/server/services/notification-service";
import { listPdf } from "@/server/services/report-pdf";

type Ctx = { user: AuthUser; company: CompanyRecord };
type Notifier = { notify(from: NotificationSender, event: NotificationEvent): Promise<unknown> };
type Person = { userId: string; name: string; approver?: boolean };

export type ClosureHooks = {
    project(projectId: string): Promise<{
        id: string;
        name: string;
        kind: "client" | "internal";
        status: string;
        closedAt: string | null;
        closedWithoutAcceptance: string | null;
    } | null>;
    canManage(projectId: string): Promise<boolean>;
    /** Deliverables with evidence and sign off, and open defects, from Quality. */
    quality(
        ctx: Ctx,
        projectId: string,
    ): Promise<{
        deliverables: {
            id: string;
            title: string;
            status: string;
            ownerId: string | null;
            evidence: EvidenceState;
            signOff: "sent" | "approved" | "rejected" | "withdrawn" | null;
            endDate?: string | null;
        }[];
        openDefects: { id: string; number: number; title: string; severity: string; owner: string | null }[];
        closedDefects: number;
        evidenceLines: Record<string, string[]>;
    }>;
    people(projectId: string): Promise<{ members: Person[]; clients: Person[] }>;
    requestAcceptance(
        ctx: Ctx,
        projectId: string,
        input: { version: number; title: string; summary: string; recipients: string[] },
    ): Promise<Result<{ sent: number }>>;
    /** What a client user can see of the project, through the portal functions (for a client receiver's pack). */
    portalProject(projectId: string): Promise<{
        name: string;
        documents: { id: string; title: string; version: number | null }[];
        changes: { number: number; title: string; status: string }[];
    } | null>;
    portalFile(documentId: string): Promise<{ path: string; fileName: string } | null>;
};

const sender = ({ user, company }: Ctx): NotificationSender => ({ companyId: company.id, workspaceName: company.name, replyTo: user.email, actorId: user.id });
const PM_ONLY = "Only the project's PM or an Admin can do that.";
const NOT_STARTED = "Start closure first.";

const verdictSchema = z.object({ requirements: z.array(z.object({ code: z.string(), verdict: z.string(), evidence: z.string().nullish() })).max(200) });
const summarySchema = z.object({ internal: z.string(), client: z.string(), lessons: z.string().nullish() });
const notesSchema = z.object({ notes: z.string() });
const VERIFY_SYSTEM = [
    "You check whether each requirement is shown as delivered by the evidence given for the deliverables linked to it.",
    "Answer verified only when the evidence clearly shows the requirement met; otherwise not_shown.",
    "Quote or name the piece of evidence you used. Never invent evidence. Answer for every requirement code given, once.",
].join(" ");
const SUMMARY_SYSTEM = [
    "You write a project's closing summary from the facts given. Two versions: internal, and client facing.",
    "The client version uses only the facts under CLIENT FACTS and never mentions internal risks, defects, people's performance or money.",
    "Lessons learned are for the team: what to repeat and what to change, drawn only from the facts. Plain words, short paragraphs, no invented facts.",
].join(" ");
const NOTES_SYSTEM =
    "You write short handover notes for whoever takes over a finished project, from the facts given only: what they are getting, what to watch, who to ask. Plain words, no invented facts.";

export type ClosureView = {
    project: NonNullable<Awaited<ReturnType<ClosureHooks["project"]>>>;
    closure: ClosureRecord | null;
    checklist: CheckItem[];
    exceptions: Awaited<ReturnType<ClosureRepository["exceptions"]>>;
    canManage: boolean;
    isAdmin: boolean;
    isApprover: boolean;
    isReceiver: boolean;
    aiAvailable: boolean;
    people: { members: Person[]; clients: Person[] };
    block: string | null;
};

/** Closure and handover (Spec D M17.01 to M17.06). */
export class ClosureService {
    constructor(
        private readonly repo: ClosureRepository,
        private readonly storage: Pick<DocumentStorage, "download">,
        private readonly ai: Pick<AIService, "askJSON" | "status">,
        private readonly notifications: Notifier,
        private readonly history: Pick<ChangeHistoryService, "recordEvent">,
        private readonly hooks: ClosureHooks,
    ) {}

    private async load(ctx: Ctx, projectId: string) {
        const [project, raw, quality, exceptions] = await Promise.all([
            this.hooks.project(projectId),
            this.repo.facts(projectId),
            this.hooks.quality(ctx, projectId),
            this.repo.exceptions(projectId),
        ]);
        if (!project) return null;
        const names = new Map((await this.hooks.people(projectId)).members.map((m) => [m.userId, m.name]));
        const facts: ClosureFacts = {
            ...raw,
            projectId,
            kind: project.kind,
            deliverables: quality.deliverables
                .filter((d) => raw.deliverableIds.includes(d.id))
                .map((d) => ({ ...d, owner: d.ownerId ? (names.get(d.ownerId) ?? null) : null, endDate: d.endDate ?? null })),
            defects: quality.openDefects,
        };
        return { project, raw, quality, exceptions, facts, checklist: closureChecklist(facts, exceptions) };
    }

    async view(ctx: Ctx, projectId: string): Promise<ClosureView | null> {
        const [loaded, closure, canManage, ai, people] = await Promise.all([
            this.load(ctx, projectId),
            this.repo.get(projectId),
            this.hooks.canManage(projectId),
            this.ai.status(ctx.company.id),
            this.hooks.people(projectId),
        ]);
        if (!loaded) return null;
        return {
            project: loaded.project,
            closure,
            checklist: loaded.checklist,
            exceptions: loaded.exceptions,
            canManage,
            isAdmin: ctx.company.role === "admin",
            isApprover: !!closure && closure.acceptanceApprover === ctx.user.id && closure.acceptanceStatus === "pending",
            isReceiver: !!closure && closure.handoverReceiver === ctx.user.id && closure.handoverStatus === "sent",
            aiAvailable: ai.available,
            people,
            block: closure ? closeBlock(loaded.checklist, closure.acceptanceStatus, null) : NOT_STARTED,
        };
    }

    async start(ctx: Ctx, projectId: string): Promise<Result<null>> {
        if (!(await this.hooks.canManage(projectId))) return fail("not_allowed", PM_ONLY);
        const r = await this.repo.start(ctx.company.id, ctx.user.id, projectId);
        if (r.ok)
            await this.history.recordEvent({ companyId: ctx.company.id, projectId, changedBy: ctx.user.id }, "project", projectId, "closure_started", null);
        return r;
    }

    /* ------------------------------ Exceptions (M17.02) ------------------------------ */

    async addException(ctx: Ctx, projectId: string, input: { itemKey: string; reason: string; impact: string; clientFacing: boolean }): Promise<Result<null>> {
        const problem = checkException(input);
        if (problem) return fail("invalid", problem);
        const loaded = await this.load(ctx, projectId);
        const item = loaded ? outstanding(loaded.checklist).find((i) => i.key === input.itemKey) : null;
        if (!item) return fail("not_found", "That item is already complete or no longer on the checklist.");
        return this.repo.addException(ctx.company.id, ctx.user.id, projectId, { ...input, itemTitle: item.title });
    }

    removeException(id: string) {
        return this.repo.removeException(id);
    }

    /* ------------------------------ Verify requirements (M17.01 step 3) ------------------------------ */

    async verifyRequirements(
        ctx: Ctx,
        projectId: string,
    ): Promise<Result<{ id: string; code: string; statement: string; verdict: "verified" | "not_shown"; evidence: string }[]>> {
        if (!(await this.hooks.canManage(projectId))) return fail("not_allowed", PM_ONLY);
        const loaded = await this.load(ctx, projectId);
        if (!loaded) return fail("not_found", "We couldn't find that project.");
        const open = loaded.facts.requirements.filter((r) => r.status !== "verified");
        if (!open.length) return fail("nothing", "Every requirement is already verified.");
        const titles = new Map(loaded.facts.deliverables.map((d) => [d.id, d.title]));
        const prompt = open
            .map((r) => {
                const items = loaded.raw.linkedRequirements[r.id] ?? [];
                const evidence = items.flatMap((i) => (loaded.quality.evidenceLines[i] ?? []).map((e) => `${titles.get(i) ?? "Item"}: ${e}`));
                return [`${r.code}: ${r.statement}`, ...(evidence.length ? evidence.map((e) => `  evidence: ${e}`) : ["  evidence: none linked"])].join("\n");
            })
            .join("\n\n");
        const result = await this.ai.askJSON(
            { companyId: ctx.company.id, userId: ctx.user.id, feature: "closure_requirements", inputRef: projectId, projectId },
            { system: VERIFY_SYSTEM, prompt, schema: verdictSchema, maxTokens: 3000 },
        );
        if (!result.ok) return fail("ai_unavailable", `${result.message} You can mark each requirement verified yourself.`);
        const verdicts = checkRequirementVerdicts(
            result.data,
            open.map((r) => r.code),
        );
        return ok(
            verdicts.map((v) => {
                const r = open.find((x) => x.code === v.code)!;
                return { id: r.id, code: r.code, statement: r.statement, verdict: v.verdict, evidence: v.evidence };
            }),
        );
    }

    /** The PM confirms each requirement (AI only suggests). */
    async confirmRequirement(ctx: Ctx, projectId: string, requirementId: string, verified: boolean): Promise<Result<null>> {
        if (!(await this.hooks.canManage(projectId))) return fail("not_allowed", PM_ONLY);
        return this.repo.setRequirementStatus(requirementId, verified ? "verified" : "delivered");
    }

    /* ------------------------------ Summary (M17.03) ------------------------------ */

    private async summaryFacts(ctx: Ctx, projectId: string): Promise<SummaryFacts | null> {
        const loaded = await this.load(ctx, projectId);
        if (!loaded) return null;
        const { raw, facts, quality, exceptions, project } = loaded;
        const itemsDone = raw.milestones.filter((m) => m.status === "done").length;
        return {
            projectName: project.name,
            scope: raw.scope,
            plannedEnd: raw.plannedEnd,
            actualEnd: new Date().toISOString().slice(0, 10),
            milestonesDone: itemsDone,
            milestonesTotal: raw.milestones.length,
            deliverablesDone: facts.deliverables.filter((d) => d.status === "done").length,
            deliverablesTotal: facts.deliverables.length,
            changesApplied: raw.changesApplied,
            risksClosed: raw.risksClosed,
            risksOpen: raw.risks.length,
            defectsClosed: quality.closedDefects,
            defectsOpen: quality.openDefects.length,
            exceptions: exceptions.map((e) => ({ title: e.itemTitle, clientFacing: e.clientFacing, reason: e.reason })),
        };
    }

    /** Draft summary: AI when available (from the facts only), otherwise a plain draft from data. Both are marked for review. */
    async draftSummary(ctx: Ctx, projectId: string): Promise<Result<{ ai: boolean }>> {
        const closure = await this.repo.get(projectId);
        if (!closure) return fail("not_started", NOT_STARTED);
        if (!(await this.hooks.canManage(projectId))) return fail("not_allowed", PM_ONLY);
        const f = await this.summaryFacts(ctx, projectId);
        if (!f) return fail("not_found", "We couldn't find that project.");
        const internal = summaryDraft(f, "internal");
        const client = summaryDraft(f, "client");
        const result = (await this.ai.status(ctx.company.id)).available
            ? await this.ai.askJSON(
                  { companyId: ctx.company.id, userId: ctx.user.id, feature: "closure_summary", inputRef: projectId, projectId },
                  { system: SUMMARY_SYSTEM, prompt: `INTERNAL FACTS\n${internal}\n\nCLIENT FACTS\n${client}`, schema: summarySchema, maxTokens: 2500 },
              )
            : null;
        const use = result?.ok ? result.data : { internal, client, lessons: null };
        const r = await this.repo.update(projectId, {
            internalSummary: use.internal.trim().slice(0, 10000),
            clientSummary: use.client.trim().slice(0, 10000),
            lessons: use.lessons?.trim().slice(0, 10000) || closure.lessons,
            aiDrafted: { ...closure.aiDrafted, internal: true, client: true, lessons: !!use.lessons },
        });
        return r.ok ? ok({ ai: !!result?.ok }) : r;
    }

    /** Saving a text the PM read or edited clears its draft mark. */
    async saveText(ctx: Ctx, projectId: string, field: "internal" | "client" | "lessons" | "handover", text: string | null): Promise<Result<null>> {
        const closure = await this.repo.get(projectId);
        if (!closure) return fail("not_started", NOT_STARTED);
        const t = text?.trim() ? text.trim().slice(0, 10000) : null;
        const key = { internal: "internalSummary", client: "clientSummary", lessons: "lessons", handover: "handoverNotes" } as const;
        return this.repo.update(projectId, { [key[field]]: t, aiDrafted: { ...closure.aiDrafted, [field]: false } });
    }

    /* ------------------------------ Acceptance (M17.04) ------------------------------ */

    async sendAcceptance(ctx: Ctx, projectId: string, input: { recipients: string[]; approverId: string | null }): Promise<Result<null>> {
        const [closure, project, people, exceptions] = await Promise.all([
            this.repo.get(projectId),
            this.hooks.project(projectId),
            this.hooks.people(projectId),
            this.repo.exceptions(projectId),
        ]);
        if (!closure || !project) return fail("not_started", NOT_STARTED);
        if (!(await this.hooks.canManage(projectId))) return fail("not_allowed", PM_ONLY);
        if (!closure.clientSummary?.trim()) return fail("invalid", "Write the client facing summary first.");
        if (closure.aiDrafted.client) return fail("invalid", "Review the client facing summary first: save it as it is, or edit it.");
        if (closure.acceptanceStatus === "pending") return fail("invalid", "Acceptance is already waiting for an answer.");
        const version = closure.acceptanceVersion + 1;
        const clientExceptions = exceptions.filter((e) => e.clientFacing);
        const summary = [
            closure.clientSummary.trim(),
            clientExceptions.length
                ? `Accepted exceptions:\n${clientExceptions.map((e) => `${e.itemTitle}: ${e.reason} Impact: ${e.impact}`).join("\n")}`
                : null,
        ]
            .filter(Boolean)
            .join("\n\n");
        if (project.kind === "client") {
            if (!input.recipients.length || !input.recipients.every((r) => people.clients.some((c) => c.userId === r && c.approver)))
                return fail("invalid", "Pick a client user with Approver.");
            const sent = await this.hooks.requestAcceptance(ctx, projectId, {
                version,
                title: `Accept the project: ${project.name}`,
                summary,
                recipients: input.recipients,
            });
            if (!sent.ok) return sent as Result<never>;
            return this.repo.update(projectId, { acceptanceStatus: "pending", acceptanceVersion: version, acceptanceApprover: null });
        }
        // Internal projects: an internal Approver answers on the Closure page (M17.04 rule).
        if (!input.approverId || !people.members.some((m) => m.userId === input.approverId) || input.approverId === ctx.user.id)
            return fail("invalid", "Pick someone on the project other than you to accept it.");
        const r = await this.repo.update(projectId, { acceptanceStatus: "pending", acceptanceVersion: version, acceptanceApprover: input.approverId });
        if (r.ok)
            await this.notifications.notify(sender(ctx), {
                type: "closure_acceptance",
                recipients: [input.approverId],
                projectId,
                title: `Please accept the project: ${project.name}`,
                body: summary.slice(0, 1500),
                link: `/projects/${projectId}/closure`,
                actionLabel: "Review and accept",
                reason: "you were asked to accept this project",
                inApp: true,
                email: true,
            });
        return r;
    }

    respond(projectId: string, response: "accepted" | "rejected", reason: string | null) {
        return this.repo.respond(projectId, response, reason);
    }

    /* ------------------------------ Handover (M17.05) ------------------------------ */

    private async handoverFacts(
        ctx: Ctx,
        projectId: string,
        clientOnly: boolean,
    ): Promise<HandoverFacts & { documentFiles: { title: string; path: string; fileName: string }[] }> {
        const loaded = await this.load(ctx, projectId);
        const raw = loaded!.raw;
        const docs = raw.documents.filter((d) => !clientOnly || d.clientVisible);
        return {
            documents: docs.map((d) => ({ title: d.title, version: d.version })),
            documentFiles: docs.map((d) => ({ title: d.title, path: d.path, fileName: d.fileName })),
            decisions: raw.decisions.filter((d) => !clientOnly || d.clientVisible),
            changes: raw.allChanges.filter((c) => !clientOnly || c.clientVisible),
            exceptions: loaded!.exceptions.filter((e) => !clientOnly || e.clientFacing),
            openDefects: clientOnly ? [] : loaded!.quality.openDefects,
            contacts: raw.contacts,
        };
    }

    async draftHandoverNotes(ctx: Ctx, projectId: string): Promise<Result<{ ai: boolean }>> {
        const closure = await this.repo.get(projectId);
        if (!closure) return fail("not_started", NOT_STARTED);
        if (!(await this.hooks.canManage(projectId))) return fail("not_allowed", PM_ONLY);
        const plain = handoverDraft(await this.handoverFacts(ctx, projectId, false));
        const result = (await this.ai.status(ctx.company.id)).available
            ? await this.ai.askJSON(
                  { companyId: ctx.company.id, userId: ctx.user.id, feature: "handover_notes", inputRef: projectId, projectId },
                  { system: NOTES_SYSTEM, prompt: plain, schema: notesSchema, maxTokens: 1200 },
              )
            : null;
        const r = await this.repo.update(projectId, {
            handoverNotes: (result?.ok ? result.data.notes : plain).trim().slice(0, 10000),
            aiDrafted: { ...closure.aiDrafted, handover: true },
        });
        return r.ok ? ok({ ai: !!result?.ok }) : r;
    }

    async sendHandover(ctx: Ctx, projectId: string, receiverId: string): Promise<Result<null>> {
        const [closure, project, people] = await Promise.all([this.repo.get(projectId), this.hooks.project(projectId), this.hooks.people(projectId)]);
        if (!closure || !project) return fail("not_started", NOT_STARTED);
        if (!(await this.hooks.canManage(projectId))) return fail("not_allowed", PM_ONLY);
        if (closure.aiDrafted.handover) return fail("invalid", "Review the handover notes first: save them as they are, or edit them.");
        const client = people.clients.find((c) => c.userId === receiverId);
        const member = people.members.find((m) => m.userId === receiverId);
        if (!client && !member) return fail("invalid", "Pick a project member or a client user to receive the handover.");
        const r = await this.repo.update(projectId, { handoverReceiver: receiverId, handoverStatus: "sent", handoverSentAt: new Date().toISOString() });
        if (r.ok)
            await this.notifications.notify(sender(ctx), {
                type: "handover",
                recipients: [receiverId],
                projectId,
                title: `Handover: ${project.name}`,
                body: closure.handoverNotes?.slice(0, 1500) ?? null,
                link: client ? `/portal/projects/${projectId}?tab=status` : `/projects/${projectId}/closure`,
                actionLabel: "Open the handover",
                reason: "you are taking over this project's work",
                inApp: true,
                email: true,
            });
        return r;
    }

    respondHandover(projectId: string, response: "accepted" | "question", question: string | null) {
        return this.repo.respondHandover(projectId, response, question);
    }

    /** The pack as a ZIP with a PDF index (M17.05 step 3). Client receivers get client visible documents and records only. */
    async handoverZip(ctx: Ctx, projectId: string, clientOnly: boolean): Promise<Result<{ bytes: Uint8Array; fileName: string }>> {
        const [closure, project] = await Promise.all([this.repo.get(projectId), this.hooks.project(projectId)]);
        if (!closure || !project) return fail("not_started", NOT_STARTED);
        const f = await this.handoverFacts(ctx, projectId, clientOnly);
        const index = await listPdf({
            workspace: ctx.company.name,
            title: `Handover pack: ${project.name}`,
            subtitle: `Prepared ${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`,
            sections: [
                { title: "Notes", lines: closure.handoverNotes ? [closure.handoverNotes] : [] },
                { title: "Documents (in this ZIP)", lines: f.documents.map((d) => `${d.title} (version ${d.version})`) },
                { title: "Decisions", lines: f.decisions.map((d) => `${d.occurredOn}: ${d.title}`) },
                { title: "Changes", lines: f.changes.map((c) => `CR-${String(c.number).padStart(2, "0")} ${c.title} (${c.status.replace(/_/g, " ")})`) },
                { title: "Accepted exceptions", lines: f.exceptions.map((e) => `${e.itemTitle}: ${e.reason} Impact: ${e.impact}`) },
                ...(clientOnly
                    ? []
                    : [{ title: "Open defects", lines: f.openDefects.map((d) => `D-${String(d.number).padStart(3, "0")} ${d.title} (${d.severity})`) }]),
                { title: "Key contacts", lines: f.contacts.map((c) => [c.name, c.role, c.email].filter(Boolean).join(", ")) },
            ],
        });
        const files: Record<string, Uint8Array> = { "Handover index.pdf": index };
        const used = new Set<string>();
        for (const d of f.documentFiles.slice(0, 60)) {
            const got = await this.storage.download(d.path);
            if (!got.ok) continue;
            let name = `Documents/${d.fileName.replace(/[\\/:*?"<>|]/g, "")}`;
            for (let i = 2; used.has(name); i++) name = `Documents/${i} ${d.fileName}`;
            used.add(name);
            files[name] = new Uint8Array(got.data.bytes);
        }
        return ok({ bytes: zipSync(files, { level: 6 }), fileName: `${project.name.replace(/[^\p{L}\p{N} _.-]/gu, "")} handover.zip` });
    }

    /* ------------------------------ Close and reopen (M17.06) ------------------------------ */

    async close(ctx: Ctx, projectId: string, withoutAcceptance: string | null): Promise<Result<null>> {
        const [loaded, closure] = await Promise.all([this.load(ctx, projectId), this.repo.get(projectId)]);
        if (!loaded || !closure) return fail("not_started", NOT_STARTED);
        const block = closeBlock(loaded.checklist, closure.acceptanceStatus, withoutAcceptance);
        if (block) return fail("not_ready", block);
        const people = await this.hooks.people(projectId);
        const r = await this.repo.close(projectId, closure.acceptanceStatus === "accepted" ? null : withoutAcceptance);
        if (!r.ok) return r;
        await this.history.recordEvent({ companyId: ctx.company.id, projectId, changedBy: ctx.user.id }, "project", projectId, "closed", withoutAcceptance);
        const to = [...people.members.map((m) => m.userId), ...people.clients.map((c) => c.userId)].filter((u) => u !== ctx.user.id);
        if (to.length)
            await this.notifications.notify(sender(ctx), {
                type: "project_closed",
                recipients: to,
                projectId,
                title: `${loaded.project.name} is closed`,
                body: "The project is finished and its record is kept, read only.",
                link: `/projects/${projectId}/closure`,
                reason: "you are on this project",
                inApp: true,
                email: false,
            });
        return ok(null);
    }

    async reopen(ctx: Ctx, projectId: string, reason: string): Promise<Result<null>> {
        if (ctx.company.role !== "admin") return fail("not_allowed", "Only an Admin can reopen a closed project.");
        if (!reason.trim()) return fail("invalid", "Say why the project is reopening.");
        const r = await this.repo.reopen(projectId, reason);
        if (r.ok) await this.history.recordEvent({ companyId: ctx.company.id, projectId, changedBy: ctx.user.id }, "project", projectId, "reopened", reason);
        return r;
    }

    /** A client receiver's pack, built only from what the portal functions let them see (M17.05). */
    async portalHandoverZip(companyName: string, projectId: string): Promise<Result<{ bytes: Uint8Array; fileName: string }>> {
        const [c, p] = await Promise.all([this.repo.portalClosure(projectId, null), this.hooks.portalProject(projectId)]);
        if (!c?.handover || !p) return fail("not_found", "There is no handover for you on this project.");
        const index = await listPdf({
            workspace: companyName,
            title: `Handover pack: ${p.name}`,
            subtitle: `Prepared ${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`,
            sections: [
                { title: "Notes", lines: c.handover.notes ? [c.handover.notes] : [] },
                { title: "Documents (in this ZIP)", lines: p.documents.map((d) => `${d.title}${d.version ? ` (version ${d.version})` : ""}`) },
                { title: "Changes", lines: p.changes.map((x) => `CR-${String(x.number).padStart(2, "0")} ${x.title} (${x.status.replace(/_/g, " ")})`) },
                { title: "Accepted exceptions", lines: c.exceptions.map((e) => `${e.title}: ${e.reason} Impact: ${e.impact}`) },
            ],
        });
        const files: Record<string, Uint8Array> = { "Handover index.pdf": index };
        const used = new Set<string>();
        for (const d of p.documents.slice(0, 60)) {
            const file = await this.hooks.portalFile(d.id);
            if (!file) continue;
            const got = await this.storage.download(file.path);
            if (!got.ok) continue;
            let name = `Documents/${file.fileName.replace(/[\\/:*?"<>|]/g, "")}`;
            for (let i = 2; used.has(name); i++) name = `Documents/${i} ${file.fileName}`;
            used.add(name);
            files[name] = new Uint8Array(got.data.bytes);
        }
        return ok({ bytes: zipSync(files, { level: 6 }), fileName: `${p.name.replace(/[^\p{L}\p{N} _.-]/gu, "")} handover.zip` });
    }

    /** The client's view of the closure (portal). */
    portalClosure(projectId: string, as: string | null = null) {
        return this.repo.portalClosure(projectId, as);
    }
}
