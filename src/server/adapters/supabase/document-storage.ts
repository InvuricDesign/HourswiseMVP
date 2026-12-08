import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { DocumentStorage, StoredFile } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";

const BUCKET = "project-documents";
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

/** Allowed types, by extension. A Map gives O(1) lookups when checking uploads. */
export const DOCUMENT_TYPES: ReadonlyMap<string, string> = new Map([
    ["pdf", "application/pdf"],
    ["docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    ["doc", "application/msword"],
    ["txt", "text/plain"],
    ["md", "text/markdown"],
]);

const extensionOf = (name: string) => name.split(".").pop()?.toLowerCase() ?? "";

/** Keeps a readable name but strips anything that could break a storage path. */
const safeFileName = (name: string) =>
    name
        .normalize("NFKD")
        .replace(/[^\w.\- ]+/g, "")
        .replace(/\s+/g, "-")
        .slice(-120) || "document";

/** DocumentStorage backed by a private Supabase Storage bucket. Paths start with the company id (enforced by RLS). */
export class SupabaseDocumentStorage implements DocumentStorage {
    constructor(private readonly db: SupabaseClient) {}

    async upload(companyId: string, folder: string, file: File): Promise<Result<StoredFile>> {
        const mimeType = DOCUMENT_TYPES.get(extensionOf(file.name));
        if (!mimeType) return fail("unsupported_type", `${file.name} isn't a supported type. Use PDF, Word or text files.`);
        if (file.size > MAX_DOCUMENT_BYTES) return fail("too_large", `${file.name} is larger than 20 MB.`);
        if (file.size === 0) return fail("empty_file", `${file.name} is empty.`);

        const path = `${companyId}/${folder}/${crypto.randomUUID()}-${safeFileName(file.name)}`;
        const { error } = await this.db.storage.from(BUCKET).upload(path, file, { contentType: mimeType, upsert: false });
        if (error) return fail("upload_failed", `We couldn't upload ${file.name}. Please try again.`);
        return ok({ path, fileName: file.name, mimeType, sizeBytes: file.size });
    }

    async list(companyId: string, folder: string): Promise<StoredFile[]> {
        const prefix = `${companyId}/${folder}`;
        const { data, error } = await this.db.storage.from(BUCKET).list(prefix, { limit: 50, sortBy: { column: "created_at", order: "asc" } });
        if (error || !data) return [];
        return data
            .filter((o) => o.id && DOCUMENT_TYPES.has(extensionOf(o.name)))
            .map((o) => ({
                path: `${prefix}/${o.name}`,
                // Stored as "<uuid>-<safe name>": show the readable part.
                fileName: o.name.slice(37) || o.name,
                mimeType: DOCUMENT_TYPES.get(extensionOf(o.name))!,
                sizeBytes: (o.metadata as { size?: number } | null)?.size ?? 0,
            }));
    }

    async remove(path: string): Promise<Result<null>> {
        const { error } = await this.db.storage.from(BUCKET).remove([path]);
        return error ? fail("remove_failed", "We couldn't remove that file. Please try again.") : ok(null);
    }

    async download(path: string): Promise<Result<{ bytes: ArrayBuffer; mimeType: string }>> {
        const { data, error } = await this.db.storage.from(BUCKET).download(path);
        if (error || !data) return fail("download_failed", "We couldn't read that document.");
        return ok({ bytes: await data.arrayBuffer(), mimeType: data.type });
    }
}
