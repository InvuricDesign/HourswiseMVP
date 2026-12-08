import type { CompanyRecord } from "@/server/domain/company";
import {
    ASSISTANT_SYSTEM,
    type Brief,
    type BriefInput,
    NEXT_STEPS_SYSTEM,
    type NextStep,
    SUMMARY_SYSTEM,
    assistantSchema,
    briefAsText,
    buildBrief,
    fingerprint,
    nextStepsSchema,
    searchBrief,
    stepCandidates,
    stepLink,
} from "@/server/domain/insights";
import type { WorkspaceRole } from "@/server/domain/people";
import type { AssistantMessage, InsightRepository } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import type { AIService } from "@/server/services/ai-service";

export type Viewer = { userId: string; company: CompanyRecord; role: WorkspaceRole };

/** Everything a brief needs, plus the plan state that next step rules read. */
export type InsightInput = BriefInput & { approved: boolean; flagged: string[] };

/** Loads a project's stored data for one viewer; null when they can't see the project. */
export type InsightLoader = (projectId: string, viewer: Viewer) => Promise<InsightInput | null>;

export type SummaryView = { content: string | null; createdAt: string | null; outOfDate: boolean; ai: { available: boolean; message: string | null } };
export type StepView = NextStep & { href: string };
export type NextStepsView = {
    steps: StepView[];
    byAi: boolean;
    outOfDate: boolean;
    createdAt: string | null;
    ai: { available: boolean; message: string | null };
};
export type AssistantAnswer = { question: AssistantMessage; answer: AssistantMessage };

const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
const NOT_FOUND = "I couldn't find that in this project.";

/**
 * The AI summary (M05.06), the project assistant (M05.07) and next steps (M05.08).
 * All three answer from one brief of stored project data, never from the files again, and only
 * with what the viewer may see. Every AI call goes through AIService; each has a route without AI.
 */
export class ProjectInsightService {
    constructor(
        private readonly ai: AIService,
        private readonly store: InsightRepository,
        private readonly load: InsightLoader,
        private readonly now: () => Date = () => new Date(),
    ) {}

    private async brief(projectId: string, viewer: Viewer) {
        const input = await this.load(projectId, viewer);
        return input ? { input, brief: buildBrief(input) } : null;
    }

    private async aiState(companyId: string) {
        const s = await this.ai.status(companyId);
        return s.available ? { available: true, message: null } : { available: false, message: s.message };
    }

    /* -------------------------------- Summary -------------------------------- */

    async summary(projectId: string, viewer: Viewer): Promise<SummaryView | null> {
        const [b, saved, ai] = await Promise.all([
            this.brief(projectId, viewer),
            this.store.summary(projectId, viewer.userId),
            this.aiState(viewer.company.id),
        ]);
        if (!b) return null;
        return { content: saved?.content ?? null, createdAt: saved?.createdAt ?? null, outOfDate: !!saved && saved.inputHash !== b.brief.hash, ai };
    }

    /** Writes (or rewrites) the summary on request; the last one is kept so the next can say what moved. */
    async generateSummary(projectId: string, viewer: Viewer): Promise<Result<SummaryView>> {
        const b = await this.brief(projectId, viewer);
        if (!b) return fail("not_found", "We couldn't find that project.");
        const last = await this.store.summary(projectId, viewer.userId);
        const prompt = [
            `Today is ${b.input.today}.`,
            "Facts:",
            briefAsText(b.brief),
            last ? `\nLast summary (${last.createdAt.slice(0, 10)}):\n${last.content}` : "",
        ].join("\n");
        const res = await this.ai.askText(
            { companyId: viewer.company.id, userId: viewer.userId, feature: "project_summary", inputRef: projectId, projectId },
            { system: SUMMARY_SYSTEM, prompt, maxTokens: 700, timeoutMs: 60_000 },
        );
        if (!res.ok) return fail(res.reason, res.message);
        const content = cleanLines(res.data);
        if (!content) return fail("empty", "AI didn't return a summary. Try again.");
        const saved = await this.store.saveSummary(viewer.company.id, projectId, viewer.userId, content, b.brief.hash);
        if (!saved.ok) return saved;
        return ok({ content, createdAt: this.now().toISOString(), outOfDate: false, ai: { available: true, message: null } });
    }

