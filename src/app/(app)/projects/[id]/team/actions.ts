"use server";

import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/server/session";

/** Project Team (Spec A, M03.06). The database checks that the caller manages the project. */

type R = { ok: true; message?: string } | { ok: false; message: string };
const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

export async function addTeamMemberAction(projectId: string, userId: string, role: "pm" | "member" | "client"): Promise<R> {
    if (!isUuid(projectId) || !isUuid(userId)) return { ok: false, message: "We couldn't find that person." };
    const { user, company, services } = await requireWorkspace();
    const project = (await services.projects.overview(projectId))?.project;
    if (!project) return { ok: false, message: "We couldn't find that project." };
    const r = await services.people.addToProject(user, company, { id: project.id, name: project.name }, userId, role);
    revalidatePath(`/projects/${projectId}/team`);
    return r.ok ? { ok: true, message: "Added to the project." } : { ok: false, message: r.error.message };
}

export async function setTeamRoleAction(projectId: string, userId: string, role: "pm" | "member"): Promise<R> {
    if (!isUuid(projectId) || !isUuid(userId)) return { ok: false, message: "We couldn't find that person." };
    const { user, company, services } = await requireWorkspace();
    const r = await services.people.setProjectRole(user, company, projectId, userId, role);
    revalidatePath(`/projects/${projectId}/team`);
    return r.ok
        ? { ok: true, message: role === "pm" ? "They're a PM on this project now." : "They're a Team Member on this project now." }
        : { ok: false, message: r.error.message };
}

export async function removeTeamMemberAction(projectId: string, userId: string): Promise<R> {
    if (!isUuid(projectId) || !isUuid(userId)) return { ok: false, message: "We couldn't find that person." };
    const { user, company, services } = await requireWorkspace();
    const r = await services.people.removeFromProject(user, company, projectId, userId);
    revalidatePath(`/projects/${projectId}/team`);
    return r.ok ? { ok: true, message: "Removed from the project." } : { ok: false, message: r.error.message };
}

export async function setPlanEditorAction(projectId: string, userId: string, allowed: boolean): Promise<R> {
    if (!isUuid(projectId) || !isUuid(userId)) return { ok: false, message: "We couldn't find that person." };
    const { user, company, services } = await requireWorkspace();
    const r = await services.people.setPlanEditor(user, company, projectId, userId, Boolean(allowed));
    revalidatePath(`/projects/${projectId}`, "layout");
    return r.ok ? { ok: true, message: allowed ? "They can edit the plan now." : "They can view the plan only." } : { ok: false, message: r.error.message };
}
