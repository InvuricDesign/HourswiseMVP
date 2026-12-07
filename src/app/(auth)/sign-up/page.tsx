import type { Metadata } from "next";
import { SignUpForm } from "@/components/hourswise/auth/auth-forms";

export const metadata: Metadata = { title: "Create your account" };

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ email?: string; name?: string; status?: string; provider?: string }> }) {
    const { email, name, status, provider } = await searchParams;
    return <SignUpForm email={email} name={name} status={status} provider={provider} />;
}
