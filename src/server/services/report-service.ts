import { z } from "zod";
import { todayIn } from "@/lib/time-zones";
import type { CompanyRecord } from "@/server/domain/company";
import {
    type Audience,
    type ReportFacts,
    type ReportSection,
    type ReportSectionKey,
    type ReportTemplate,
    SECTION_KEYS,
    type SectionKey,
    type TemplateSection,
    buildSections,
    checkNarrative,
    defaultPeriod,
    narrativePrompt,
    normaliseSections,
    openProblems,
    shareBlock,
    verifyProblems,
} from "@/server/domain/reports";
import type { AuthUser } from "@/server/domain/user";
import type { EmailSender, ReportRecipient, ReportRecord, ReportRepository } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import type { AIService } from "@/server/services/ai-service";
import type { ChangeHistoryService } from "@/server/services/change-history-service";
import { wrapEmail } from "@/server/services/email-template";
import type { NotificationEvent, NotificationSender } from "@/server/services/notification-service";
import { reportPdf } from "@/server/services/report-pdf";

type Ctx = { user: AuthUser; company: CompanyRecord };
type Notifier = { notify(from: NotificationSender, event: NotificationEvent): Promise<unknown> };
type Person = { userId: string; name: string; email: string | null };

/** What ReportService needs from other services, wired in container.ts. */
export type ReportHooks = {
    project(projectId: string): Promise<{ id: string; name: string; archivedAt: string | null } | null>;
    canManage(projectId: string): Promise<boolean>;
    /** Health, quality per deliverable and the stale item count, from their own services. */
    liveFacts(ctx: Ctx, projectId: string): Promise<Pick<ReportFacts, "health" | "quality" | "staleItems">>;
    people(projectId: string): Promise<{ members: Person[]; clients: Person[]; externals: { id: string; name: string; email: string | null }[] }>;
};

const sender = ({ user, company }: Ctx): NotificationSender => ({ companyId: company.id, workspaceName: company.name, replyTo: user.email, actorId: user.id });
const NOT_FOUND = "We couldn't find that report. It may have been removed.";
const FROZEN = "This report was shared, so it can't change. Make a new version to edit it.";
const PM_ONLY = "Only the project's PM or an Admin can do that.";
const iso = /^\d{4}-\d{2}-\d{2}$/;

export const narrativeSchema = z.object({ summary: z.string().nullish(), sections: z.array(z.object({ key: z.string(), text: z.string() })).max(20) });
const NARRATIVE_SYSTEM = [
    "You write short report paragraphs for a project manager to review.",
    "Write one summary paragraph for the top, then one paragraph per section, using only the lines given for that section.",
    "Never add facts, numbers, names or dates that are not in the lines. Plain words, no hype, at most three sentences each.",
    "A client report is read by the client: speak to them as 'your team' where the lines say so, and never mention internal matters.",
].join(" ");

export type ReportView = {
    report: ReportRecord;
    projectName: string;
    canManage: boolean;
    problems: ReturnType<typeof verifyProblems>;
    open: ReturnType<typeof verifyProblems>;
    shareBlock: string | null;
    aiAvailable: boolean;
    people: Awaited<ReturnType<ReportHooks["people"]>>;
    versions: { id: string; version: number; status: string; sharedAt: string | null }[];
};

/** Reports (Spec D M15.01 to M15.04): templates, generate, edit and verify, share, versions. */
export class ReportService {
    constructor(
        private readonly repo: ReportRepository,
        private readonly ai: Pick<AIService, "askJSON" | "status">,
        private readonly notifications: Notifier,
        private readonly mailer: EmailSender,
        private readonly history: Pick<ChangeHistoryService, "recordEvent">,
        private readonly hooks: ReportHooks,
    ) {}

    /* ------------------------------ Templates (M15.02) ------------------------------ */

    async templates(companyId: string, projectId: string | null = null): Promise<ReportTemplate[]> {
        await this.repo.seedTemplates(companyId);
        return this.repo.templates(companyId, projectId);
    }

