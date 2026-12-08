import { READING_PROMPT, READING_SYSTEM, type StoredReading, readingSchema } from "@/server/domain/document-reading";
import type { AuthUser } from "@/server/domain/user";
import type { ReadingRepository, StoredFile } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import type { AIService } from "@/server/services/ai-service";
import type { DocumentReader } from "@/server/services/document-reader";

export type ReadRef = { draftId: string | null; projectId: string | null; documentId: string | null };

/**
 * The one place a document is read by AI (M06.04: "only this story reads documents"). A file that
 * was read before, anywhere in the workspace, is never paid for again: a restored version or a
 * second Fill reuses the reading.
 */
export class ReadingService {
    constructor(
        private readonly readings: ReadingRepository,
        private readonly reader: DocumentReader,
        private readonly ai: AIService,
    ) {}

    get repository() {
        return this.readings;
    }

    async read(user: AuthUser, companyId: string, file: StoredFile, ref: ReadRef): Promise<Result<StoredReading & { reused: boolean }>> {
        const previous = await this.readings.readingByPath(file.path);
        if (previous && previous.outcome !== "unreadable") {
            const sameHome = previous.documentId === ref.documentId && (ref.documentId !== null || ref.draftId !== null);
            if (!sameHome) {
                await this.readings.saveReading({
                    companyId,
                    ...ref,
                    storagePath: file.path,
                    fileName: file.fileName,
                    outcome: previous.outcome,
                    reading: previous.reading,
                });
            }
            return ok({ id: previous.id, fileName: file.fileName, outcome: previous.outcome, reading: previous.reading, reused: true });
        }

        const loaded = await this.reader.load(file);
        if (!loaded.ok) {
            const saved = await this.readings.saveReading({
                companyId,
                ...ref,
                storagePath: file.path,
                fileName: file.fileName,
                outcome: "unreadable",
                reading: null,
                reason: loaded.reason,
            });
            return ok({ id: saved.ok ? saved.data.id : file.path, fileName: file.fileName, outcome: "unreadable", reading: null, reused: false });
        }
        const answer = await this.ai.askJSON(
            { companyId, userId: user.id, feature: "document_reading", inputRef: file.path },
            { system: READING_SYSTEM, prompt: READING_PROMPT, documents: [loaded.doc], schema: readingSchema, maxTokens: 16000, timeoutMs: 180_000 },
        );
        if (!answer.ok) return fail(answer.reason, answer.message);
        const reading = answer.data;
        if (loaded.doc.omitted) reading.unreadParts.push(`Not read: ${loaded.doc.omitted}`);
        const outcome = reading.isProjectDocument ? "read" : "not_project";
        const saved = await this.readings.saveReading({ companyId, ...ref, storagePath: file.path, fileName: file.fileName, outcome, reading });
        return ok({ id: saved.ok ? saved.data.id : file.path, fileName: file.fileName, outcome, reading, reused: false });
    }
}
