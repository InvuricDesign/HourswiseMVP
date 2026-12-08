import { requirePortal } from "@/server/session";

/** A client receiver's handover pack (M17.05): only what the portal lets them see. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
    const { membership, services } = await requirePortal();
    const r = await services.closure.portalHandoverZip(membership.companyName, id);
    if (!r.ok) return new Response(r.error.message, { status: 404 });
    return new Response(Buffer.from(r.data.bytes), {
        headers: {
            "Content-Type": "application/zip",
            "Content-Disposition": `attachment; filename="${r.data.fileName.replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(r.data.fileName)}`,
        },
    });
}
