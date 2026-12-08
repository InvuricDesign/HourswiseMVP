import { requireWorkspace } from "@/server/session";

/** The register as CSV (M10.06), named after the project. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
    const { company, services } = await requireWorkspace();
    const [csv, overview] = await Promise.all([services.risks.csv(company, id), services.projects.overview(id)]);
    if (csv === null || !overview) return new Response("Not found", { status: 404 });
    const name = overview.project.name.replace(/[^A-Za-z0-9 _.-]/g, "").trim() || "Project";
    return new Response(`﻿${csv}`, {
        headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name} risks.csv"` },
    });
}