    /** Admins edit workspace templates; the audience can't change once reports exist from one (the database says so). */
    async saveTemplate(
        ctx: Ctx,
        t: { id: string; name: string; audience: Audience; sections: TemplateSection[]; intro: string | null; showLogo: boolean },
    ): Promise<Result<{ id: string }>> {
        const all = await this.repo.templates(ctx.company.id, null);
        const found = all.find((x) => x.id === t.id);
        if (!found) return fail("not_found", "We couldn't find that template.");
        if (!t.name.trim()) return fail("invalid", "Give the template a name.");
        const sections = normaliseSections(t.sections);
        if (!sections.some((s) => s.on)) return fail("invalid", "Keep at least one section on.");
        return this.repo.saveTemplate(ctx.company.id, ctx.user.id, { ...found, ...t, sections });
    }

    /** A PM's copy of a template for one project (M15.02). */
    async copyForProject(
        ctx: Ctx,
        templateId: string,
        projectId: string,
        edits: { name: string; sections: TemplateSection[]; intro: string | null },
    ): Promise<Result<{ id: string }>> {
        if (!(await this.hooks.canManage(projectId))) return fail("not_allowed", PM_ONLY);
        const source = (await this.repo.templates(ctx.company.id, projectId)).find((x) => x.id === templateId);
        if (!source) return fail("not_found", "We couldn't find that template.");
        if (!edits.name.trim()) return fail("invalid", "Give the template a name.");
        return this.repo.saveTemplate(ctx.company.id, ctx.user.id, {
            ...source,
            projectId,
            sourceId: source.sourceId ?? source.id,
            name: edits.name,
            sections: normaliseSections(edits.sections),
            intro: edits.intro,
        });
    }

    /* ------------------------------ List and create (M15.01) ------------------------------ */

    async list(ctx: Ctx, projectId: string) {
        const [reports, templates, canManage] = await Promise.all([
            this.repo.list(projectId),
            this.templates(ctx.company.id, projectId),
            this.hooks.canManage(projectId),
        ]);
        const today = todayIn(ctx.company.timezone ?? null);
        const periods = Object.fromEntries(
            await Promise.all(templates.map(async (t) => [t.id, defaultPeriod(t.key, today, await this.repo.lastEnd(projectId, t.key))] as const)),
        );
        return { reports, templates, canManage, periods };
    }

    listForCompany(companyId: string) {
        return this.repo.listForCompany(companyId);
    }

    private async factsFor(ctx: Ctx, projectId: string, period: { start: string; end: string }): Promise<ReportFacts> {
        const [raw, live] = await Promise.all([this.repo.facts(projectId, period), this.hooks.liveFacts(ctx, projectId)]);
        return { ...raw, ...live, asOf: new Date().toISOString(), today: todayIn(ctx.company.timezone ?? null) };
    }

    async create(ctx: Ctx, projectId: string, input: { templateId: string; start: string; end: string }): Promise<Result<{ id: string }>> {
        if (!iso.test(input.start) || !iso.test(input.end) || input.end < input.start) return fail("invalid", "Pick a period that ends on or after it starts.");
        if (!(await this.hooks.canManage(projectId))) return fail("not_allowed", PM_ONLY);
        const t = (await this.templates(ctx.company.id, projectId)).find((x) => x.id === input.templateId);
        if (!t) return fail("not_found", "We couldn't find that template.");
        const facts = await this.factsFor(ctx, projectId, { start: input.start, end: input.end });
        const r = await this.repo.create(ctx.company.id, ctx.user.id, {
            projectId,
            templateId: t.id,
            templateKey: t.key,
            title: t.name,
            audience: t.audience,
            periodStart: input.start,
            periodEnd: input.end,
            version: 1,
            parentId: null,
            intro: t.intro,
            showLogo: t.showLogo,
            summary: null,
            summaryAi: false,
            sections: buildSections(t.sections, facts, t.audience, { start: input.start, end: input.end }),
        });
        if (r.ok) await this.history.recordEvent({ companyId: ctx.company.id, projectId, changedBy: ctx.user.id }, "report", r.data.id, "created", t.name);
        return r;
    }

