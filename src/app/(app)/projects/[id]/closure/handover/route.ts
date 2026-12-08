import { requireWorkspace } from "@/server/session";

const zip = (bytes: Uint8Array, fileName: string) =>
    new Response(Buffer.from(bytes), {
        headers: {
            "Content-Type": "application/zip",
            "Content-Disposition": `attachment; filename="${fileName.replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        },
    });

/** The handover pack as a ZIP with a PDF index (M17.05), for the project team. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
    const { user, company, services } = await requireWorkspace();
    const view = await services.closure.view({ user, company }, id);
    if (!view?.closure) return new Response("Start closure first.", { status: 404 });
    const r = await services.closure.handoverZip({ user, company }, id, false);
    if (!r.ok) return new Response(r.error.message, { status: 500 });
    return zip(r.data.bytes, r.data.fileName);
}
