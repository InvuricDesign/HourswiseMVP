import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import type { DocumentStorage, StoredFile } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import { checkFile, fileTypeOf } from "@/lib/files";

const BUCKET = "project-documents";
const mimeOf = (name: string) => fileTypeOf(name)?.mime ?? null;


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
        // The plan's own file size limit is checked by the service first; this is the storage ceiling.
        const problem = checkFile(file.name, file.size);
        if (problem) return fail("invalid_file", problem);
        const mimeType = mimeOf(file.name)!;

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
            .filter((o) => o.id && mimeOf(o.name))
            .map((o) => ({
                path: `${prefix}/${o.name}`,
                // Stored as "<uuid>-<safe name>": show the readable part.
                fileName: o.name.slice(37) || o.name,
                mimeType: mimeOf(o.name)!,
                sizeBytes: (o.metadata as { size?: number } | null)?.size ?? 0,
            }));
    }

    /** A short lived link (Product Definition 8.5). Only works for files the person's own access can read. */
    async signedUrl(path: string, fileName: string, download: boolean): Promise<Result<string>> {
        const { data, error } = await this.db.storage.from(BUCKET).createSignedUrl(path, 120, download ? { download: fileName } : undefined);
        return error || !data ? fail("link_failed", "We couldn't open that file. Please try again.") : ok(data.signedUrl);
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
