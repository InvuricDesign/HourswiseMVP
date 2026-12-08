"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { SECTION_KEYS } from "@/server/domain/reports";
import { requireWorkspace } from "@/server/session";

/**
 * Spec D M15 actions: templates, generate, edit, verify, share and versions. Failures answer with a plain message;
 * nothing typed is lost on the screen.
 */

export type Done = { ok: true; id?: string; message?: string } | { ok: false; message: string };
const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");
const bad: Done = { ok: false, message: "Something in that request wasn't valid. Refresh and try again." };
const first = (e: z.ZodError) => e.issues[0]?.message ?? bad.message;
const refresh = () => revalidatePath("/", "layout");
const answer = (r: { ok: true; data?: unknown } | { ok: false; error: { message: string } }, message: string, id?: string): Done =>
    r.ok ? (refresh(), { ok: true, message, id }) : { ok: false, message: r.error.message };
const sections = z.array(z.object({ key: z.enum(SECTION_KEYS), on: z.boolean() })).max(20);

export async function createReportAction(projectId: string, input: unknown): Promise<Done> {
    const parsed = z.object({ templateId: uuid, start: day, end: day }).safeParse(input);
    if (!uuid.safeParse(projectId).success) return bad;
    if (!parsed.success) return { ok: false, message: first(parsed.error) };
    const { user, company, services } = await requireWorkspace();
    const r = await services.reports.create({ user, company }, projectId, parsed.data);
    return answer(r, "Report generated.", r.ok ? r.data.id : undefined);
}

export async function editReportTextAction(id: string, key: string, text: string | null): Promise<Done> {
    const k = z.enum([...SECTION_KEYS, "insights", "summary", "intro"]).safeParse(key);
    if (!uuid.safeParse(id).success || !k.success || (text !== null && typeof text !== "string")) return bad;
    const { user, company, services } = await requireWorkspace();
    return answer(await services.reports.editText({ user, company }, id, k.data, text?.slice(0, 4000) ?? null), "Saved.");
}

export async function keepAiTextAction(id: string, key: string): Promise<Done> {
    const k = z.enum([...SECTION_KEYS, "insights", "summary"]).safeParse(key);
    if (!uuid.safeParse(id).success || !k.success) return bad;
    const { user, company, services } = await requireWorkspace();
    return answer(await services.reports.keepAi({ user, company }, id, k.data), "Kept as reviewed.");
}

export async function draftNarrativeAction(id: string): Promise<Done> {
    if (!uuid.safeParse(id).success) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.reports.draftNarrative({ user, company }, id);
    return answer(r, r.ok ? `AI drafted ${r.data.filled} ${r.data.filled === 1 ? "paragraph" : "paragraphs"}. Review each one.` : "");
}

export async function refreshReportAction(id: string): Promise<Done> {
    if (!uuid.safeParse(id).success) return bad;
    const { user, company, services } = await requireWorkspace();
    return answer(await services.reports.refresh({ user, company }, id), "Refreshed from current data. Verify again before sharing.");
}

export async function acceptProblemAction(id: string, key: string): Promise<Done> {
    if (!uuid.safeParse(id).success || typeof key !== "string" || key.length > 200) return bad;
    const { user, company, services } = await requireWorkspace();
    return answer(await services.reports.accept({ user, company }, id, key), "Accepted.");
}

export async function verifyReportAction(id: string): Promise<Done> {
    if (!uuid.safeParse(id).success) return bad;
    const { user, company, services } = await requireWorkspace();
    return answer(await services.reports.verify({ user, company }, id), "Marked verified.");
}

export async function shareReportAction(id: string, input: unknown): Promise<Done> {
    const parsed = z.object({ memberIds: z.array(uuid).max(200), clientIds: z.array(uuid).max(200), externalIds: z.array(uuid).max(200) }).safeParse(input);
    if (!uuid.safeParse(id).success || !parsed.success) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.reports.share({ user, company }, id, parsed.data);
    if (!r.ok) return { ok: false, message: r.error.message };
    refresh();
    return {
        ok: true,
        message: r.data.failed
            ? `Shared. ${r.data.failed} PDF ${r.data.failed === 1 ? "email" : "emails"} couldn't be sent: download the PDF and send it yourself.`
            : r.data.emailed
              ? `Shared. ${r.data.emailed} external ${r.data.emailed === 1 ? "contact gets" : "contacts get"} the PDF by email.`
              : "Shared.",
    };
}

export async function newReportVersionAction(id: string): Promise<Done> {
    if (!uuid.safeParse(id).success) return bad;
    const { user, company, services } = await requireWorkspace();
    const r = await services.reports.newVersion({ user, company }, id);
    return answer(r, "New version ready to edit.", r.ok ? r.data.id : undefined);
}

export async function removeReportAction(id: string): Promise<Done> {
    if (!uuid.safeParse(id).success) return bad;
    const { user, company, services } = await requireWorkspace();
    return answer(await services.reports.remove({ user, company }, id), "Draft deleted.");
}

export async function saveTemplateAction(input: unknown): Promise<Done> {
    const parsed = z
        .object({
            id: uuid,
            name: z.string().trim().min(1, "Give the template a name.").max(120),
            audience: z.enum(["client", "internal"]),
            sections,
            intro: z.string().trim().max(2000).nullable(),
            showLogo: z.boolean(),
        })
        .safeParse(input);
    if (!parsed.success) return { ok: false, message: first(parsed.error) };
    const { user, company, services } = await requireWorkspace();
    if (company.role !== "admin") return { ok: false, message: "Only Admins change workspace templates." };
    return answer(await services.reports.saveTemplate({ user, company }, parsed.data), "Template saved.");
}

export async function copyTemplateAction(projectId: string, templateId: string, input: unknown): Promise<Done> {
    const parsed = z
        .object({ name: z.string().trim().min(1, "Give the copy a name.").max(120), sections, intro: z.string().trim().max(2000).nullable() })
        .safeParse(input);
    if (!uuid.safeParse(projectId).success || !uuid.safeParse(templateId).success) return bad;
    if (!parsed.success) return { ok: false, message: first(parsed.error) };
    const { user, company, services } = await requireWorkspace();
    const r = await services.reports.copyForProject({ user, company }, templateId, projectId, parsed.data);
    return answer(r, "Saved as this project's template.", r.ok ? r.data.id : undefined);
}

/** Add to report (M15.05): the PM puts one insight into a chosen draft report; it is never added on its own. */
export async function addInsightToReportAction(reportId: string, key: string): Promise<Done> {
    const k = z.enum(["recurring_delays", "estimate_accuracy", "scope_growth", "client_responsiveness", "update_health"]).safeParse(key);
    if (!uuid.safeParse(reportId).success || !k.success) return bad;
    const { user, company, services } = await requireWorkspace();
    const report = await services.reports.view({ user, company }, reportId);
    if (!report) return { ok: false, message: "We couldn't find that report." };
    const lines = await services.patterns.forReport({ user, company }, report.report.projectId, k.data, report.report.audience);
    if (!lines.ok) return { ok: false, message: lines.error.message };
    const r = await services.reports.addInsight({ user, company }, reportId, { key: k.data, title: lines.data.insight.title, lines: lines.data.lines });
    return answer(r, `Added to ${report.report.title}.`);
}