    /* ------------------------------ The editor (M15.03) ------------------------------ */

    async view(ctx: Ctx, id: string): Promise<ReportView | null> {
        const report = await this.repo.get(id);
        if (!report) return null;
        const [project, canManage, ai, all, people] = await Promise.all([
            this.hooks.project(report.projectId),
            this.hooks.canManage(report.projectId),
            this.ai.status(ctx.company.id),
            this.repo.list(report.projectId),
            this.hooks.people(report.projectId),
        ]);
        if (!project) return null;
        const problems = report.status === "draft" && canManage ? await this.problems(ctx, report) : [];
        const open = openProblems(problems, report.accepted);
        const chain = all.filter((r) => r.templateKey === report.templateKey && r.periodStart === report.periodStart && r.periodEnd === report.periodEnd);
        return {
            report,
            projectName: project.name,
            canManage: canManage && !project.archivedAt,
            problems,
            open,
            shareBlock: report.status === "draft" ? shareBlock(report.audience, report.verifiedAt, open) : null,
            aiAvailable: ai.available,
            people,
            versions: chain.map((r) => ({ id: r.id, version: r.version, status: r.status, sharedAt: r.sharedAt })).sort((a, b) => b.version - a.version),
        };
    }

    private async problems(ctx: Ctx, report: ReportRecord) {
        const facts = await this.factsFor(ctx, report.projectId, { start: report.periodStart, end: report.periodEnd });
        const fresh = buildSections(builtKeys(report.sections), facts, report.audience, { start: report.periodStart, end: report.periodEnd });
        return verifyProblems(report, fresh, facts);
    }

    private async draft(id: string): Promise<Result<ReportRecord>> {
        const r = await this.repo.get(id);
        if (!r) return fail("not_found", NOT_FOUND);
        if (r.status !== "draft") return fail("frozen", FROZEN);
        if (!(await this.hooks.canManage(r.projectId))) return fail("not_allowed", PM_ONLY);
        return ok(r);
    }

    /** Edit a section's paragraph or the summary: what the PM writes is theirs, never marked AI drafted. */
    async editText(ctx: Ctx, id: string, key: ReportSectionKey | "summary" | "intro", text: string | null): Promise<Result<null>> {
        const found = await this.draft(id);
        if (!found.ok) return found;
        const t = text?.trim() ? text.trim().slice(0, key === "summary" ? 4000 : 2000) : null;
        if (key === "summary") return this.repo.update(id, { summary: t, summaryAi: false });
        if (key === "intro") return this.repo.update(id, { intro: t });
        const sections = found.data.sections.map((s) => (s.key === key ? { ...s, narrative: t, narrativeAi: false } : s));
        return this.repo.update(id, { sections });
    }

    /** Keep the AI drafted text as it is: it counts as reviewed. */
    async keepAi(ctx: Ctx, id: string, key: ReportSectionKey | "summary"): Promise<Result<null>> {
        const found = await this.draft(id);
        if (!found.ok) return found;
        if (key === "summary") return this.repo.update(id, { summaryAi: false });
        return this.repo.update(id, { sections: found.data.sections.map((s) => (s.key === key ? { ...s, narrativeAi: false } : s)) });
    }

