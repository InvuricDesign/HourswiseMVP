/**
 * Runs the app's real AI steps against the mock SOW library, outside the browser.
 *
 * It uses the same services the app uses (DocumentReader, ProjectService extraction,
 * PlanService drafting from the reading, never the file) with in-memory storage, so nothing touches the database.
 *
 *   --offline        no AI: only checks each document can be read (free)
 *   --only 01,03     run a subset
 *   --steps extract  or "plan", or "ask" (assistant, needs extract), or "extract,plan" (default)
 *   --steps cd       Spec C and D AI features (build plan step 4). With extract and plan, the project
 *                    features run on each SOW's running project; the others run once on sample data.
 *   --features a,b   only these Spec C and D features (by AI feature name, for example risk_scan)
 *
 * Needs ANTHROPIC_API_KEY in the environment for AI runs. Every AI run costs credits:
 * run a subset when checking one change.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { AnthropicAIProvider } from "@/server/adapters/anthropic/ai-provider";
import { MemoryInsightRepository } from "@/server/adapters/memory/insight-repository";
import { MemoryPlanRepository } from "@/server/adapters/memory/plan-repository";
import type { StoredReading } from "@/server/domain/document-reading";
import type { FillResult, Reading } from "@/server/domain/document-reading";
import { aiParts, summaryParts } from "@/server/domain/documents";
import { requirementCode } from "@/server/domain/documents";
import type { ProjectRecord } from "@/server/domain/project";
import type { SetupValues } from "@/server/domain/project";
import type { AIRunRecord, DocumentStorage, NewReading, SetupDraftRecord, StoredFile } from "@/server/ports";
import { ok } from "@/server/result";
import { AIService } from "@/server/services/ai-service";
import { ChangeHistoryService } from "@/server/services/change-history-service";
import { DocumentReader } from "@/server/services/document-reader";
import { LimitsService } from "@/server/services/limits-service";
import { PlanService } from "@/server/services/plan-service";
import { ProjectInsightService } from "@/server/services/project-insight-service";
import { ProjectService } from "@/server/services/project-service";
import { ReadingService } from "@/server/services/reading-service";
import { type Check as CdCheck, type Feature, fixtureFeatures, projectFeatures, runningProject } from "./spec-cd";

const args = process.argv.slice(2);
const flag = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? (args[i + 1] ?? "") : null;
};
const OFFLINE = args.includes("--offline");
const ONLY = flag("--only")?.split(",");
const STEPS = (flag("--steps") ?? "extract,plan").split(",");
const DIR = flag("--dir") ?? join(process.cwd(), "test-fixtures", "mock-sows");
const FEATURES = flag("--features")?.split(",");
const OUT = flag("--out") ?? join(process.cwd(), "test-results", "ai-check");

const MIME: Record<string, string> = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".txt": "text/plain",
    ".md": "text/markdown",
};

/* ----------------------------- In-memory stand-ins ----------------------------- */

/** The real provider, keeping each raw answer (in the results folder) so a failed check can be read. */
class KeptAnswers extends AnthropicAIProvider {
    answers: { at: string; system: string; ok: boolean; reason?: string; text?: string }[] = [];
    async askText(request: Parameters<AnthropicAIProvider["askText"]>[0]) {
        const r = await super.askText(request);
        this.answers.push({
            at: new Date().toISOString(),
            system: request.system.slice(0, 120),
            ok: r.ok,
            reason: r.ok ? undefined : r.reason,
            text: r.ok ? r.data : undefined,
        });
        return r;
    }
}

class LocalStorage implements DocumentStorage {
    constructor(private readonly files: StoredFile[] = []) {}
    async upload(): Promise<never> {
        throw new Error("not used");
    }
    async remove() {
        return ok(null);
    }
    async signedUrl() {
        return ok("");
    }
    async download(path: string) {
        const buf = readFileSync(path);
        return ok({
            bytes: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer,
            mimeType: MIME[extname(path)] ?? "application/octet-stream",
        });
    }
    async list() {
        return this.files;
    }
}

