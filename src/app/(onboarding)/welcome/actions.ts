"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/lib/form-state";
import { companyDetailsSchema } from "@/server/services/workspace-service";
import { requireVerifiedUser } from "@/server/session";

/** W01 TF02 server actions. */

const detailsFrom = (form: FormData) => ({
    name: String(form.get("name") ?? ""),
    website: String(form.get("website") ?? ""),
    sizeBand: String(form.get("sizeBand") ?? ""),
    industry: String(form.get("industry") ?? ""),
    timezone: String(form.get("timezone") ?? ""),
});

const fieldErrorsOf = (issues: { path: PropertyKey[]; message: string }[]) => {
    const out: Record<string, string> = {};
    for (const i of issues) out[String(i.path[0] ?? "form")] ??= i.message;
    return out;
};

/** Step 1: validate, warn about a possible duplicate workspace, then get suggested settings. */
export async function checkCompanyAction(_prev: FormState, form: FormData): Promise<FormState> {
    const { user, services } = await requireVerifiedUser();
    const values = detailsFrom(form);
    const parsed = companyDetailsSchema.safeParse(values);
    if (!parsed.success) return { status: "error", fieldErrors: fieldErrorsOf(parsed.error.issues), values };

    if (form.get("confirmDuplicate") !== "1") {
        const check = await services.workspaces.checkDetails(user, parsed.data);
        if (check.ok && check.data.duplicates.length > 0) {
            return { status: "error", code: "possible_duplicate", message: check.data.duplicates.map((d) => d.name).join(", "), values };
        }
    }

    const suggestion = await services.workspaces.suggestSettings(user, parsed.data);
    return { status: "success", values: { ...values, suggestion: JSON.stringify(suggestion) } };
}

/** Step 2: create the workspace with the reviewed settings. The creator becomes admin. */
export async function createWorkspaceAction(_prev: FormState, form: FormData): Promise<FormState> {
    const { user, services } = await requireVerifiedUser();
    const values = detailsFrom(form);
    const parsed = companyDetailsSchema.safeParse(values);
    if (!parsed.success) return { status: "error", message: "Some company details need fixing. Go back to step 1.", values };

    let settings: unknown;
    try {
        settings = JSON.parse(String(form.get("settings") ?? "{}"));
    } catch {
        settings = {};
    }

    const created = await services.workspaces.create(user, parsed.data, settings);
    if (!created.ok) return { status: "error", code: created.error.code, message: created.error.message, fieldErrors: created.error.fieldErrors, values };

    revalidatePath("/", "layout");
    redirect("/home");
}
