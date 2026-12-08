import { AuthLayout } from "@/components/hourswise/auth/auth-layout";
import { InviteScreen } from "@/components/hourswise/auth/invite-screen";
import { DigestUnsubscribe } from "@/components/hourswise/governance/digest-unsubscribe";
import { HomeScreen } from "@/components/hourswise/home/home-screen";
import { WelcomeCard } from "@/components/hourswise/home/welcome-card";
import { JoinRequestStatus } from "@/components/hourswise/onboarding/join-request-status";
import { WelcomeFlow } from "@/components/hourswise/onboarding/welcome-flow";
import { StaffAdmin } from "@/components/hourswise/plan/staff-admin";
import { PortalWelcome } from "@/components/hourswise/portal/portal-first-visit";
import { PortalShell } from "@/components/hourswise/portal/portal-kit";
import { PortalHomeScreen, PortalProjectScreen, PortalSettingsScreen, type PortalTab } from "@/components/hourswise/portal/portal-screens";
import { WorkspaceDeleted } from "@/components/hourswise/settings/workspace-deleted";
import { countryOptions } from "@/lib/countries";
import { workspaceDefaultsFor } from "@/lib/countries";
import type { Invitation } from "@/server/domain/invitation";
import { INDUSTRIES, SIZE_BANDS } from "@/server/services/workspace-service";
import { staffSample } from "../shell/billing-samples";
import { portalClosureSample } from "../shell/closure-samples";
import { portalQualitySample } from "../shell/quality-samples";
import { portalReportsSample } from "../shell/report-samples";
import { PORTAL_TODAY, portalHome, portalMe, portalProject } from "./portal-samples";

/**
 * Design review gallery for M01 screens that need a signed in person (development only).
 * /dev/onboarding?screen=welcome|details|duplicate|how|join-pending|join-declined|invite|invite-signup|invite-wrong|invite-expired|
 * invite-revoked|client-invite|home-welcome|portal-welcome|portal-home|portal-empty|portal-project (&tab=status|timeline|actions|documents|reports|changes)|
 * portal-project-empty|portal-preview|portal-settings|deleted-admin|deleted-member|deleted-late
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

export default async function DevOnboardingPage({ searchParams }: { searchParams: Promise<{ screen?: string; tab?: string }> }) {
    const { screen = "welcome", tab } = await searchParams;
    const portal = (body: React.ReactNode, previewOf: { projectId: string; name: string } | null = null) => (
        <PortalShell
            vendor={{ name: "Invuric Technologies", logoUrl: null }}
            user={{ name: "Charito Reyes", role: "Client Executive", org: "Flick Anticimex" }}
            previewOf={previewOf}
            links={{ home: "/dev/onboarding?screen=portal-home", settings: "/dev/onboarding?screen=portal-settings" }}
        >
            {body}
        </PortalShell>
    );
    const portalTab = (["status", "timeline", "actions", "documents", "reports", "changes"].includes(tab ?? "") ? tab : "status") as PortalTab;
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
        case "portal-empty":
            return portal(
                <PortalHomeScreen
                    home={portalHome(screen === "portal-empty")}
                    today={PORTAL_TODAY}
                    vendorName="Invuric Technologies"
                    colleagues={[
                        { userId: "c1", name: "Charito Reyes" },
                        { userId: "c2", name: "Paul Tan" },
                    ]}
                    readOnly
                    projectHref="/dev/onboarding?screen=portal-project"
                />,
            );
        case "portal-project":
        case "portal-project-empty":
        case "portal-preview":
            return portal(
                <PortalProjectScreen
                    view={portalProject({ empty: screen === "portal-project-empty" })}
                    tab={portalTab}
                    today={PORTAL_TODAY}
                    colleagues={[
                        { userId: "c1", name: "Charito Reyes" },
                        { userId: "c2", name: "Paul Tan" },
                    ]}
                    readOnly
                    homeHref="/dev/onboarding?screen=portal-home"
                    base={`/dev/onboarding?screen=${screen}`}
                    quality={screen === "portal-project-empty" ? { demos: [], defects: [] } : portalQualitySample()}
                    reports={screen === "portal-project-empty" ? [] : portalReportsSample()}
                    closure={screen === "portal-project" ? portalClosureSample() : null}
                />,
                screen === "portal-preview" ? { projectId: "#", name: "Charito Reyes" } : null,
            );
        case "hourswise-admin":
            return <StaffAdmin {...staffSample()} query="" selected="w1" history={[]} preview />;
        case "digest-unsubscribe":
            return <DigestUnsubscribe token="sample" valid preview />;
        case "portal-settings":
            return portal(<PortalSettingsScreen me={portalMe} readOnly homeHref="/dev/onboarding?screen=portal-home" />);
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
