import type { Metadata } from "next";
import { ResetPasswordForm } from "@/components/hourswise/auth/auth-forms";
import { services } from "@/server/container";

export const metadata: Metadata = { title: "Set a new password" };

export default async function ResetPasswordPage() {
    const user = await (await services()).auth.currentUser();
    return <ResetPasswordForm hasSession={Boolean(user)} />;
}
