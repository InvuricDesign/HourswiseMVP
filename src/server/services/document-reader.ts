import "server-only";
import mammoth from "mammoth";
import type { AIDocument, DocumentStorage, StoredFile } from "@/server/ports";

/** Text sent to AI per document is capped so one huge file can't crowd out the rest. */
const MAX_TEXT_CHARS = 180_000;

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
                return this.text(file.fileName, value);
            } catch {
                return null;
            }
        }
        if (file.mimeType.startsWith("text/")) return this.text(file.fileName, new TextDecoder().decode(bytes));
        return null; // old .doc files are stored but can't be read by AI
    }

    /** Long text is cut at the cap, and what was cut is named so it can be listed as unread. */
    private text(name: string, value: string): AIDocument {
        if (value.length <= MAX_TEXT_CHARS) return { name, kind: "text", text: value };
        const kept = value.slice(0, MAX_TEXT_CHARS);
        const share = Math.round((1 - MAX_TEXT_CHARS / value.length) * 100);
        const lastWords = kept.slice(-80).replace(/\s+/g, " ").trim();
        return { name, kind: "text", text: kept, omitted: `the last ${share}% of the document, after "${lastWords.slice(-60)}"` };
    }
}
