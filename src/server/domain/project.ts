import { z } from "zod";

export type ProjectKind = "client" | "internal";
export type ProjectStatus = "setup" | "planning" | "active" | "on_hold" | "closed";

export type ProjectRecord = {
    id: string;
    companyId: string;
    name: string;
    kind: ProjectKind;
    status: ProjectStatus;
    description: string | null;
    clientName: string | null;
    /** The client organisation (Spec A, M03.03); set by the database from the client name until Spec B picks it directly. */
    clientOrgId?: string | null;
    startDate: string | null;
    endDate: string | null;
    timezone: string | null;
    scopeSummary: string | null;
    deliverables: string[];
    budget: string | null;
    source: "manual" | "documents";
    createdAt: string;
    updatedAt: string;
};

export type NewProjectRecord = Omit<ProjectRecord, "id" | "status" | "createdAt" | "updatedAt"> & { createdBy: string };

export type ContactInput = { name: string; email: string | null; role: string | null };

export type DocumentRecord = { id: string; fileName: string; mimeType: string | null; sizeBytes: number | null; createdAt: string };

const optionalText = (max: number) =>
    z
        .string()
        .trim()
        .max(max, `Use ${max} characters or fewer.`)
        .transform((v) => (v === "" ? null : v))
        .nullable()
        .optional()
        .transform((v) => v ?? null);

const isoDate = z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null)
    .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use a valid date.");

export const contactSchema = z.object({
    name: z.string().trim().min(1, "Add the contact's name.").max(120),
    email: z
        .string()
        .trim()
        .transform((v) => (v === "" ? null : v))
        .nullable()
        .refine((v) => v === null || z.string().email().safeParse(v).success, "Enter a valid email.")
        .default(null),
    role: optionalText(80),
});

/** What the PM confirms when creating a project (manual or from AI extraction). */
export const projectDraftSchema = z
    .object({
        name: z.string().trim().min(2, "Give the project a name.").max(160, "Use 160 characters or fewer."),
        kind: z.enum(["client", "internal"]),
        clientName: optionalText(120),
        description: optionalText(2000),
        startDate: isoDate,
        endDate: isoDate,
        timezone: optionalText(64),
        scopeSummary: optionalText(4000),
        deliverables: z.array(z.string().trim().min(1).max(300)).max(50).default([]),
        budget: optionalText(120),
        contacts: z.array(contactSchema).max(20).default([]),
    })
    .superRefine((v, ctx) => {
        if (v.kind === "client" && !v.clientName)
            ctx.addIssue({ code: "custom", path: ["clientName"], message: "Add the client's name, or mark this as an internal project." });
        if (v.startDate && v.endDate && v.endDate < v.startDate)
            ctx.addIssue({ code: "custom", path: ["endDate"], message: "The end date is before the start date." });
    });

export type ProjectDraft = z.infer<typeof projectDraftSchema>;

export type SetupItemId = "client_contacts" | "dates" | "documents" | "scope" | "team" | "plan";

export type SetupItem = { id: SetupItemId; title: string; description: string; optional?: boolean };

/**
 * Project entity. Knows what it still needs before it can run, so the overview can
 * list outstanding setup items (W02 TF01: a project is created even when incomplete).
 * Items are computed from the data, never stored, so they can't go out of sync.
 */
export class Project {
    constructor(
        readonly record: ProjectRecord,
        private readonly related: { contactCount: number; documentCount: number; memberCount: number; hasPlan: boolean },
    ) {}

    get id() {
        return this.record.id;
    }

    get isClientProject() {
        return this.record.kind === "client";
    }

    outstandingSetupItems(): SetupItem[] {
        const r = this.record;
        const items: SetupItem[] = [];
        if (this.isClientProject && this.related.contactCount === 0) {
            items.push({
                id: "client_contacts",
                title: "Add client contacts",
                description: `Who at ${r.clientName ?? "the client"} approves work and receives updates?`,
            });
        }
        if (!r.startDate || !r.endDate) {
            items.push({ id: "dates", title: "Set start and end dates", description: "Dates let Hourswise track progress and spot delays." });
        }
        if (this.related.documentCount === 0) {
            items.push({
                id: "documents",
                title: "Upload the SOW or PRD",
                description: "Keep agreed scope in one place. Hourswise can read it for you.",
                optional: true,
            });
        }
        if (!r.scopeSummary && r.deliverables.length === 0) {
            items.push({ id: "scope", title: "Describe the scope", description: "A short summary and the main deliverables." });
        }
        if (this.related.memberCount <= 1) {
            items.push({ id: "team", title: "Add your team", description: "Invite the people working on this project." });
        }
        if (!this.related.hasPlan) {
            items.push({ id: "plan", title: "Create the project plan", description: "Draft phases, milestones and tasks, then approve it as the baseline." });
        }
        return items;
    }

    /** Share of required setup done, 0 to 100. Optional items don't count against it. */
    setupProgress(): number {
        const required = (["client_contacts", "dates", "scope", "team", "plan"] as SetupItemId[]).filter(
            (id) => id !== "client_contacts" || this.isClientProject,
        );
        const missing = new Set(this.outstandingSetupItems().map((i) => i.id));
        const done = required.filter((id) => !missing.has(id)).length;
        return Math.round((done / required.length) * 100);
    }
}