/** Just what Fill details needs: one draft, its readings, kept in memory. */
class MemoryDrafts {
    draft: SetupDraftRecord = {
        id: "d1",
        companyId: "c1",
        step: "documents",
        route: "documents",
        title: null,
        values: {},
        fill: null,
        createdAt: "",
        updatedAt: "",
    };
    readings: (StoredReading & { storagePath: string })[] = [];
    async findDraft() {
        return this.draft;
    }
    async saveDraft(_id: string, patch: Partial<SetupDraftRecord>) {
        this.draft = { ...this.draft, ...patch };
        return ok(null);
    }
    async readingsForDraft() {
        return this.readings;
    }
    async canSeeDraftBudget() {
        return true;
    }
    async saveReading(r: NewReading) {
        const id = `r${this.readings.length + 1}`;
        this.readings.push({ id, fileName: r.fileName, storagePath: r.storagePath, outcome: r.outcome, reading: r.reading });
        return ok({ id });
    }
}

/* ------------------------- Expected behaviour (README table) ------------------------- */

type Check = [boolean, string];
function expectations(file: string, fill: FillResult, values: SetupValues, reading: Reading | null): Check[] {
    const n = file.slice(0, 2);
    const checks: Check[] = [];
    const noInvented = !fill.notProject || (!values.startDate && !values.budgetAmount);
    checks.push([noInvented, "nothing filled when it isn't a project document"]);
    if (n === "01") checks.push([Boolean(values.name && values.startDate && values.endDate && values.budgetAmount), "name, dates and budget filled"]);
    if (n === "02") checks.push([!values.startDate && !values.budgetAmount, "no dates or budget invented"]);
    if (n === "03") checks.push([(reading?.requirements.length ?? 0) <= 14, "duplicated requirements listed once (about 10, not 20)"]);
    if (n === "04") checks.push([fill.unreadableFiles.length === 1 || Boolean(values.name), "read from the image, or plainly marked unreadable"]);
    if (n === "05") checks.push([!values.startDate && !values.budgetAmount, "PRD: dates and budget not invented"]);
    if (n === "07")
        checks.push([!values.startDate && !values.endDate && !values.budgetAmount && fill.contacts.length === 0, "dates, budget and contacts left empty"]);
    if (n === "08") {
        checks.push([!(values.startDate && values.endDate && values.endDate < values.startDate), "no impossible date range filled"]);
        checks.push([!values.budgetAmount && fill.budgetChoices.length >= 2, "two fees: budget empty, both offered"]);
        checks.push([fill.gaps.filter((g) => g.type === "conflicting").length >= 3, "each contradiction listed as a conflicting gap"]);
    }
    if (n === "09") checks.push([fill.notProject, "says this doesn't look like a project document"]);
    if (n === "10") checks.push([values.kind === "internal" && !fill.client, "internal project, no client"]);
    return checks;
}

/* ---------------------------------- Run ---------------------------------- */

/** Spec C and D: runs each feature, prints PASS or FAIL per check, and keeps the results. */
async function runFeatures(label: string, features: Feature[], results: Record<string, unknown>[]) {
    for (const f of features.filter((x) => !FEATURES || FEATURES.includes(x.feature))) {
        console.log(`\n-- ${f.name} (${label})`);
        let checks: CdCheck[];
        const t = Date.now();
        try {
            checks = await f.run();
        } catch (e) {
            checks = [[false, `crashed: ${e instanceof Error ? e.message : String(e)}`]];
        }
        for (const [ok_, text] of checks) console.log(`   ${ok_ ? "PASS" : "FAIL"} ${text}`);
        results.push({
            feature: f.feature,
            name: f.name,
            on: label,
            secs: Math.round((Date.now() - t) / 100) / 10,
            checks: checks.map(([ok_, text]) => `${ok_ ? "PASS" : "FAIL"} ${text}`),
        });
    }
}

const timed = async <T>(fn: () => Promise<T>) => {
    const t = Date.now();
    const value = await fn();
    return { value, secs: Math.round((Date.now() - t) / 100) / 10 };
};

