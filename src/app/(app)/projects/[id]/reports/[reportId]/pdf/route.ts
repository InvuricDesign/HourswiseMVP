import { requireWorkspace } from "@/server/session";

/** The report as a PDF download (M15.04): the same file external contacts receive. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; reportId: string }> }) {
    const { id, reportId } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(reportId)) return new Response("Not found", { status: 404 });
    const { user, company, services } = await requireWorkspace();
    const view = await services.reports.view({ user, company }, reportId);
    if (!view || view.report.projectId !== id) return new Response("Not found", { status: 404 });
    const pdf = await services.reports.pdf({ user, company }, reportId);
    if (!pdf.ok) return new Response(pdf.error.message, { status: 500 });
    return new Response(Buffer.from(pdf.data.bytes), {
        headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": `attachment; filename="${pdf.data.fileName.replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(pdf.data.fileName)}`,
        },
    });
}
