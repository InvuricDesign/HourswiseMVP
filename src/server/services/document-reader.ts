import mammoth from "mammoth";
import "server-only";
import { fileTypeOf, unreadableReason } from "@/lib/files";
import type { AIDocument, DocumentStorage, StoredFile } from "@/server/ports";

/** Text sent to AI per document is capped so one huge file can't crowd out the rest. */
const MAX_TEXT_CHARS = 180_000;
/** Claude reads PDFs up to about 32 MB and images up to 5 MB. */
const MAX_PDF_BYTES = 30 * 1024 * 1024;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export type Loaded = { ok: true; doc: AIDocument } | { ok: false; reason: string };

/**
 * Turns stored documents into something AI can read: PDFs and images as files (scans read
 * where possible), Word and text documents as extracted text. Anything that can't be read
 * says why, so it is listed and never silently skipped.
 */
export class DocumentReader {
    constructor(private readonly storage: DocumentStorage) {}

    async read(files: StoredFile[]): Promise<AIDocument[]> {
        const docs = await Promise.all(files.map((f) => this.load(f)));
        return docs.flatMap((d) => (d.ok ? [d.doc] : []));
    }

    /** Plain text of a document, for side by side comparison. Null when it has none (PDFs, images). */
    async plainText(file: StoredFile): Promise<string | null> {
        const loaded = await this.load(file);
        return loaded.ok && loaded.doc.kind === "text" ? loaded.doc.text : null;
    }

    async load(file: StoredFile): Promise<Loaded> {
        const why = unreadableReason(file.fileName);
        if (why) return { ok: false, reason: why };
        const downloaded = await this.storage.download(file.path);
        if (!downloaded.ok) return { ok: false, reason: "We couldn't open this file. Try again." };
        return this.fromBytes(file.fileName, Buffer.from(downloaded.data.bytes));
    }

    /** A file someone just uploaded (meeting notes, M09.02), read the same way as a stored one. */
    async fromBytes(fileName: string, bytes: Buffer): Promise<Loaded> {
        const why = unreadableReason(fileName);
        if (why) return { ok: false, reason: why };
        const file = { fileName };
        const type = fileTypeOf(file.fileName)!;

        if (type.kind === "pdf") {
            // A password protected PDF is stored, but can't be read (M06.01 edge case).
            if (bytes.includes("/Encrypt"))
                return { ok: false, reason: "This PDF is password protected, so it can't be read. Upload a copy without a password." };
            if (bytes.length > MAX_PDF_BYTES) return { ok: false, reason: "This PDF is too large to read in one go. Split it into parts under 30 MB." };
            return { ok: true, doc: { name: file.fileName, kind: "pdf", base64: bytes.toString("base64") } };
        }
        if (type.kind === "image") {
            if (bytes.length > MAX_IMAGE_BYTES) return { ok: false, reason: "This image is too large to read. Use one under 5 MB." };
            return { ok: true, doc: { name: file.fileName, kind: "image", base64: bytes.toString("base64"), mediaType: type.mime as "image/png" } };
        }
        if (type.kind === "word") {
            try {
                const { value } = await mammoth.extractRawText({ buffer: bytes });
                if (!value.trim()) return { ok: false, reason: "This document has no text to read." };
                return { ok: true, doc: this.text(file.fileName, value) };
            } catch {
                return { ok: false, reason: "This Word file couldn't be opened. Save it again or upload a PDF." };
            }
        }
        const text = new TextDecoder().decode(bytes);
        if (!text.trim()) return { ok: false, reason: "This file is empty." };
        return { ok: true, doc: this.text(file.fileName, text) };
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
