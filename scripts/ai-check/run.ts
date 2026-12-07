/**
 * Runs the app's real AI steps against the mock SOW library, outside the browser.
 *
 * It uses the same services the app uses (DocumentReader, ProjectService extraction,
 * PlanService drafting) with in-memory storage, so nothing touches the database.
 *
 *   --offline        no AI: only checks each document can be read (free)
 *   --only 01,03     run a subset
 *   --steps extract  or "plan", or "extract,plan" (default)
 *
 * Needs ANTHROPIC_API_KEY in the environment for AI runs. Every AI run costs credits:
 * run a subset when checking one change.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { AnthropicAIProvider } from "@/server/adapters/anthropic/ai-provider";
import type { PlanDependency, PlanItem, PlanSnapshot } from "@/server/domain/plan";
import type { ProjectRecord } from "@/server/domain/project";
import type { AIRunRecord, DocumentStorage, NewPlanItem, PlanDraft, PlanRepository, ProjectRepository, StoredFile } from "@/server/ports";
import { ok } from "@/server/result";
import { AIService } from "@/server/services/ai-service";
import { ChangeHistoryService } from "@/server/services/change-history-service";
import { DocumentReader } from "@/server/services/document-reader";
import { LimitsService } from "@/server/services/limits-service";
import { PlanService } from "@/server/services/plan-service";
import { ProjectService } from "@/server/services/project-service";

const args = process.argv.slice(2);
const flag = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? (args[i + 1] ?? "") : null;
};
const OFFLINE = args.includes("--offline");
const ONLY = flag("--only")?.split(",");
const STEPS = (flag("--steps") ?? "extract,plan").split(",");
const DIR = flag("--dir") ?? join(process.cwd(), "test-fixtures", "mock-sows");
const OUT = flag("--out") ?? join(process.cwd(), "test-results", "ai-check");

const MIME: Record<string, string> = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".txt": "text/plain",
    ".md": "text/markdown",
};

/* ----------------------------- In-memory stand-ins ----------------------------- */

class LocalStorage implements DocumentStorage {
    async upload(): Promise<never> {
        throw new Error("not used");
    }
    async download(path: string) {
        const buf = readFileSync(path);
        return ok({
            bytes: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer,
            mimeType: MIME[extname(path)] ?? "application/octet-stream",
        });
    }
    async list() {
        return [];
    }
}

class MemoryPlans implements PlanRepository {
    items: PlanItem[] = [];
    deps: PlanDependency[] = [];
    draft: PlanDraft | null = null;
    private n = 0;
    async load(): Promise<PlanSnapshot> {
        return { items: this.items.map((i) => ({ ...i })), dependencies: [...this.deps] };
    }
    async addItems(_p: string, _c: string, items: (NewPlanItem & { key?: string })[]) {
        const ids = new Map<string, string>();
        for (const it of [...items.filter((i) => i.type === "phase"), ...items.filter((i) => i.type !== "phase")]) {
            const id = `i${++this.n}`;
            const { key, ...rest } = it;
            this.items.push({ ...rest, id, parentId: rest.parentId ? (ids.get(rest.parentId) ?? rest.parentId) : null });
            if (key) ids.set(key, id);
        }
        return ok(ids);
    }
    async updateItem(id: string, patch: Partial<NewPlanItem>) {
        this.items = this.items.map((i) => (i.id === id ? { ...i, ...patch } : i));
        return ok(null);
    }
    async updateDates(changes: { id: string; startDate: string; endDate: string }[]) {
        const m = new Map(changes.map((c) => [c.id, c]));
        this.items = this.items.map((i) => (m.has(i.id) ? { ...i, ...m.get(i.id)! } : i));
        return ok(null);
    }
    async deleteItem(id: string) {
        this.items = this.items.filter((i) => i.id !== id && i.parentId !== id);
        return ok(null);
    }
    async clear() {
        this.items = [];
        this.deps = [];
        return ok(null);
    }
    async addDependency(_p: string, _c: string, predecessorId: string, successorId: string) {
        this.deps.push({ id: `${predecessorId}:${successorId}`, predecessorId, successorId });
        return ok(null);
    }
    async removeDependency(p: string, s: string) {
        this.deps = this.deps.filter((d) => !(d.predecessorId === p && d.successorId === s));
        return ok(null);
    }
    async latestBaseline() {
        return null;
    }
    async saveBaseline(): Promise<never> {
        throw new Error("not used");
    }
    async findDraft() {
        return this.draft;
    }
    async saveDraft(_p: string, _c: string, _u: string, previous: PlanSnapshot, assumptions: string[]) {
        this.draft = { previous, assumptions, createdAt: new Date().toISOString() };
        return ok(null);
    }
    async deleteDraft() {
        this.draft = null;
        return ok(null);
    }
}

/** Only what PlanService needs from projects. */
const projectsFor = (files: StoredFile[]) =>
    ({
        listDocumentFiles: async () => files,
        findById: async () => null,
    }) as unknown as ProjectRepository;

/* ---------------------------------- Run ---------------------------------- */

const timed = async <T>(fn: () => Promise<T>) => {
    const t = Date.now();
    const value = await fn();
    return { value, secs: Math.round((Date.now() - t) / 100) / 10 };
};

