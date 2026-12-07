import type { Metadata } from "next";
import { LogInForm } from "@/components/hourswise/auth/auth-forms";

export const metadata: Metadata = { title: "Sign in" };

export default async function LogInPage({ searchParams }: { searchParams: Promise<{ next?: string; status?: string; email?: string; provider?: string }> }) {
    const { next, status, email, provider } = await searchParams;
    return <LogInForm next={next} status={status} email={email} provider={provider} />;
}
