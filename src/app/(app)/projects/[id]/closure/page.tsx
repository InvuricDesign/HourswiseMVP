import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ClosureScreen } from "@/components/hourswise/closure/closure-screen";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Closure" };

/** Closure and handover (Spec D M17). */
export default async function ClosurePage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
    const { user, company, services } = await requireWorkspace();
    const view = await services.closure.view({ user, company }, id);
    if (!view) notFound();
    return <ClosureScreen projectId={id} view={view} />;
}
