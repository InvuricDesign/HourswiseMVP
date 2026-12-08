import type { DocumentStorage, StoredFile } from "@/server/ports";
import { type Result, fail } from "@/server/result";
import type { LimitsService } from "@/server/services/limits-service";

/**
 * Every upload asks the limits service about storage first (Spec D M19.01, storage_gb), wherever it comes from:
 * documents, quality evidence and demos, change attachments, project setup and the portal (a client user in the portal can't read the plan, so their uploads pass). Reading, listing and
 * removing files are never limited; nothing already stored is ever locked.
 */
export class LimitedStorage implements DocumentStorage {
    constructor(
        private readonly inner: DocumentStorage,
        private readonly limits: Pick<LimitsService, "check">,
    ) {}

    async upload(companyId: string, folder: string, file: File): Promise<Result<StoredFile>> {
        const room = await this.limits.check(companyId, "storage_gb", file.size / 1e9);
        if (!room.allowed) return fail("limit", room.message ?? "Your workspace has used its storage.");
        return this.inner.upload(companyId, folder, file);
    }
    download(path: string) {
        return this.inner.download(path);
    }
    list(companyId: string, folder: string) {
        return this.inner.list(companyId, folder);
    }
    remove(path: string) {
        return this.inner.remove(path);
    }
    signedUrl(path: string, fileName: string, download: boolean) {
        return this.inner.signedUrl(path, fileName, download);
    }
}
