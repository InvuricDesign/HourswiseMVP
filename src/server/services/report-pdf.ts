import { PDFDocument, type PDFFont, type PDFPage, StandardFonts, rgb } from "pdf-lib";
import type { ReportSection } from "@/server/domain/reports";

/**
 * A shared report as a PDF (M15.04 step 2: external contacts get it by email). Built in code with pdf-lib, no
 * browser, so it runs on any backend. Plain layout: title, period, summary, then each section's lines.
 */
export type PdfReport = {
    workspace: string;
    project: string;
    title: string;
    periodStart: string;
    periodEnd: string;
    sharedAt: string | null;
    verified: boolean;
    audience: "client" | "internal";
    intro: string | null;
    summary: string | null;
    sections: ReportSection[];
};

const A4 = { w: 595.28, h: 841.89 };
const M = 56;
const INK = rgb(0.063, 0.094, 0.157);
const MUTED = rgb(0.4, 0.44, 0.52);
const BRAND = rgb(0.498, 0.337, 0.851);
const TONES = { good: rgb(0.024, 0.463, 0.282), warning: rgb(0.71, 0.278, 0.031), error: rgb(0.706, 0.137, 0.094) };

/** Standard PDF fonts only cover Latin 1: anything else becomes a close ASCII form or is dropped. */
const safe = (t: string) =>
    t
        .replace(/[‘’]/g, "'")
        .replace(/[“”]/g, '"')
        .replace(/[–—]/g, "-")
        .replace(/…/g, "...")
        .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "");

const day = (iso: string) =>
    new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

class Writer {
    private page: PDFPage;
    private y: number;
    constructor(
        private readonly doc: PDFDocument,
        private readonly regular: PDFFont,
        private readonly bold: PDFFont,
    ) {
        this.page = doc.addPage([A4.w, A4.h]);
        this.y = A4.h - M;
    }
    private room(h: number) {
        if (this.y - h < M) {
            this.page = this.doc.addPage([A4.w, A4.h]);
            this.y = A4.h - M;
        }
    }
    private wrap(text: string, font: PDFFont, size: number, width: number) {
        const lines: string[] = [];
        for (const para of safe(text).split("\n")) {
            let line = "";
            for (const word of para.split(/\s+/)) {
                const next = line ? `${line} ${word}` : word;
                if (font.widthOfTextAtSize(next, size) > width && line) {
                    lines.push(line);
                    line = word;
                } else line = next;
            }
            lines.push(line);
        }
        return lines;
    }
    text(text: string, o: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; indent?: number; gap?: number } = {}) {
        const size = o.size ?? 10.5;
        const font = o.bold ? this.bold : this.regular;
        const indent = o.indent ?? 0;
        for (const line of this.wrap(text, font, size, A4.w - 2 * M - indent)) {
            this.room(size * 1.45);
            this.page.drawText(line, { x: M + indent, y: this.y - size, size, font, color: o.color ?? INK });
            this.y -= size * 1.45;
        }
        this.y -= o.gap ?? 0;
    }
    bar(label: string, value: number | null, color: ReturnType<typeof rgb>) {
        if (value === null) return;
        this.room(20);
        const width = A4.w - 2 * M - 120;
        this.page.drawText(safe(label), { x: M, y: this.y - 10, size: 9.5, font: this.regular, color: MUTED });
        this.page.drawRectangle({ x: M + 120, y: this.y - 11, width, height: 8, color: rgb(0.95, 0.95, 0.96) });
        this.page.drawRectangle({ x: M + 120, y: this.y - 11, width: (width * Math.max(0, Math.min(100, value))) / 100, height: 8, color });
        this.y -= 18;
    }
    rule() {
        this.room(14);
        this.page.drawLine({ start: { x: M, y: this.y - 4 }, end: { x: A4.w - M, y: this.y - 4 }, thickness: 0.5, color: rgb(0.92, 0.93, 0.94) });
        this.y -= 14;
    }
}

export async function reportPdf(r: PdfReport): Promise<Uint8Array> {
    const doc = await PDFDocument.create();
    doc.setTitle(safe(`${r.title}: ${r.project}`));
    doc.setCreator("Hourswise");
    const w = new Writer(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
    w.text(`${r.workspace} on Hourswise`, { size: 9, color: MUTED, gap: 6 });
    w.text(r.title, { size: 20, bold: true });
    w.text(r.project, { size: 13, color: MUTED, gap: 2 });
    w.text(
        `${day(r.periodStart)} to ${day(r.periodEnd)}${r.sharedAt ? `. Shared ${day(r.sharedAt)}` : ""}${r.audience === "internal" && !r.verified ? ". Not verified" : ""}`,
        { size: 9.5, color: MUTED, gap: 8 },
    );
    if (r.intro) w.text(r.intro, { gap: 8 });
    if (r.summary) w.text(r.summary, { gap: 8 });
    for (const s of r.sections) {
        w.rule();
        w.text(s.title, { size: 13, bold: true, gap: 2 });
        if (s.narrative) w.text(s.narrative, { gap: 4 });
        if (s.chart) {
            w.bar("Planned by today", s.chart.planned, rgb(0.82, 0.84, 0.86));
            w.bar("Done", s.chart.actual, BRAND);
        }
        for (const l of s.lines) w.text(`- ${l.text}${l.note ? `  (${l.note})` : ""}`, { indent: 6, color: l.tone ? TONES[l.tone] : INK });
        w.text(
            `As of ${new Date(s.asOf).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC`,
            { size: 8.5, color: MUTED, gap: 4 },
        );
    }
    return doc.save();
}

/** A plain document of titled sections of lines, for the handover pack's index (M17.05). */
export async function listPdf(doc: {
    workspace: string;
    title: string;
    subtitle: string;
    sections: { title: string; lines: string[] }[];
}): Promise<Uint8Array> {
    const pdf = await PDFDocument.create();
    pdf.setTitle(safe(doc.title));
    pdf.setCreator("Hourswise");
    const w = new Writer(pdf, await pdf.embedFont(StandardFonts.Helvetica), await pdf.embedFont(StandardFonts.HelveticaBold));
    w.text(`${doc.workspace} on Hourswise`, { size: 9, color: MUTED, gap: 6 });
    w.text(doc.title, { size: 20, bold: true });
    w.text(doc.subtitle, { size: 11, color: MUTED, gap: 8 });
    for (const s of doc.sections) {
        w.rule();
        w.text(s.title, { size: 13, bold: true, gap: 2 });
        for (const l of s.lines.length ? s.lines : ["None."]) w.text(l.includes("\n") ? l : `- ${l}`, { indent: l.includes("\n") ? 0 : 6 });
    }
    return pdf.save();
}
