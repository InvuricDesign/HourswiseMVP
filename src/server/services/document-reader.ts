import "server-only";
import mammoth from "mammoth";
import type { AIDocument, DocumentStorage, StoredFile } from "@/server/ports";

/** Text sent to AI per document is capped so one huge file can't crowd out the rest. */
const MAX_TEXT_CHARS = 120_000;

/**
 * Turns stored documents into something AI can read: PDFs as files,
 * Word and text documents as extracted text. Unreadable files are skipped.
 */
export class DocumentReader {
    constructor(private readonly storage: DocumentStorage) {}

    async read(files: StoredFile[]): Promise<AIDocument[]> {
        const docs = await Promise.all(files.map((f) => this.readOne(f)));
        return docs.filter((d): d is AIDocument => d !== null);
    }

    private async readOne(file: StoredFile): Promise<AIDocument | null> {
        const downloaded = await this.storage.download(file.path);
        if (!downloaded.ok) return null;
        const { bytes } = downloaded.data;
        if (file.mimeType === "application/pdf") return { name: file.fileName, kind: "pdf", base64: Buffer.from(bytes).toString("base64") };
        if (file.mimeType.includes("wordprocessingml")) {
            try {
                const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
                return { name: file.fileName, kind: "text", text: value.slice(0, MAX_TEXT_CHARS) };
            } catch {
                return null;
            }
        }
        if (file.mimeType.startsWith("text/")) return { name: file.fileName, kind: "text", text: new TextDecoder().decode(bytes).slice(0, MAX_TEXT_CHARS) };
        return null; // old .doc files are stored but can't be read by AI
    }
}
