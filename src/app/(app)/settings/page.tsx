import { redirect } from "next/navigation";
import { SettingsPlaceholder } from "@/components/hourswise/empty-screens";
import { requireWorkspace } from "@/server/session";

/** Settings is for Workspace Admins (Product Definition 6). */
export default async function SettingsPage() {
    const { company } = await requireWorkspace();
    if (company.role !== "admin") redirect("/home");
    return <SettingsPlaceholder />;
}
