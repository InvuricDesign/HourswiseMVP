import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { VerifyEmailPanel } from "@/components/hourswise/auth/auth-forms";
import { services } from "@/server/container";

export const metadata: Metadata = { title: "Check your email" };

/** The address verification emails come from, named in the "Can't find it?" tip (M01.02). */
const SENDER = process.env.NEXT_PUBLIC_AUTH_EMAIL_SENDER || "noreply@mail.app.supabase.io";

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ email?: string; name?: string; status?: string }> }) {
    const { email, name, status } = await searchParams;
    // A signed in but unverified person lands here from the app: use their email.
    const user = email ? null : await (await services()).auth.currentUser();
    if (user?.emailVerified && status !== "link_invalid") redirect("/start");
    return <VerifyEmailPanel email={email ?? user?.email} name={name} status={status} sender={SENDER} />;
}
