import "server-only";
import { getSupabase } from "@/server/backend/supabase";

export type ProjectSummary = {
    id: string;
    name: string;
    kind: "client" | "internal";
    status: "setup" | "planning" | "active" | "on_hold" | "closed";
    clientName: string | null;
    startDate: string | null;
    endDate: string | null;
    updatedAt: string;
};

export async function listProjects(companyId: string): Promise<ProjectSummary[]> {
    const supabase = await getSupabase();
    const { data, error } = await supabase
        .from("projects")
        .select("id, name, kind, status, client_name, start_date, end_date, updated_at")
        .eq("company_id", companyId)
        .order("updated_at", { ascending: false });

    if (error || !data) return [];

    return data.map((p) => ({
        id: p.id,
        name: p.name,
        kind: p.kind,
        status: p.status,
        clientName: p.client_name,
        startDate: p.start_date,
        endDate: p.end_date,
        updatedAt: p.updated_at,
    }));
}