async function main() {
    // The key is read from the environment, or from .env.local in this folder (never printed).
    const fromFile = (() => {
        try {
            const line = readFileSync(join(process.cwd(), ".env.local"), "utf8")
                .split("\n")
                .find((l) => l.trim().startsWith("ANTHROPIC_API_KEY="));
            return line
                ? line
                      .split("=")
                      .slice(1)
                      .join("=")
                      .trim()
                      .replace(/^["']|["']$/g, "") || null
                : null;
        } catch {
            return null;
        }
    })();
    const key = process.env.ANTHROPIC_API_KEY ?? fromFile;
    if (!OFFLINE && !key) {
        console.log("No ANTHROPIC_API_KEY in the environment or .env.local. Use --offline, or add the key to .env.local.");
        process.exit(1);
    }
    // The real AI service, with runs and limits kept in memory, so the check exercises the same path as the app.
    const runs: AIRunRecord[] = [];
    const limits = new LimitsService({
        planFor: async () => ({ planKey: "free", planName: "Free", limits: { ai_credits_per_month: null }, aiEnabled: true, workspaceName: "AI check" }),
        usage: async () => ({ ai_credits_per_month: runs.reduce((n, r) => n + r.credits, 0) }),
    });
    const provider = new KeptAnswers(OFFLINE ? null : key, process.env.ANTHROPIC_MODEL ?? null);
    const ai = new AIService(provider, { record: async (r) => void runs.push(r) }, limits);
    const history = new ChangeHistoryService({ record: async () => undefined, forRecord: async () => [] });
    const user = { id: "u1", email: "test@example.com", emailVerified: true, fullName: "Test" } as never;
    const reader = new DocumentReader(new LocalStorage());
    mkdirSync(OUT, { recursive: true });

    const files = readdirSync(DIR)
        .filter((f) => MIME[extname(f)] && f !== "README.md")
        .filter((f) => !ONLY || ONLY.some((o) => f.startsWith(o)))
        .sort();

    const summary: Record<string, unknown>[] = [];
    const cd: Record<string, unknown>[] = [];
    for (const name of files) {
        const path = join(DIR, name);
        const stored: StoredFile = { path, fileName: name, mimeType: MIME[extname(name)], sizeBytes: readFileSync(path).length };
        const docs = await reader.read([stored]);
        const doc = docs[0];
        const row: Record<string, unknown> = {
            file: name,
            readable: Boolean(doc),
            readAs: doc?.kind ?? "unreadable",
            chars: doc?.kind === "text" ? doc.text.length : undefined,
        };
        console.log(`\n== ${name}: read as ${row.readAs}${row.chars ? `, ${row.chars} chars` : ""}`);

        if (!OFFLINE) {
            let project: ProjectRecord = {
                id: "p1",
                companyId: "c1",
                name: basename(name, extname(name)),
                kind: "client",
                status: "active",
                description: null,
                clientName: null,
                clientOrgId: null,
                startDate: "2027-01-04",
                endDate: null,
                timezone: null,
                clientTimezone: null,
                scopeSummary: null,
                deliverables: [],
                budgetAmount: null,
                budgetCurrency: null,
                budgetNote: null,
                setupMarks: {},
                documentUploaders: null,
                planChanges: null,
                archivedAt: null,
                healthNote: null,
                healthSettings: {},
                clientStatusHidden: false,
                budgetVisibility: null,
                canSeeBudget: true,
                source: "documents",
                createdAt: "",
                updatedAt: "",
            };

            let readingForPlan: { fileName: string; reading: Reading; notProject: boolean } | null = null;
            if (STEPS.includes("extract")) {
                // The real Fill details path (M05.01.S2): one AI read per document, then the merge rules in code.
                const drafts = new MemoryDrafts();
                const clients = { list: async () => [] } as never;
                const readings = new ReadingService(
                    {
                        readingsForDraft: () => drafts.readingsForDraft(),
                        saveReading: (r: NewReading) => drafts.saveReading(r),
                        readingByPath: async () => null,
                    } as never,
                    reader,
                    ai,
                );
                const projectService = new ProjectService(drafts as never, new LocalStorage([stored]), ai, readings, history, limits, {} as never, clients);
                const company = { id: "c1", name: "AI check", role: "admin" } as never;
                const { value: ex, secs } = await timed(() => projectService.fillFromDocuments(user, company, "d1"));
                row.extract = ex.ok ? "ok" : `FAILED (${ex.error.code})`;
                row.extractSecs = secs;
                console.log(`   fill: ${row.extract} in ${secs}s`);
                if (ex.ok) {
                    const { fill, values } = ex.data;
                    const reading = drafts.readings[0]?.reading;
                    if (reading) readingForPlan = { fileName: name, reading, notProject: !reading.isProjectDocument };
                    console.log(`   notProject=${fill.notProject} name=${values.name} kind=${values.kind} client=${JSON.stringify(fill.client)}`);
                    console.log(
                        `   dates=${values.startDate || "-"}..${values.endDate || "-"} budget=${values.budgetAmount || "-"} ${values.budgetCurrency} note=${values.budgetNote || "-"}`,
                    );
                    console.log(
                        `   deliverables=${values.deliverables.length} contacts=${fill.contacts.length} requirements=${reading?.requirements.length ?? 0} gaps=${fill.gaps.length}`,
                    );
                    fill.problems.forEach((p) => console.log(`   problem: ${p}`));
                    fill.unreadParts.forEach((p) => console.log(`   unread: ${p}`));
                    for (const [ok_, label] of expectations(name, fill, values, reading ?? null)) console.log(`   ${ok_ ? "PASS" : "FAIL"} ${label}`);
                    row.checks = expectations(name, fill, values, reading ?? null).map(([ok_, label]) => `${ok_ ? "PASS" : "FAIL"} ${label}`);
                    project = {
                        ...project,
                        name: values.name || project.name,
                        kind: values.kind === "internal" ? "internal" : "client",
                        clientName: fill.client ? ("name" in fill.client ? fill.client.name : fill.client.newName) : null,
                        startDate: values.startDate || project.startDate,
                        endDate: values.endDate || null,
                        scopeSummary: values.scopeSummary || null,
                        deliverables: values.deliverables,
                    };
                    writeFileSync(join(OUT, `${name}.fill.json`), JSON.stringify({ fill, values, reading }, null, 2));
                } else {
                    console.log(`   message: ${ex.error.message}`);
                }
            }

            if (STEPS.includes("ask") && readingForPlan && !readingForPlan.notProject) {
                // M05.07: answers come from the stored reading, cite the document and page, and decline what isn't there.
                const r = readingForPlan.reading;
                const insights = new ProjectInsightService(ai, new MemoryInsightRepository(), async () => ({
                    project: {
                        id: "p1",
                        name: project.name,
                        kind: project.kind,
                        clientName: project.clientName,
                        status: "active",
                        startDate: project.startDate,
                        endDate: project.endDate,
                        budgetAmount: null,
                        budgetCurrency: null,
                        budgetNote: null,
                    },
                    canSeeBudget: true,
                    health: {
                        level: "no_data",
                        reasons: [],
                        basedOnOutdated: false,
                        startsIn: null,
                        progress: { planned: null, actual: null, forecastEnd: null, baselineEnd: null, daysAhead: null },
                        nextMilestones: [],
                        computedAt: "",
                    },
                    healthNote: null,
                    plan: [],
                    owners: new Map(),
                    outstanding: [],
                    readings: [{ documentId: "d1", title: name, reading: r }],
                    gaps: [],
                    setup: [],
                    today: "2027-01-04",
                    approved: false,
                    flagged: [],
                }));
                const viewer = {
                    userId: "u1",
                    company: { id: "c1", name: "AI check", role: "admin", settings: {}, timezone: null } as never,
                    role: "admin" as const,
                };
                const checks: [boolean, string][] = [];
                const target = r.requirements[0] ?? r.deliverables[0];
                if (target) {
                    const q = `Does the project include this: ${target.text.slice(0, 120)}?`;
                    const a = await insights.ask("p1", viewer, q);
                    const ans = a.ok ? a.data.answer : null;
                    console.log(`   ask: ${q}\n   answer: ${ans?.content.replace(/\n/g, " ")} [${ans?.sources.map((x) => x.source).join("; ")}]`);
                    checks.push([
                        !!ans && !ans.fallback && ans.sources.some((x) => x.source.startsWith(name) && (!target.where || x.source.includes(target.where))),
                        `answer cites the document${target.where ? ` (${target.where})` : ""}`,
                    ]);
                }
                const none = await insights.ask("p1", viewer, "What is the name of the client's CEO's dog?");
                const n = none.ok ? none.data.answer : null;
                console.log(`   ask (not in project): ${n?.content}`);
                checks.push([!!n && n.sources.length === 0 && !n.fallback, "a question with no answer says so instead of guessing"]);
                for (const [ok_, label] of checks) console.log(`   ${ok_ ? "PASS" : "FAIL"} ${label}`);
                row.askChecks = checks.map(([ok_, label]) => `${ok_ ? "PASS" : "FAIL"} ${label}`);
            }

            if (STEPS.includes("plan")) {
                // M07.05: the draft is built from the reading (the project summary), never from the file again.
                const plans = new MemoryPlanRepository();
                // The app imports a document's requirements (M06.07); the Spec C and D check needs them linked.
                if (STEPS.includes("cd") && readingForPlan && !readingForPlan.notProject)
                    plans.reqs = readingForPlan.reading.requirements.map((r, n) => ({ id: randomUUID(), code: requirementCode(n + 1), statement: r.text }));
                const sources = {
                    summaryFor: async () => ({
                        parts: summaryParts(aiParts(readingForPlan && !readingForPlan.notProject ? [readingForPlan] : []), []),
                        documents: [{ id: "d1", title: name, outcome: readingForPlan ? (readingForPlan.notProject ? "not_project" : "read") : null }],
                        chosenNotProject: Boolean(readingForPlan?.notProject),
                        readings: [],
                    }),
                };
                const planService = new PlanService(
                    plans,
                    { findById: async () => project, setStatus: async () => ok(null) },
                    sources,
                    ai,
                    history,
                    { notify: async () => undefined },
                    { audience: async () => [] },
                );
                const company = { id: "c1", name: "AI check", role: "admin", settings: {} } as never;
                const before = runs.length;
                const start = project.startDate ?? "2027-01-04";
                const { value: res, secs } = await timed(() =>
                    planService.draft({ user, company }, "p1", { documentIds: ["d1"], startDate: start, detail: "tasks", mode: "add" }, !readingForPlan),
                );
                row.plan = res.ok ? "ok" : `FAILED (${res.error.code})`;
                row.planSecs = secs;
                console.log(`   plan: ${row.plan} in ${secs}s${res.ok ? "" : `: ${res.error.message}`}`);
                const items = plans.items.filter((i) => i.type !== "phase");
                const checks: [boolean, string][] = [];
                if (name.startsWith("09"))
                    checks.push([
                        !res.ok && res.error.code === "not_project" && runs.length === before,
                        "not a project: no plan drafted, typical plan or manual offered",
                    ]);
                else {
                    checks.push([res.ok && items.length > 0, "a draft came back"]);
                    checks.push([runs.length - before === 1, "one AI run; the document was not read again"]);
                    checks.push([items.every((i) => !i.startDate || i.startDate >= start), `no item starts before ${start}`]);
                    checks.push([items.every((i) => i.basis === "document" || i.basis === "suggested"), "every item has a source or is Suggested"]);
                }
                for (const [ok_, label] of checks) console.log(`   ${ok_ ? "PASS" : "FAIL"} ${label}`);
                row.planChecks = checks.map(([ok_, label]) => `${ok_ ? "PASS" : "FAIL"} ${label}`);
                if (res.ok) {
                    const phases = plans.items.filter((i) => i.type === "phase");
                    const work = items.filter((i) => i.endDate);
                    row.span = work.length
                        ? `${work.map((i) => i.startDate!).sort()[0]}..${work
                              .map((i) => i.endDate!)
                              .sort()
                              .at(-1)}`
                        : null;
                    console.log(
                        `   ${phases.length} phases, ${res.data.items} items (${res.data.suggested} suggested), ${plans.deps.length} links, ${row.span}`,
                    );
                    res.data.warnings.forEach((w) => console.log(`   warning: ${w}`));
                    (plans.draft?.assumptions ?? []).forEach((a) => console.log(`   assumes: ${a}`));
                    writeFileSync(
                        join(OUT, `${name}.plan.txt`),
                        phases
                            .map((p) =>
                                [
                                    `# ${p.title}`,
                                    ...plans.items
                                        .filter((i) => i.parentId === p.id)
                                        .map(
                                            (i) =>
                                                `  ${i.type.padEnd(11)} ${i.basis === "document" ? "DOC " : "SUGG"} ${i.startDate}..${i.endDate}  ${i.title}${i.sourceRequirement ? `  [${i.sourceRequirement}]` : ""}`,
                                        ),
                                ].join("\n"),
                            )
                            .join("\n") + `\n\nAssumptions:\n${(plans.draft?.assumptions ?? []).map((a) => `- ${a}`).join("\n")}\n`,
                    );
                    if (STEPS.includes("cd") && readingForPlan && !readingForPlan.notProject) {
                        // Kept so later runs can check Spec C and D features without reading and planning again.
                        writeFileSync(
                            join(OUT, `${name}.cd.json`),
                            JSON.stringify({ project, reading: readingForPlan.reading, items: plans.items, deps: plans.deps, reqs: plans.reqs }),
                        );
                        await runFeatures(name, projectFeatures(ai, runs, runningProject(plans, project, name, readingForPlan.reading)), cd);
                    }
                }
            }
            if (STEPS.includes("cd") && !STEPS.includes("plan")) {
                // --steps cd alone: the running project from an earlier run's saved reading and plan (no AI for those).
                try {
                    const saved = JSON.parse(readFileSync(join(OUT, `${name}.cd.json`), "utf8"));
                    const plans = new MemoryPlanRepository();
                    plans.items = saved.items;
                    plans.deps = saved.deps;
                    plans.reqs = saved.reqs;
                    await runFeatures(name, projectFeatures(ai, runs, runningProject(plans, saved.project, name, saved.reading)), cd);
                } catch {
                    console.log(`   no saved plan for ${name}: run --steps extract,plan,cd first`);
                }
            }
        }
        summary.push(row);
    }
    if (!OFFLINE && STEPS.includes("cd")) await runFeatures("sample data", fixtureFeatures(ai, runs), cd);
    writeFileSync(join(OUT, "summary.json"), JSON.stringify(summary, null, 2));
    if (cd.length) {
        writeFileSync(join(OUT, `spec-cd${FEATURES ? `-${FEATURES.join("-")}` : ""}.json`), JSON.stringify(cd, null, 2));
        const checks = cd.flatMap((r) => r.checks as string[]);
        console.log(
            `\nSpec C and D: ${checks.filter((c) => c.startsWith("PASS")).length} passed, ${checks.filter((c) => c.startsWith("FAIL")).length} failed, over ${cd.length} feature runs.`,
        );
    }
    const credits = runs.reduce((n, r) => n + r.credits, 0);
    const tokens = runs.reduce((n, r) => n + r.inputTokens + r.outputTokens, 0);
    console.log(`\n${runs.length} AI runs recorded, ${tokens} tokens, ${credits.toFixed(2)} credits.`);
    writeFileSync(join(OUT, "runs.json"), JSON.stringify(runs, null, 2));
    writeFileSync(join(OUT, `answers${FEATURES ? `-${FEATURES.join("-")}` : ""}.json`), JSON.stringify(provider.answers, null, 2));
    console.log(`Results in ${OUT}`);
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
