import type { Metadata } from "next";
import { LinkCheckIn } from "@/components/hourswise/check-ins/check-in-screen";
import { services } from "@/server/container";

export const metadata: Metadata = { title: "Your check-in", robots: { index: false, follow: false } };

/**
 * A check-in answered from the email link, without signing in (Spec C M08.03). The link works only for
 * that person's check-in until the end of their next working day; it can do nothing else.
 */
export default async function CheckInLinkPage({ params }: { params: Promise<{ token: string }> }) {
    const { token } = await params;
    const view = await (await services()).checkIns.byLink(token);
    return <LinkCheckIn token={token} view={view} />;
}
