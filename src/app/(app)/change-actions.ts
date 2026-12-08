"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ImpactDraft } from "@/server/domain/change";
import { applyNowSchema, broadcastSchema, captureSchema, costSchema, decisionSchema, detailsSchema, sendSchema } from "@/server/services/change-service";
import type { ScanView } from "@/server/services/risk-scan-service";
import { requireWorkspace } from "@/server/session";

/** Server actions for change control (Spec C M11) and the AI risk scan (M10.05). */

type Done = { ok: true; message?: string; id?: string } | { ok: false; message: string; code?: string };
const uuid = z.string().uuid();
const bad: Done = { ok: false, message: "That link isn't valid. Refresh the page and try again." };
const first = (e: z.ZodError) => e.issues[0]?.message ?? "Check the details.";
const refresh = (projectId?: string) => revalidatePath(projectId ? `/projects/${projectId}` : "/projects", "layout");

async function ctx() {
    const { user, company, services } = await requireWorkspace();
    return { c: { user, company }, services };
}

export async function captureChangeAction(projectId: string, input: unknown): Promise<Done & { duplicateOf?: number | null }> {
    if (!uuid.safeParse(projectId).success) return bad;
    const parsed = captureSchema.safeParse(input);
    if (!parsed.success) return { ok: false, message: first(parsed.error) };
    const { c, services } = await ctx();
    const r = await services.changes.capture(c, projectId, parsed.data);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh(projectId);
    return { ok: true, id: r.data.id, duplicateOf: r.data.duplicateOf, message: `CR-${String(r.data.number).padStart(2, "0")} captured.` };
}

export async function updateChangeAction(changeId: string, input: unknown): Promise<Done> {
    if (!uuid.safeParse(changeId).success) return bad;
    const parsed = detailsSchema.safeParse(input);
    if (!parsed.success) return { ok: false, message: first(parsed.error) };
    const { c, services } = await ctx();
    const r = await services.changes.updateDetails(c, changeId, parsed.data);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: "Saved." };
}

export async function removeChangeAction(changeId: string): Promise<Done & { projectId?: string }> {
    if (!uuid.safeParse(changeId).success) return bad;
    const { c, services } = await ctx();
    const r = await services.changes.remove(c, changeId);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh(r.data.projectId);
    return { ok: true, projectId: r.data.projectId, message: "Request removed." };
}

export async function saveImpactAction(
    changeId: string,
    impact: unknown,
    cost?: unknown,
): Promise<Done & { endDays?: number | null; duplicateOf?: number | null }> {
    if (!uuid.safeParse(changeId).success) return bad;
    let parsedCost: z.infer<typeof costSchema> | undefined;
    if (cost !== undefined) {
        const pc = costSchema.safeParse(cost);
        if (!pc.success) return { ok: false, message: "Enter the cost change as a number." };
        parsedCost = pc.data;
    }
    const { c, services } = await ctx();
    const r = await services.changes.saveImpact(c, changeId, impact, parsedCost);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, endDays: r.data.endDays, duplicateOf: r.data.duplicateOf, message: "Impact saved." };
}

export async function draftImpactAction(changeId: string): Promise<{ ok: true; draft: ImpactDraft } | { ok: false; message: string; code?: string }> {
    if (!uuid.safeParse(changeId).success) return bad as { ok: false; message: string };
    const { c, services } = await ctx();
    const r = await services.changes.draftImpact(c, changeId);
    if (!r.ok) return { ok: false, message: r.error.message, code: r.error.code };
    refresh();
    return { ok: true, draft: r.data };
}

export async function decideChangeAction(changeId: string, input: unknown): Promise<Done> {
    if (!uuid.safeParse(changeId).success) return bad;
    const parsed = decisionSchema.safeParse(input);
    if (!parsed.success) return { ok: false, message: first(parsed.error) };
    const { c, services } = await ctx();
    const r = await services.changes.decide(c, changeId, parsed.data);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    const d = parsed.data.decision;
    return {
        ok: true,
        message:
            d === "proceed" ? "Going ahead." : d === "reject" ? "Rejected." : `Deferred until ${parsed.data.decision === "defer" ? parsed.data.until : ""}.`,
    };
}

export async function reopenChangeAction(changeId: string): Promise<Done> {
    if (!uuid.safeParse(changeId).success) return bad;
    const { c, services } = await ctx();
    const r = await services.changes.reopen(c, changeId);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: "Reopened for assessment." };
}

export async function clientSummaryAction(
    changeId: string,
    showCost: boolean,
    useAi: boolean,
): Promise<{ ok: true; text: string; ai: boolean } | { ok: false; message: string }> {
    if (!uuid.safeParse(changeId).success) return bad as { ok: false; message: string };
    const { c, services } = await ctx();
    const r = await services.changes.clientSummary(c, changeId, { showCost, useAi });
    return r.ok ? { ok: true, ...r.data } : { ok: false, message: r.error.message };
}