    /* -------------------------------- Assistant -------------------------------- */

    async thread(projectId: string, viewer: Viewer) {
        const since = new Date(this.now().getTime() - THIRTY_DAYS).toISOString();
        const [messages, ai] = await Promise.all([this.store.messages(projectId, viewer.userId, since), this.aiState(viewer.company.id)]);
        return { messages, ai };
    }

    async ask(projectId: string, viewer: Viewer, question: string): Promise<Result<AssistantAnswer>> {
        const q = question.trim().slice(0, 1000);
        if (!q) return fail("invalid", "Type a question first.");
        const b = await this.brief(projectId, viewer);
        if (!b) return fail("not_found", "We couldn't find that project.");
        const asked = await this.store.addMessage(viewer.company.id, projectId, viewer.userId, { role: "user", content: q, sources: [], fallback: false });
        if (!asked.ok) return asked;

        const since = new Date(this.now().getTime() - THIRTY_DAYS).toISOString();
        const history = (await this.store.messages(projectId, viewer.userId, since)).filter((m) => m.id !== asked.data.id).slice(-6);
        const res = await this.ai.askJSON(
            { companyId: viewer.company.id, userId: viewer.userId, feature: "project_assistant", inputRef: `${projectId}:${q}`, projectId },
            {
                system: ASSISTANT_SYSTEM,
                prompt: [
                    `Today is ${b.input.today}.`,
                    "Facts:",
                    briefAsText(b.brief),
                    history.length
                        ? `\nEarlier in this conversation:\n${history.map((m) => `${m.role === "user" ? "Person" : "You"}: ${m.content}`).join("\n")}`
                        : "",
                    `\nQuestion: ${q}`,
                    'Answer as JSON: {"answer":"","found":true,"sources":["S1"]}',
                ].join("\n"),
                schema: assistantSchema,
                maxTokens: 800,
                timeoutMs: 60_000,
            },
        );

        const reply = res.ok ? fromAi(b.brief, res.data) : fromSearch(b.brief, q, res.message);
        const answered = await this.store.addMessage(viewer.company.id, projectId, viewer.userId, reply);
        if (!answered.ok) return answered;
        return ok({ question: asked.data, answer: answered.data });
    }

    clear(projectId: string, viewer: Viewer) {
        return this.store.clearMessages(projectId, viewer.userId);
    }

    /* -------------------------------- Next steps -------------------------------- */

    /** Shows the saved steps, or the rule based ones when none are saved yet. Never calls AI by itself. */
    async nextSteps(projectId: string, viewer: Viewer): Promise<NextStepsView | null> {
        const [b, saved, ai] = await Promise.all([this.brief(projectId, viewer), this.store.steps(projectId, viewer.userId), this.aiState(viewer.company.id)]);
        if (!b) return null;
        const candidates = stepCandidates(b.input);
        const dismissed = saved?.dismissed ?? {};
        const visible = (s: NextStep) => dismissed[s.key] === undefined || dismissed[s.key] !== situation(s);
        const live = new Set(candidates.map((c) => c.key));
        const chosen = saved?.steps.length ? saved.steps.filter((s) => live.has(s.key)) : candidates;
        const steps = chosen
            .filter(visible)
            .slice(0, 3)
            .map((s) => ({ ...s, href: stepLink(projectId, s.action) }));
        return {
            steps,
            byAi: !!saved?.steps.length,
            outOfDate: !!saved?.steps.length && saved.inputHash !== b.brief.hash,
            createdAt: saved?.createdAt ?? null,
            ai,
        };
    }

