"use server";

import { revalidatePath } from "next/cache";
import type { AssistantMessage } from "@/server/ports";
import type { NextStepsView, SummaryView } from "@/server/services/project-insight-service";
import { requireWorkspace } from "@/server/session";

/**
 * Overview actions (Spec B M05.05 to M05.08): the health note, the AI summary, next steps and the
 * project assistant. Each answers with a plain message on failure; nothing typed is lost.
 */

type Fail = { ok: false; message: string; aiOff?: boolean };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AI_OFF = new Set(["not_configured", "disabled", "out_of_credits"]);
const unreachable: Fail = { ok: false, message: "We couldn't reach Hourswise. Try again." };

async function viewer(projectId: string) {
    if (!UUID.test(projectId)) return null;
    const ws = await requireWorkspace();
    return { ws, v: { userId: ws.user.id, company: ws.company, role: ws.company.role } };
}

export async function setHealthNoteAction(projectId: string, note: string): Promise<{ ok: true } | Fail> {
    const c = await viewer(projectId);
    if (!c) return unreachable;
    const r = await c.ws.services.projects.setHealthNote(c.ws.user, projectId, note);
    if (!r.ok) return { ok: false, message: r.error.message };
    revalidatePath(`/projects/${projectId}`);
    return { ok: true };
}

export async function generateSummaryAction(projectId: string): Promise<{ ok: true; summary: SummaryView } | Fail> {
    const c = await viewer(projectId);
    if (!c) return unreachable;
    const r = await c.ws.services.insights.generateSummary(projectId, c.v);
    return r.ok ? { ok: true, summary: r.data } : { ok: false, message: r.error.message, aiOff: AI_OFF.has(r.error.code) };
}

export async function refreshStepsAction(projectId: string): Promise<{ ok: true; steps: NextStepsView } | Fail> {
    const c = await viewer(projectId);
    if (!c) return unreachable;
    const r = await c.ws.services.insights.refreshSteps(projectId, c.v);
    return r.ok ? { ok: true, steps: r.data } : { ok: false, message: r.error.message, aiOff: AI_OFF.has(r.error.code) };
}

export async function dismissStepAction(projectId: string, key: string): Promise<{ ok: true } | Fail> {
    const c = await viewer(projectId);
    if (!c) return unreachable;
    const r = await c.ws.services.insights.dismissStep(projectId, c.v, key.slice(0, 120));
    return r.ok ? { ok: true } : { ok: false, message: r.error.message };
}

export async function loadThreadAction(
    projectId: string,
): Promise<{ ok: true; messages: AssistantMessage[]; ai: { available: boolean; message: string | null } } | Fail> {
    const c = await viewer(projectId);
    if (!c) return unreachable;
    const t = await c.ws.services.insights.thread(projectId, c.v);
    return { ok: true, ...t };
}

export async function askAction(projectId: string, question: string): Promise<{ ok: true; question: AssistantMessage; answer: AssistantMessage } | Fail> {
    const c = await viewer(projectId);
    if (!c) return unreachable;
    const r = await c.ws.services.insights.ask(projectId, c.v, String(question ?? ""));
    return r.ok ? { ok: true, ...r.data } : { ok: false, message: r.error.message };
}

export async function clearThreadAction(projectId: string): Promise<{ ok: true } | Fail> {
    const c = await viewer(projectId);
    if (!c) return unreachable;
    const r = await c.ws.services.insights.clear(projectId, c.v);
    return r.ok ? { ok: true } : { ok: false, message: r.error.message };
}
