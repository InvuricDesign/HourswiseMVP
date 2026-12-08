/**
 * Files people can upload (Product Definition 8.5): PDF, Word, Excel, PowerPoint, images, text, CSV, ZIP.
 * The size limit is a plan setting (file_size_mb, checked by the limits service); the bucket's ceiling is 50 MB.
 * Shared by the browser (instant checks) and the server (the real checks).
 */

export type FileKind = "pdf" | "word" | "excel" | "powerpoint" | "image" | "text" | "csv" | "zip" | "video";

/** By extension: the stored type, what it is, and whether AI can read it. */
export const FILE_TYPES: ReadonlyMap<string, { mime: string; kind: FileKind; aiReadable: boolean }> = new Map([
    ["pdf", { mime: "application/pdf", kind: "pdf", aiReadable: true }],
    ["docx", { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", kind: "word", aiReadable: true }],
    ["doc", { mime: "application/msword", kind: "word", aiReadable: false }],
    ["xlsx", { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", kind: "excel", aiReadable: false }],
    ["xls", { mime: "application/vnd.ms-excel", kind: "excel", aiReadable: false }],
    ["pptx", { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", kind: "powerpoint", aiReadable: false }],
    ["ppt", { mime: "application/vnd.ms-powerpoint", kind: "powerpoint", aiReadable: false }],
    ["png", { mime: "image/png", kind: "image", aiReadable: true }],
    ["jpg", { mime: "image/jpeg", kind: "image", aiReadable: true }],
    ["jpeg", { mime: "image/jpeg", kind: "image", aiReadable: true }],
    ["gif", { mime: "image/gif", kind: "image", aiReadable: true }],
    ["webp", { mime: "image/webp", kind: "image", aiReadable: true }],
    ["txt", { mime: "text/plain", kind: "text", aiReadable: true }],
    ["md", { mime: "text/markdown", kind: "text", aiReadable: true }],
    ["csv", { mime: "text/csv", kind: "csv", aiReadable: true }],
    ["zip", { mime: "application/zip", kind: "zip", aiReadable: false }],
    // Demo videos (M16.03) and evidence; not offered for project documents.
    ["mp4", { mime: "video/mp4", kind: "video", aiReadable: false }],
    ["mov", { mime: "video/quicktime", kind: "video", aiReadable: false }],
    ["webm", { mime: "video/webm", kind: "video", aiReadable: false }],
]);

export const ACCEPT_ATTRIBUTE = [...FILE_TYPES.entries()]
    .filter(([, t]) => t.kind !== "video")
    .map(([e]) => `.${e}`)
    .join(",");
/** Evidence files and demo uploads: everything, videos included. */
export const ACCEPT_WITH_VIDEO = [...FILE_TYPES.keys()].map((e) => `.${e}`).join(",");
export const MAX_FILE_MB = 50;

export const extensionOf = (name: string) => name.split(".").pop()?.toLowerCase() ?? "";
export const fileTypeOf = (name: string) => FILE_TYPES.get(extensionOf(name)) ?? null;

/** Why AI can't read this file, in plain words, or null when it can. */
export function unreadableReason(name: string): string | null {
    const t = fileTypeOf(name);
    if (!t) return "This file type can't be read.";
    if (t.aiReadable) return null;
    if (t.kind === "word") return "Old .doc files can't be read. Save it as .docx or PDF to use Read with AI.";
    if (t.kind === "zip") return "ZIP files can't be read. Upload the documents inside it.";
    if (t.kind === "video") return "Videos can't be read by AI.";
    return `${t.kind === "excel" ? "Spreadsheets" : "Presentations"} can't be read by AI yet. Save it as PDF to use Read with AI.`;
}

/** The one check for an upload, used before sending and again on the server. */
export function checkFile(name: string, size: number, limitMb: number = MAX_FILE_MB): string | null {
    if (!fileTypeOf(name)) return `${name} isn't a supported type. Use PDF, Word, Excel, PowerPoint, images, text, CSV, ZIP or video.`;
    if (size === 0) return `${name} is empty.`;
    if (size > Math.min(limitMb, MAX_FILE_MB) * 1024 * 1024) return `${name} is larger than ${Math.min(limitMb, MAX_FILE_MB)} MB.`;
    return null;
}

export const formatBytes = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
