import type { Metadata } from "next";
import { SignUpForm } from "@/components/hourswise/auth/auth-forms";

export const metadata: Metadata = { title: "Create your account" };

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
    const { email } = await searchParams;
    return <SignUpForm email={email} />;
}
