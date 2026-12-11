import type { ChangeEntry, ChangeHistoryRepository } from "@/server/ports";

type ChangeContext = { companyId: string; projectId: string | null; changedBy: string; viaAi?: boolean };

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Change history (Product Definition 8.4): who changed which field, from what, to what,
 * when, and whether it came from AI. Only fields that actually changed are written.
 */
export class ChangeHistoryService {
    constructor(private readonly repo: ChangeHistoryRepository) {}

    /** Compares a record before and after a patch and logs each changed field. */
    /** Any record object works: its fields are compared by name, one entry per changed field. */
    async recordPatch(ctx: ChangeContext, recordType: string, recordId: string, before: object, patch: object) {
        const entries = ChangeHistoryService.diff(ctx, recordType, recordId, before as Record<string, unknown>, patch as Record<string, unknown>);
        if (entries.length === 0) return;
        try {
            await this.repo.record(entries);
        } catch {
            // History must never block the change itself.
        }
    }

    /** A record created or removed as a whole (for example a plan item). */
    async recordEvent(ctx: ChangeContext, recordType: string, recordId: string, field: "created" | "deleted" | string, value: unknown) {
        try {
            await this.repo.record([
                { ...base(ctx), recordType, recordId, field, oldValue: field === "deleted" ? value : null, newValue: field === "deleted" ? null : value },
            ]);
        } catch {
            // Never blocks the change.
        }
    }

    forRecord(recordType: string, recordId: string) {
        return this.repo.forRecord(recordType, recordId);
    }

    static diff(ctx: ChangeContext, recordType: string, recordId: string, before: Record<string, unknown>, patch: Record<string, unknown>): ChangeEntry[] {
        return Object.entries(patch)
            .filter(([field, value]) => value !== undefined && !same(before[field], value))
            .map(([field, value]) => ({ ...base(ctx), recordType, recordId, field, oldValue: before[field] ?? null, newValue: value }));
    }
}

const base = (ctx: ChangeContext) => ({ companyId: ctx.companyId, projectId: ctx.projectId, changedBy: ctx.changedBy, viaAi: ctx.viaAi ?? false });
