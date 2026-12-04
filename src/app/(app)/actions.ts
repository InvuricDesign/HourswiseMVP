"use server";

import { redirect } from "next/navigation";
import { services } from "@/server/container";

export async function signOutAction() {
    await (await services()).auth.signOut();
    redirect("/log-in");
}