    /**
     * Draft narrative (AI, optional): from each section's own lines only. It fills paragraphs the PM hasn't written,
     * marked AI drafted until kept or edited. Without AI the PM writes their own.
     */
    async draftNarrative(ctx: Ctx, id: string): Promise<Result<{ filled: number }>> {
        const found = await this.draft(id);
        if (!found.ok) return found;
        const r = found.data;
        const result = await this.ai.askJSON(
            { companyId: ctx.company.id, userId: ctx.user.id, feature: "report_narrative", inputRef: id, projectId: r.projectId },
            { system: NARRATIVE_SYSTEM, prompt: narrativePrompt(r.title, r.audience, r.sections), schema: narrativeSchema, maxTokens: 2500 },
        );
        if (!result.ok) return fail("ai_unavailable", `${result.message} You can write the paragraphs yourself.`);
        const out = checkNarrative(
            result.data,
            r.sections.map((s) => s.key),
        );
        let filled = 0;
        const sections = r.sections.map((s) => {
            const text = out.sections[s.key];
            if (!text || (s.narrative && !s.narrativeAi)) return s;
            filled++;
            return { ...s, narrative: text, narrativeAi: true };
        });
        const summary = out.summary && (!r.summary || r.summaryAi) ? out.summary : null;
        if (summary) filled++;
        if (!filled) return fail("ai_empty", "AI had nothing to add. Write the paragraphs yourself.");
        const saved = await this.repo.update(id, { sections, ...(summary ? { summary, summaryAi: true } : {}) });
        return saved.ok ? ok({ filled }) : saved;
    }

    /** Refresh: sections rebuilt from current data; paragraphs stay. Verify starts again. */
    async refresh(ctx: Ctx, id: string): Promise<Result<null>> {
        const found = await this.draft(id);
        if (!found.ok) return found;
        const r = found.data;
        const facts = await this.factsFor(ctx, r.projectId, { start: r.periodStart, end: r.periodEnd });
        const fresh = buildSections(builtKeys(r.sections), facts, r.audience, { start: r.periodStart, end: r.periodEnd });
        const sections = [
            ...fresh.map((s) => {
                const old = r.sections.find((x) => x.key === s.key);
                return { ...s, narrative: old?.narrative ?? null, narrativeAi: old?.narrativeAi ?? false };
            }),
            // Insights the PM added stay; adding one again brings its current numbers.
            ...r.sections.filter((s) => s.key === "insights"),
        ];
        return this.repo.update(id, { sections, generatedAt: new Date().toISOString(), accepted: [], verifiedAt: null, verifiedBy: null });
    }

    async accept(ctx: Ctx, id: string, key: string): Promise<Result<null>> {
        const found = await this.draft(id);
        if (!found.ok) return found;
        const problem = (await this.problems(ctx, found.data)).find((p) => p.key === key);
        if (!problem) return ok(null);
        if (!problem.acceptable) return fail("invalid", "AI drafted text can't be accepted as it is: keep it or edit it.");
        return this.repo.update(id, { accepted: [...new Set([...found.data.accepted, key])] });
    }

    /** Mark verified once every problem is fixed or accepted (M15.03 step 3). */
    async verify(ctx: Ctx, id: string): Promise<Result<null>> {
        const found = await this.draft(id);
        if (!found.ok) return found;
        const open = openProblems(await this.problems(ctx, found.data), found.data.accepted);
        if (open.length)
            return fail("open_problems", `${open.length} ${open.length === 1 ? "thing needs" : "things need"} your attention first: ${open[0].text}`);
        const r = await this.repo.update(id, { verifiedAt: new Date().toISOString(), verifiedBy: ctx.user.id });
        if (r.ok)
            await this.history.recordEvent(
                { companyId: ctx.company.id, projectId: found.data.projectId, changedBy: ctx.user.id },
                "report",
                id,
                "verified",
                found.data.title,
            );
        return r;
    }

    /** Add to report (M15.05): an insight joins the report's Insights section only when the PM chooses it. */
    async addInsight(ctx: Ctx, id: string, insight: { key: string; title: string; lines: ReportSection["lines"] }): Promise<Result<null>> {
        const found = await this.draft(id);
        if (!found.ok) return found;
        const r = found.data;
        const existing = r.sections.find((s) => s.key === "insights");
        // Adding the same insight again replaces it with the current numbers.
        const others = existing ? removeInsightLines(existing.lines, insight.title) : [];
        const section: ReportSection = {
            key: "insights",
            title: "Insights",
            asOf: new Date().toISOString(),
            lines: [...others, ...insight.lines],
            narrative: existing?.narrative ?? null,
            narrativeAi: existing?.narrativeAi ?? false,
        };
        const sections = existing ? r.sections.map((s) => (s.key === "insights" ? section : s)) : [...r.sections, section];
        return this.repo.update(id, { sections });
    }

