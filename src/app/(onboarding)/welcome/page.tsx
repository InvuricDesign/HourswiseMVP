import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { JoinRequestStatus } from "@/components/hourswise/onboarding/join-request-status";
import { WelcomeFlow } from "@/components/hourswise/onboarding/welcome-flow";
import { countryOptions } from "@/lib/countries";
import { INDUSTRIES, SIZE_BANDS } from "@/server/services/workspace-service";
import { requireVerifiedUser } from "@/server/session";

export const metadata: Metadata = { title: "Set up your workspace" };

/**
 * Owner welcome and company setup (M01.07, M01.08), or the join request screen (M01.09.S2).
 * People who already belong to a workspace go to it, unless they chose to create another (?new=1).
 */
export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
    const { new: creatingAnother } = await searchParams;
    const { user, services } = await requireVerifiedUser();
    const [memberships, draft, requests] = await Promise.all([
        services.workspaces.memberships(),
        services.workspaces.loadDraft(),
        services.workspaces.myJoinRequests(),
    ]);

    if (memberships.length > 0 && !creatingAnother) redirect("/start");

    // The latest request decides the screen: waiting, or told it was declined or expired (once, until they move on).
    const latest = requests[0];
    if (
        !creatingAnother &&
        latest &&
        !draft &&
        (latest.status === "pending" || ((latest.status === "declined" || latest.status === "expired") && memberships.length === 0))
    ) {
        return <JoinRequestStatus request={latest} email={user.email} />;
    }

    return (
        <WelcomeFlow
            firstName={user.fullName?.split(" ")[0] ?? null}
            email={user.email}
            countries={countryOptions()}
            sizeBands={[...SIZE_BANDS]}
            industries={[...INDUSTRIES]}
            draft={draft ? { step: draft.step, details: draft.details, settings: (draft.settings as never) ?? null } : null}
            showIntro={memberships.length === 0}
        />
    );
}
