import type { Metadata } from "next";
import { PageFrame } from "@/components/hourswise/app-shell";
import { AppCheckIn } from "@/components/hourswise/check-ins/check-in-screen";
import { requireWorkspace } from "@/server/session";

export const metadata: Metadata = { title: "Check-in" };

/** Today's check-in, signed in (Spec C M08.03). */
export default async function CheckInPage() {
    const { user, company, services } = await requireWorkspace();
    const view = await services.checkIns.mine({ user, company });
    return (
        <PageFrame title="Check-in" hideHeading>
            <AppCheckIn view={view} />
        </PageFrame>
    );
}