    async remove(ctx: Ctx, id: string): Promise<Result<{ projectId: string }>> {
        const found = await this.draft(id);
        if (!found.ok) return found;
        const r = await this.repo.remove(id);
        return r.ok ? ok({ projectId: found.data.projectId }) : r;
    }

    /** A shared report is frozen; a new version is a draft copy to edit, refresh and share again (M15.04 step 3). */
    async newVersion(ctx: Ctx, id: string): Promise<Result<{ id: string }>> {
        const r = await this.repo.get(id);
        if (!r) return fail("not_found", NOT_FOUND);
        if (r.status !== "shared") return fail("invalid", "This report is still a draft: edit it directly.");
        if (!(await this.hooks.canManage(r.projectId))) return fail("not_allowed", PM_ONLY);
        const chain = (await this.repo.list(r.projectId)).filter(
            (x) => x.templateKey === r.templateKey && x.periodStart === r.periodStart && x.periodEnd === r.periodEnd,
        );
        if (chain.some((x) => x.status === "draft")) return fail("exists", "A new version is already being edited. Open it from Versions.");
        return this.repo.create(ctx.company.id, ctx.user.id, {
            ...r,
            version: Math.max(...chain.map((x) => x.version)) + 1,
            parentId: r.id,
        });
    }

    /* ------------------------------ Share (M15.04) ------------------------------ */

    /**
     * Share with project members, client users and external contacts. Client reports must be verified and have no
     * unreviewed AI text; internal reports may go unverified (labelled) and only to members. Members and client users
     * see it in Hourswise and get an email; external contacts get it by email as a PDF. The report is then frozen.
     */
    async share(
        ctx: Ctx,
        id: string,
        input: { memberIds: string[]; clientIds: string[]; externalIds: string[] },
    ): Promise<Result<{ emailed: number; failed: number }>> {
        const found = await this.draft(id);
        if (!found.ok) return found;
        const r = found.data;
        const open = openProblems(await this.problems(ctx, r), r.accepted);
        const block = shareBlock(r.audience, r.verifiedAt, open);
        if (block) return fail("not_ready", block);
        if (r.audience === "internal" && (input.clientIds.length || input.externalIds.length))
            return fail("invalid", "Internal reports go to project members only.");
        const people = await this.hooks.people(r.projectId);
        const pick = <T extends { email: string | null }>(ids: string[], from: T[], key: (p: T) => string) =>
            ids.map((i) => from.find((p) => key(p) === i)).filter((p): p is T => !!p);
        const members = pick(input.memberIds, people.members, (p) => p.userId);
        const clients = pick(input.clientIds, people.clients, (p) => p.userId);
        const externals = pick(input.externalIds, people.externals, (p) => p.id);
        if (members.length + clients.length + externals.length === 0) return fail("invalid", "Choose who should get the report.");
        if (externals.some((e) => !e.email)) return fail("invalid", "An external contact has no email address. Add it in Stakeholders first.");
        const recipients: ReportRecipient[] = [
            ...members.map((m) => ({ userId: m.userId, name: m.name, email: m.email, kind: "member" as const })),
            ...clients.map((c) => ({ userId: c.userId, name: c.name, email: c.email, kind: "client" as const })),
            ...externals.map((e) => ({ userId: null, name: e.name, email: e.email, kind: "external" as const })),
        ];
        const shared = await this.repo.share(id, r.projectId, ctx.company.id, ctx.user.id, recipients);
        if (!shared.ok) return shared as Result<never>;
        const project = await this.hooks.project(r.projectId);
        const label = `${r.title}: ${project?.name ?? "project"}`;
        const tell = (to: string[], link: string, reason: string) =>
            to.length
                ? this.notifications.notify(sender(ctx), {
                      type: "report_shared",
                      recipients: to,
                      projectId: r.projectId,
                      title: `New report: ${label}`,
                      body: r.summary?.slice(0, 600) ?? null,
                      link,
                      actionLabel: "Read the report",
                      reason,
                      inApp: true,
                      email: true,
                  })
                : null;
        await tell(
            members.map((m) => m.userId),
            `/projects/${r.projectId}/reports/${id}`,
            "you are on this project",
        );
        await tell(
            clients.map((c) => c.userId),
            `/portal/projects/${r.projectId}?tab=reports`,
            "you are a client contact on this project",
        );
        let emailed = 0;
        let failedCount = 0;
        if (externals.length) {
            const pdf = await this.pdf(ctx, id);
            if (!pdf.ok) failedCount = externals.length;
            else {
                const content = Buffer.from(pdf.data.bytes).toString("base64");
                for (const e of externals) {
                    const sent = await this.mailer.send({
                        to: e.email!,
                        fromName: `${ctx.user.fullName ?? ctx.user.email} (${ctx.company.name})`,
                        replyTo: ctx.user.email,
                        subject: label,
                        html: wrapEmail(
                            ctx.company.name,
                            `<p style="margin:0 0 12px;color:#101828;font-size:15px">Hello ${escapeHtml(e.name)},</p><p style="margin:0;color:#475467;font-size:15px;line-height:22px">The latest report is attached as a PDF.</p>`,
                        ),
                        text: `Hello ${e.name},\n\nThe latest report is attached as a PDF.`,
                        attachments: [{ filename: pdf.data.fileName, content, contentType: "application/pdf", encoding: "base64" }],
                    });
                    if (sent.ok) emailed++;
                    else failedCount++;
                }
            }
        }
        await this.history.recordEvent(
            { companyId: ctx.company.id, projectId: r.projectId, changedBy: ctx.user.id },
            "report",
            id,
            "shared",
            `${recipients.length} recipients`,
        );
        return ok({ emailed, failed: failedCount });
    }

