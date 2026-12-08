import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StaffAdmin } from "@/components/hourswise/plan/staff-admin";
import { requireVerifiedUser } from "@/server/session";

export const metadata: Metadata = { title: "Hourswise admin" };

/** Hourswise admin (Spec D M19.01.S2): Hourswise staff only; anyone else gets Not found. */
export default async function HourswiseAdminPage({ searchParams }: { searchParams: Promise<{ q?: string; w?: string }> }) {
    const [{ q = "", w }, { services }] = await Promise.all([searchParams, requireVerifiedUser()]);
    const view = await services.billing.staffView(q.slice(0, 100));
    if (!view) notFound();
    const selected = w && view.workspaces.some((x) => x.id === w) ? w : null;
    const history = selected ? await services.billing.staffHistory(selected) : [];
    return <StaffAdmin workspaces={view.workspaces} plans={view.plans} query={q} selected={selected} history={history} />;
}
