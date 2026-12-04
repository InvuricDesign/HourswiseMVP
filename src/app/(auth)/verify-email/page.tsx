import type { Metadata } from "next";
import { VerifyEmailPanel } from "@/components/hourswise/auth/auth-forms";
import { services } from "@/server/container";

export const metadata: Metadata = { title: "Verify your email" };

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ email?: string; status?: string }> }) {
    const { email, status } = await searchParams;
    // A signed in but unverified user lands here from the app: use their email.
    const user = email ? null : await (await services()).auth.currentUser();
    return <VerifyEmailPanel email={email ?? user?.email} status={status} />;
}
