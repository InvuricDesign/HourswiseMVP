import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { WelcomeFlow } from "@/components/hourswise/onboarding/welcome-flow";
import { INDUSTRIES, SIZE_BANDS } from "@/server/services/workspace-service";
import { requireVerifiedUser } from "@/server/session";

export const metadata: Metadata = { title: "Set up your workspace" };

export default async function WelcomePage() {
    const { user, services } = await requireVerifiedUser();
    // Already part of a workspace: nothing to set up.
    if ((await services.workspaces.listMine()).length > 0) redirect("/home");

    return <WelcomeFlow firstName={user.fullName?.split(" ")[0] ?? null} email={user.email} sizeBands={[...SIZE_BANDS]} industries={[...INDUSTRIES]} />;
}