    /** AI picks the three that matter most and says why, from the rule based candidates only. */
    async refreshSteps(projectId: string, viewer: Viewer): Promise<Result<NextStepsView>> {
        const b = await this.brief(projectId, viewer);
        if (!b) return fail("not_found", "We couldn't find that project.");
        const saved = await this.store.steps(projectId, viewer.userId);
        const dismissed = saved?.dismissed ?? {};
        const candidates = stepCandidates(b.input).filter((s) => dismissed[s.key] !== situation(s));
        if (!candidates.length) {
            await this.store.saveSteps(viewer.company.id, projectId, viewer.userId, { steps: [], inputHash: b.brief.hash });
            return ok((await this.nextSteps(projectId, viewer))!);
        }
        const res = await this.ai.askJSON(
            { companyId: viewer.company.id, userId: viewer.userId, feature: "project_next_steps", inputRef: projectId, projectId },
            {
                system: NEXT_STEPS_SYSTEM,
                prompt: [
                    `Today is ${b.input.today}.`,
                    "Facts:",
                    briefAsText(b.brief),
                    "\nCandidate steps:",
                    ...candidates.map((c, i) => `[C${i + 1}] ${c.title}. Why: ${c.reason} (source: ${c.source})`),
                ].join("\n"),
                schema: nextStepsSchema,
                maxTokens: 600,
                timeoutMs: 45_000,
            },
        );
        if (!res.ok) return fail(res.reason, res.message);
        const picked: NextStep[] = [];
        for (const s of res.data.steps) {
            const c = candidates[Number(s.candidate.replace(/\D/g, "")) - 1];
            if (c && !picked.some((p) => p.key === c.key)) picked.push({ ...c, reason: s.reason });
        }
        const steps = picked.length ? picked : candidates.slice(0, 3);
        const stored = await this.store.saveSteps(viewer.company.id, projectId, viewer.userId, { steps, inputHash: b.brief.hash });
        if (!stored.ok) return stored;
        return ok((await this.nextSteps(projectId, viewer))!);
    }

    /** Hides a step until its situation changes (a different reason means a new situation). */
    async dismissStep(projectId: string, viewer: Viewer, key: string): Promise<Result<null>> {
        const b = await this.brief(projectId, viewer);
        if (!b) return fail("not_found", "We couldn't find that project.");
        const saved = await this.store.steps(projectId, viewer.userId);
        const step = [...(saved?.steps ?? []), ...stepCandidates(b.input)].find((s) => s.key === key);
        if (!step) return ok(null);
        return this.store.saveSteps(viewer.company.id, projectId, viewer.userId, { dismissed: { ...(saved?.dismissed ?? {}), [key]: situation(step) } });
    }
}

/** A step's situation, worked out from its rule reason (not the AI wording), so rewording never revives it. */
function situation(s: NextStep) {
    return fingerprint(`${s.key}|${s.source}|${s.title}`);
}

function cleanLines(text: string) {
    return text
        .split("\n")
        .map((l) =>
            l
                .replace(/^\s*[-*•]\s*/, "")
                .replace(/\s[–—-]\s/g, ", ")
                .trim(),
        )
        .filter(Boolean)
        .slice(0, 8)
        .join("\n");
}

function sourcesOf(brief: Brief, ids: string[]) {
    const byId = new Map(brief.facts.map((f) => [f.id, f]));
    const seen = new Set<string>();
    return ids
        .map((id) => byId.get(id.trim().toUpperCase()))
        .filter((f): f is NonNullable<typeof f> => !!f && !seen.has(f.source + f.link) && !!seen.add(f.source + f.link))
        .map((f) => ({ id: f.id, source: f.source, link: f.link }));
}

function fromAi(brief: Brief, data: { answer: string; found: boolean; sources: string[] }): Omit<AssistantMessage, "id" | "createdAt"> {
    const sources = sourcesOf(brief, data.sources);
    // An answer that claims to know but cites nothing from the project is not trusted.
    if (!data.found || !sources.length) return { role: "assistant", content: data.found ? NOT_FOUND : data.answer || NOT_FOUND, sources: [], fallback: false };
    return { role: "assistant", content: data.answer, sources, fallback: false };
}

function fromSearch(brief: Brief, question: string, why: string): Omit<AssistantMessage, "id" | "createdAt"> {
    const hits = searchBrief(brief, question);
    if (!hits.length) return { role: "assistant", content: `${why} I searched the project and found nothing that matches.`, sources: [], fallback: true };
    return {
        role: "assistant",
        content: `${why} These project records match your question:\n${hits.map((h) => h.text).join("\n")}`,
        sources: hits.map((h) => ({ id: h.id, source: h.source, link: h.link })),
        fallback: true,
    };
}
