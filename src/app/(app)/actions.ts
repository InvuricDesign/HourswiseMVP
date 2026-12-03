"use server";

import { redirect } from "next/navigation";
import { signOut } from "@/server/auth/service";

export async function signOutAction() {
    await signOut();
    redirect("/log-in");
}
