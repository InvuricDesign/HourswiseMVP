import type { Metadata } from "next";
import { InviteScreen } from "@/components/hourswise/auth/invite-screen";
import { services } from "@/server/container";

export const metadata: Metadata = { title: "Join a workspace" };

/** Accept invitation (M01.06): what the person sees depends on the invite and on who is signed in. */
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
    const { token } = await params;
    const svc = await services();
    const [invite, user] = await Promise.all([svc.invitations.preview(token), svc.auth.currentUser()]);
    return <InviteScreen token={token} invite={invite} signedInEmail={user?.email ?? null} />;
}
