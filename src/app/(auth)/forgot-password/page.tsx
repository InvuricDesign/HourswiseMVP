import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/components/hourswise/auth/auth-forms";

export const metadata: Metadata = { title: "Reset your password" };

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ email?: string; status?: string }> }) {
    const { email, status } = await searchParams;
    return <ForgotPasswordForm email={email} status={status} />;
}
