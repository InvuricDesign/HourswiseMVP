import type { AssistantMessage, InsightRepository, SavedSteps, SavedSummary } from "@/server/ports";
import { type Result, ok } from "@/server/result";

/** In memory insight store for tests. */
export class MemoryInsightRepository implements InsightRepository {
    readonly summaries = new Map<string, SavedSummary>();
    readonly stepRows = new Map<string, SavedSteps>();
    readonly thread = new Map<string, AssistantMessage[]>();
    private seq = 0;
    constructor(private readonly now: () => string = () => new Date().toISOString()) {}

    private k = (p: string, u: string) => `${p}:${u}`;

    async summary(projectId: string, userId: string) {
        return this.summaries.get(this.k(projectId, userId)) ?? null;
    }
    async saveSummary(_c: string, projectId: string, userId: string, content: string, inputHash: string): Promise<Result<null>> {
        this.summaries.set(this.k(projectId, userId), { content, inputHash, createdAt: this.now() });
        return ok(null);
    }
    async steps(projectId: string, userId: string) {
        return this.stepRows.get(this.k(projectId, userId)) ?? null;
    }
    async saveSteps(
        _c: string,
        projectId: string,
        userId: string,
        patch: Partial<Pick<SavedSteps, "steps" | "dismissed" | "inputHash">>,
    ): Promise<Result<null>> {
        const cur = this.stepRows.get(this.k(projectId, userId));
        this.stepRows.set(this.k(projectId, userId), {
            steps: patch.steps ?? cur?.steps ?? [],
            dismissed: patch.dismissed ?? cur?.dismissed ?? {},
            inputHash: patch.inputHash !== undefined ? patch.inputHash : (cur?.inputHash ?? null),
            createdAt: this.now(),
        });
        return ok(null);
    }
    async messages(projectId: string, userId: string, since: string) {
        return (this.thread.get(this.k(projectId, userId)) ?? []).filter((m) => m.createdAt >= since);
    }
    async addMessage(_c: string, projectId: string, userId: string, m: Omit<AssistantMessage, "id" | "createdAt">): Promise<Result<AssistantMessage>> {
        const msg = { ...m, id: `m${++this.seq}`, createdAt: this.now() };
        const list = this.thread.get(this.k(projectId, userId)) ?? [];
        list.push(msg);
        this.thread.set(this.k(projectId, userId), list);
        return ok(msg);
    }
    async clearMessages(projectId: string, userId: string): Promise<Result<null>> {
        this.thread.delete(this.k(projectId, userId));
        return ok(null);
    }
}