async function main() {
    const key = process.env.ANTHROPIC_API_KEY ?? null;
    if (!OFFLINE && !key) {
        console.log("No ANTHROPIC_API_KEY. Use --offline, or run with the key set.");
        process.exit(1);
    }
    // The real AI service, with runs and limits kept in memory, so the check exercises the same path as the app.
    const runs: AIRunRecord[] = [];
    const limits = new LimitsService({
        planFor: async () => ({ planKey: "free", planName: "Free", limits: { ai_credits_per_month: null }, aiEnabled: true, workspaceName: "AI check" }),
        usage: async () => ({ ai_credits_per_month: runs.reduce((n, r) => n + r.credits, 0) }),
    });
    const ai = new AIService(
        new AnthropicAIProvider(OFFLINE ? null : key, process.env.ANTHROPIC_MODEL ?? null),
        { record: async (r) => void runs.push(r) },
        limits,
    );
    const history = new ChangeHistoryService({ record: async () => undefined, forRecord: async () => [] });
    const user = { id: "u1", email: "test@example.com", emailVerified: true, fullName: "Test" } as never;
    const reader = new DocumentReader(new LocalStorage());
    mkdirSync(OUT, { recursive: true });

    const files = readdirSync(DIR)
        .filter((f) => MIME[extname(f)])
        .filter((f) => !ONLY || ONLY.some((o) => f.startsWith(o)))
        .sort();

    const summary: Record<string, unknown>[] = [];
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
                status: "setup",
                description: null,
                clientName: null,
                startDate: "2027-01-04",
                endDate: null,
                timezone: null,
                scopeSummary: null,
                deliverables: [],
                budget: null,
                source: "documents",
                createdAt: "",
                updatedAt: "",
            };

            if (STEPS.includes("extract")) {
                const projectService = new ProjectService({} as never, {} as never, new LocalStorage(), ai, reader, history);
                const { value: ex, secs } = await timed(() => projectService.extractFromDocuments(user, "c1", name, [stored], null));
                row.extract = ex.ok ? "ok" : `FAILED (${ex.reason})`;
                row.extractSecs = secs;
                console.log(`   extract: ${row.extract} in ${secs}s`);
                if (ex.ok) {
                    const e = ex.data;
                    console.log(`   name=${e.name} client=${e.clientName} kind=${e.kind} dates=${e.startDate}..${e.endDate} budget=${e.budget}`);
                    console.log(`   deliverables=${e.deliverables?.length ?? 0} contacts=${e.contacts?.length ?? 0} gaps=${JSON.stringify(e.gaps ?? [])}`);
                    project = {
                        ...project,
                        name: e.name || project.name,
                        kind: e.kind === "internal" ? "internal" : "client",
                        clientName: e.clientName ?? null,
                        description: e.description ?? null,
                        startDate: e.startDate ?? project.startDate,
                        endDate: e.endDate ?? null,
                        scopeSummary: e.scopeSummary ?? null,
                        deliverables: e.deliverables ?? [],
                        budget: e.budget ?? null,
                    };
                    writeFileSync(join(OUT, `${name}.extract.json`), JSON.stringify(e, null, 2));
                } else {
                    console.log(`   message: ${ex.message}`);
                }
            }

            if (STEPS.includes("plan")) {
                const plans = new MemoryPlans();
                const planService = new PlanService(plans, projectsFor(doc ? [stored] : []), reader, ai, history);
                const { value: res, secs } = await timed(() => planService.generateWithAI(user, project, "c1", null, null));
                row.plan = res.ok ? "ok" : `FAILED (${res.error.code})`;
                row.planSecs = secs;
                console.log(`   plan: ${row.plan} in ${secs}s`);
                if (res.ok) {
                    const phases = plans.items.filter((i) => i.type === "phase");
                    row.items = res.data.items;
                    row.suggested = res.data.suggested;
                    row.phases = phases.length;
                    row.dependencies = plans.deps.length;
                    const work = plans.items.filter((i) => i.type !== "phase" && i.endDate);
                    row.span = work.length
                        ? `${work.map((i) => i.startDate!).sort()[0]}..${work
                              .map((i) => i.endDate!)
                              .sort()
                              .at(-1)}`
                        : null;
                    console.log(
                        `   ${phases.length} phases, ${res.data.items} items (${res.data.suggested} suggested), ${plans.deps.length} links, ${row.span}`,
                    );
                    res.data.assumptions.forEach((a) => console.log(`   assumes: ${a}`));
                    writeFileSync(
                        join(OUT, `${name}.plan.txt`),
                        phases
                            .map((p) =>
                                [
                                    `# ${p.title}`,
                                    ...plans.items
                                        .filter((i) => i.parentId === p.id)
                                        .map((i) => `  ${i.type.padEnd(11)} ${i.sourceRequirement ? "DOC " : "SUGG"} ${i.startDate}..${i.endDate}  ${i.title}`),
                                ].join("\n"),
                            )
                            .join("\n") + `\n\nAssumptions:\n${res.data.assumptions.map((a) => `- ${a}`).join("\n")}\n`,
                    );
                } else {
                    console.log(`   message: ${res.error.message}`);
                }
            }
        }
        summary.push(row);
    }
    writeFileSync(join(OUT, "summary.json"), JSON.stringify(summary, null, 2));
    const credits = runs.reduce((n, r) => n + r.credits, 0);
    const tokens = runs.reduce((n, r) => n + r.inputTokens + r.outputTokens, 0);
    console.log(`\n${runs.length} AI runs recorded, ${tokens} tokens, ${credits.toFixed(2)} credits.`);
    writeFileSync(join(OUT, "runs.json"), JSON.stringify(runs, null, 2));
    console.log(`Results in ${OUT}`);
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