    /** The report as a PDF: for external contacts, and for the PM to download. */
    async pdf(ctx: Ctx, id: string): Promise<Result<{ bytes: Uint8Array; fileName: string }>> {
        const r = await this.repo.get(id);
        if (!r) return fail("not_found", NOT_FOUND);
        const project = await this.hooks.project(r.projectId);
        const bytes = await reportPdf({
            workspace: ctx.company.name,
            project: project?.name ?? "Project",
            title: r.title,
            periodStart: r.periodStart,
            periodEnd: r.periodEnd,
            sharedAt: r.sharedAt,
            verified: !!r.verifiedAt,
            audience: r.audience,
            intro: r.intro,
            summary: r.summary,
            sections: r.sections,
        });
        const fileName = `${(project?.name ?? "Report").replace(/[^\p{L}\p{N} _.-]/gu, "")} ${r.title} ${r.periodEnd}.pdf`.replace(/\s+/g, " ");
        return ok({ bytes, fileName });
    }

    /** Shared client reports in the portal (M14.06). */
    portalReports(projectId: string, as: string | null = null) {
        return this.repo.portalReports(projectId, as);
    }
}

/** The template sections a report was built from (insights are added by hand, never rebuilt). */
const builtKeys = (sections: readonly ReportSection[]) =>
    sections.filter((s) => (SECTION_KEYS as readonly string[]).includes(s.key)).map((s) => ({ key: s.key as (typeof SECTION_KEYS)[number], on: true }));

/** An insight's lines: its headline line, then its evidence lines (which carry no title), until the next headline. */
const removeInsightLines = (lines: ReportSection["lines"], title: string) => {
    const out: ReportSection["lines"] = [];
    let skipping = false;
    for (const l of lines) {
        const headline =
            /^[A-Z][a-z ]+: /.test(l.text) &&
            ["Recurring delays", "Estimate accuracy", "Scope growth", "Client responsiveness", "Update health"].some((t) => l.text.startsWith(`${t}: `));
        if (headline) skipping = l.text.startsWith(`${title}: `);
        if (!skipping) out.push(l);
    }
    return out;
};

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
