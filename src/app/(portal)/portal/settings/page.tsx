import type { Metadata } from "next";
import { PortalShell } from "@/components/hourswise/portal/portal-kit";
import { PortalSettingsScreen } from "@/components/hourswise/portal/portal-screens";
import { ROLE_LABELS } from "@/server/domain/invitation";
import { requirePortal } from "@/server/session";
import { signOutAction } from "../../../(app)/actions";

export const metadata: Metadata = { title: "Portal settings" };

/** Away dates and a backup approver (Spec D M14.05). */
export default async function PortalSettingsPage() {
    const { user, membership, services } = await requirePortal();
    const me = (await services.portal.me(membership.companyId)) ?? { approver: false, role: "", awayFrom: null, awayUntil: null, backup: null, colleagues: [] };
    return (
        <PortalShell
            vendor={{ name: membership.companyName, logoUrl: membership.logoUrl }}
            user={{ name: user.fullName ?? user.email, role: ROLE_LABELS[membership.role] ?? "Client", org: membership.clientOrgName }}
            onSignOut={signOutAction}
        >
            <PortalSettingsScreen me={me} />
        </PortalShell>
    );
}
