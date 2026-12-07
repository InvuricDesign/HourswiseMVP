import { redirect } from "next/navigation";
import { ReportsEmpty } from "@/components/hourswise/empty-screens";
import { requireWorkspace } from "@/server/session";

/** Reports: Admins, PMs and Internal Leadership (Product Definition 6). */
export default async function ReportsPage() {
    const { seesPeople } = await requireWorkspace();
    if (!seesPeople) redirect("/home");
    return <ReportsEmpty />;
}
