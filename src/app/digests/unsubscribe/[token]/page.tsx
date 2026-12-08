import type { Metadata } from "next";
import { DigestUnsubscribe } from "@/components/hourswise/governance/digest-unsubscribe";
import { services } from "@/server/container";

export const metadata: Metadata = { title: "Digest emails", robots: { index: false, follow: false } };

/**
 * The unsubscribe link in every digest (Spec D M13.02). Nothing changes until the person presses the button, so mail
 * scanners that open links don't unsubscribe anyone.
 */
export default async function DigestUnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
    const { token } = await params;
    const valid = (await services()).digests.valid(token);
    return <DigestUnsubscribe token={token} valid={valid} />;
}
