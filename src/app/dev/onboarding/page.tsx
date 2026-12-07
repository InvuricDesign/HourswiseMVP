import { AuthLayout } from "@/components/hourswise/auth/auth-layout";
import { InviteScreen } from "@/components/hourswise/auth/invite-screen";
import { HomeScreen } from "@/components/hourswise/home/home-screen";
import { WelcomeCard } from "@/components/hourswise/home/welcome-card";
import { JoinRequestStatus } from "@/components/hourswise/onboarding/join-request-status";
import { WelcomeFlow } from "@/components/hourswise/onboarding/welcome-flow";
import { PortalHomePlaceholder, PortalWelcome } from "@/components/hourswise/portal/portal-first-visit";
import { WorkspaceDeleted } from "@/components/hourswise/settings/workspace-deleted";
import { countryOptions } from "@/lib/countries";
import { workspaceDefaultsFor } from "@/lib/countries";
import type { Invitation } from "@/server/domain/invitation";
import { INDUSTRIES, SIZE_BANDS } from "@/server/services/workspace-service";

/**
 * Design review gallery for M01 screens that need a signed in person (development only).
 * /dev/onboarding?screen=welcome|details|duplicate|how|join-pending|join-declined|invite|invite-signup|invite-wrong|invite-expired|
 * invite-revoked|client-invite|home-welcome|portal-welcome|portal-home|deleted-admin|deleted-member|deleted-late
 */

const invite: Invitation = {
    status: "sent",
    kind: "internal",
    email: "priya@flick.io",
    role: "member",
    clientRole: null,
    workspaceId: "w",
    workspaceName: "Invuric Technologies",
    workspaceLogo: null,
    clientOrgName: null,
    inviterName: "Ankit Dev Dumra",
    projects: ["Flick Connect", "Lew website"],
    hasAccount: true,
};

export default async function DevOnboardingPage({ searchParams }: { searchParams: Promise<{ screen?: string }> }) {
    const { screen = "welcome" } = await searchParams;
    const flow = (phase: "welcome" | "details" | "duplicate" | "how") => (
        <WelcomeFlow
            firstName="Ankit"
            email="ankit@invuric.com"
            countries={countryOptions()}
            sizeBands={[...SIZE_BANDS]}
            industries={[...INDUSTRIES]}
            draft={
                phase === "how"
                    ? { step: 2, details: { name: "Invuric Technologies", country: "IN", timezone: "Asia/Kolkata" }, settings: workspaceDefaultsFor("IN") }
                    : null
            }
            showIntro
            initialPhase={phase}
            initialDuplicate={{ companyId: "x", name: "Invuric Technologies Pvt Ltd" }}
        />
    );
    const now = new Date().toISOString();
    switch (screen) {
        case "details":
        case "duplicate":
        case "how":
        case "welcome":
            return flow(screen);
        case "join-pending":
            return (
                <JoinRequestStatus
                    email="priya@invuric.com"
                    request={{ id: "r", companyName: "Invuric Technologies", status: "pending", createdAt: now, admins: ["Ankit Dev Dumra"] }}
                />
            );
        case "join-declined":
            return (
                <JoinRequestStatus
                    email="priya@invuric.com"
                    request={{ id: "r", companyName: "Invuric Technologies", status: "declined", createdAt: now, admins: [] }}
                />
            );
        case "invite":
            return (
                <AuthLayout>
                    <InviteScreen token={"x".repeat(43)} invite={invite} signedInEmail="priya@flick.io" />
                </AuthLayout>
            );
        case "invite-signup":
            return (
                <AuthLayout>
                    <InviteScreen token={"x".repeat(43)} invite={{ ...invite, hasAccount: false }} signedInEmail={null} />
                </AuthLayout>
            );
        case "invite-wrong":
            return (
                <AuthLayout>
                    <InviteScreen token={"x".repeat(43)} invite={invite} signedInEmail="ankit@invuric.com" />
                </AuthLayout>
            );
        case "invite-expired":
            return (
                <AuthLayout>
                    <InviteScreen token={"x".repeat(43)} invite={{ ...invite, status: "expired" }} signedInEmail={null} />
                </AuthLayout>
            );
        case "invite-revoked":
            return (
                <AuthLayout>
                    <InviteScreen token={"x".repeat(43)} invite={{ ...invite, status: "revoked" }} signedInEmail={null} />
                </AuthLayout>
            );
        case "client-invite":
            return (
                <AuthLayout>
                    <InviteScreen
                        token={"x".repeat(43)}
                        invite={{
                            ...invite,
                            kind: "client",
                            role: null,
                            clientRole: "executive",
                            clientOrgName: "Flick Anticimex",
                            projects: ["Flick Connect"],
                            hasAccount: false,
                        }}
                        signedInEmail={null}
                    />
                </AuthLayout>
            );
        case "home-welcome":
            return (
                <HomeScreen
                    preview
                    firstName="Priya"
                    role="member"
                    greeting="Nothing needs you right now."
                    attention={[]}
                    attentionShown={7}
                    checklist={null}
                    portfolio={[]}
                    aiAvailable
                    canCreate={false}
                    start={{
                        canCreate: false,
                        projects: [
                            { id: "1", name: "Flick Connect" },
                            { id: "2", name: "Lew website" },
                        ],
                        clients: [],
                        chips: [],
                        summaries: {},
                    }}
                    banner={
                        <WelcomeCard
                            workspaceName="Invuric Technologies"
                            role="Team Member"
                            projects={[
                                { id: "1", name: "Flick Connect" },
                                { id: "2", name: "Lew website" },
                            ]}
                        />
                    }
                />
            );
        case "portal-welcome":
            return <PortalWelcome vendor={{ name: "Invuric Technologies", logoUrl: null }} />;
        case "portal-home":
            return (
                <PortalHomePlaceholder
                    vendor={{ name: "Invuric Technologies", logoUrl: null }}
                    user={{ name: "Charito Reyes", role: "Client Executive", org: "Flick Anticimex" }}
                    otherWorkspaces={[]}
                    onSwitch={async () => {
                        "use server";
                    }}
                    onSignOut={async () => {
                        "use server";
                    }}
                />
            );
        case "deleted-admin":
        case "deleted-member":
        case "deleted-late": {
            const restoreBy = new Date(Date.now() + (screen === "deleted-late" ? -1 : 29) * 24 * 3600 * 1000).toISOString();
            return (
                <WorkspaceDeleted
                    preview
                    email="ankit@invuric.com"
                    workspace={{
                        id: "w",
                        name: "Invuric Technologies",
                        isAdmin: screen !== "deleted-member",
                        restoreBy,
                        canRestore: screen !== "deleted-late",
                    }}
                    others={[
                        { id: "x", name: "Sins of Design" },
                        { id: "y", name: "Flick Anticimex (client portal)" },
                    ]}
                />
            );
        }
        default:
            return flow("welcome");
    }
}
