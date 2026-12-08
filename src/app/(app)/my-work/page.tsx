import type { Metadata } from "next";
import { MyWorkEmpty } from "@/components/hourswise/empty-screens";
import { MyWorkList } from "@/components/hourswise/my-work";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "My work" };

export default async function MyWorkPage() {
    const { user, company, services } = await requireWorkspace();
    const items = await services.plans.assignedTo(user.id, company.id);
    if (!items.length) return <MyWorkEmpty />;
    return <MyWorkList items={items} today={new Date().toISOString().slice(0, 10)} />;
}
