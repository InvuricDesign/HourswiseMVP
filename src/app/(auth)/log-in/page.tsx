import type { Metadata } from "next";
import { LogInForm } from "@/components/hourswise/auth/auth-forms";

export const metadata: Metadata = { title: "Log in" };

export default async function LogInPage({ searchParams }: { searchParams: Promise<{ next?: string; status?: string; email?: string }> }) {
    const { next, status, email } = await searchParams;
    return <LogInForm next={next} status={status} email={email} />;
}