export async function sendChangeAction(changeId: string, input: unknown): Promise<Done> {
    if (!uuid.safeParse(changeId).success) return bad;
    const parsed = sendSchema.safeParse(input);
    if (!parsed.success) return { ok: false, message: first(parsed.error) };
    const { c, services } = await ctx();
    const r = await services.changes.send(c, changeId, parsed.data);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: "Sent to the client." };
}

export async function reviseChangeAction(changeId: string): Promise<Done> {
    if (!uuid.safeParse(changeId).success) return bad;
    const { c, services } = await ctx();
    const r = await services.changes.revise(c, changeId);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: "This is now a new version. Update the impact and send it again." };
}

export async function applyChangeAction(changeId: string): Promise<Done & { version?: number }> {
    if (!uuid.safeParse(changeId).success) return bad;
    const { c, services } = await ctx();
    const r = await services.changes.apply(c, changeId);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, version: r.data.version, message: `Applied. Baseline v${r.data.version} is saved.` };
}

export async function applyNowChangeAction(changeId: string, form: FormData): Promise<Done & { version?: number }> {
    if (!uuid.safeParse(changeId).success) return bad;
    const parsed = applyNowSchema.safeParse({
        agreedByUser: (form.get("agreedByUser") as string) || null,
        agreedByName: (form.get("agreedByName") as string) || null,
        agreedHow: form.get("agreedHow") || undefined,
        agreedOn: form.get("agreedOn"),
    });
    if (!parsed.success) return { ok: false, message: first(parsed.error) };
    const file = form.get("attachment");
    const { c, services } = await ctx();
    const r = await services.changes.applyNow(c, changeId, parsed.data, file instanceof File && file.size > 0 ? file : null);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, version: r.data.version, message: `Applied. Baseline v${r.data.version} is saved with how it was agreed.` };
}

export async function broadcastDraftAction(changeId: string, useAi: boolean) {
    if (!uuid.safeParse(changeId).success) return { ok: false as const, message: "That link isn't valid." };
    const { c, services } = await ctx();
    const r = await services.changes.broadcastDraft(c, changeId, useAi);
    return r.ok ? { ok: true as const, ...r.data } : { ok: false as const, message: r.error.message };
}

export async function broadcastChangeAction(changeId: string, input: unknown): Promise<Done> {
    if (!uuid.safeParse(changeId).success) return bad;
    const parsed = broadcastSchema.safeParse(input);
    if (!parsed.success) return { ok: false, message: first(parsed.error) };
    const { c, services } = await ctx();
    const r = await services.changes.broadcast(c, changeId, parsed.data);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: `Sent to ${r.data.sent} ${r.data.sent === 1 ? "person" : "people"}.` };
}

export async function attachToChangeAction(changeId: string, form: FormData): Promise<Done> {
    if (!uuid.safeParse(changeId).success) return bad;
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Choose a file first." };
    const { c, services } = await ctx();
    const r = await services.changes.attach(c, changeId, file);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return { ok: true, message: "File attached." };
}

export async function changeFileLinkAction(changeId: string, path: string): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
    if (!uuid.safeParse(changeId).success || typeof path !== "string" || path.length > 600) return { ok: false, message: "That file isn't available." };
    const { services } = await ctx();
    const r = await services.changes.attachmentLink(changeId, path);
    return r.ok ? { ok: true, url: r.data } : { ok: false, message: r.error.message };
}

/* ------------------------------ AI risk scan (M10.05) ------------------------------ */

export async function scanRisksAction(projectId: string): Promise<{ ok: true; view: ScanView } | { ok: false; message: string; code?: string }> {
    if (!uuid.safeParse(projectId).success) return { ok: false, message: "That link isn't valid." };
    const { c, services } = await ctx();
    const r = await services.riskScan.scan(c, projectId);
    return r.ok ? { ok: true, view: r.data } : { ok: false, message: r.error.message, code: r.error.code };
}

export async function keepRiskAction(projectId: string, key: string): Promise<Done> {
    if (!uuid.safeParse(projectId).success || typeof key !== "string" || key.length > 40) return bad;
    const { c, services } = await ctx();
    const r = await services.riskScan.keep(c, projectId, key);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh(projectId);
    return { ok: true, id: r.data.riskId, message: "Added to the register as Open. Confirm its likelihood and impact." };
}

export async function dismissRiskAction(projectId: string, key: string, reason: string | null): Promise<Done> {
    if (!uuid.safeParse(projectId).success || typeof key !== "string" || key.length > 40) return bad;
    const { c, services } = await ctx();
    const r = await services.riskScan.dismiss(c, projectId, key, typeof reason === "string" ? reason.slice(0, 1000) : null);
    if (!r.ok) return { ok: false, message: r.error.message };
    return { ok: true, message: "Dismissed. It won't be suggested again unless the facts behind it change." };
}
