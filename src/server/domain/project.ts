import { z } from "zod";
import { isCurrency } from "@/lib/currencies";

export type ProjectKind = "client" | "internal";
export type ProjectStatus = "setup" | "planning" | "active" | "on_hold" | "closed";

/** Who sees a project's budget, besides Admins and Internal Leadership (who always do). Client users never do. */
export const BUDGET_VISIBILITY = ["admins", "pms", "team"] as const;
export type BudgetVisibility = (typeof BUDGET_VISIBILITY)[number];
export const BUDGET_VISIBILITY_LABELS: Record<BudgetVisibility, { label: string; hint: string }> = {
    admins: {
        label: "Admins and Leadership only",
        hint: "PMs and Team Members never see the budget, the budget read from documents, or restricted documents.",
    },
    pms: { label: "Admins, Leadership and the project's PMs", hint: "The project's PMs see the budget too. Team Members don't." },
    team: { label: "Everyone on the project team", hint: "Every internal person on the project sees the budget. Client users never do." },
};

export type ProjectRecord = {
    id: string;
    companyId: string;
    name: string;
    kind: ProjectKind;
    status: ProjectStatus;
    description: string | null;
    /** Copy of the client organisation's name, kept in step by the database. */
    clientName: string | null;
    clientOrgId: string | null;
    startDate: string | null;
    endDate: string | null;
    timezone: string | null;
    clientTimezone: string | null;
    /** Rich text as Markdown: headings and bullets (M05.01 step 2). */
    scopeSummary: string | null;
    deliverables: string[];
    budgetAmount: number | null;
    budgetCurrency: string | null;
    /** Budget as written when it isn't a plain amount ("TBD", "48k plus travel"). */
    budgetNote: string | null;
    setupMarks: SetupMarks;
    /** Who may upload documents on this project; null follows the workspace default (M06.01). */
    documentUploaders: "pms_and_members" | "pms_only" | null;
    /** M07.07.S2 override of the workspace's plan change setting; null inherits it. */
    planChanges: "pm_decides" | "change_request" | "inform_only" | null;
    archivedAt: string | null;
    /** Spec D M17.06: closed projects are read only, like archived ones, but don't count toward the limit. */
    closedAt?: string | null;
    closedWithoutAcceptance?: string | null;
    /** M05.05: a note the PM adds beside the calculated health (it never overrides it). */
    healthNote: { text: string; by: string | null; at: string } | null;
    /** M05.05 thresholds, as stored; read with readHealthSettings. */
    healthSettings: unknown;
    /** M14.02: the PM hid the status from the client portal. */
    clientStatusHidden: boolean;
    /** Who sees the budget on this project; null follows the workspace (budget visibility, 8 Dec 2026). */
    budgetVisibility: BudgetVisibility | null;
    /** Whether the person reading this record may see the budget. When false the budget fields are always null. */
    canSeeBudget: boolean;
    source: "manual" | "documents";
    createdAt: string;
    updatedAt: string;
};

export type SetupMarks = { no_documents?: boolean; no_checkins?: boolean };

export type NewProjectRecord = Omit<
    ProjectRecord,
    | "id"
    | "clientStatusHidden"
    | "status"
    | "createdAt"
    | "updatedAt"
    | "clientName"
    | "setupMarks"
    | "archivedAt"
    | "documentUploaders"
    | "planChanges"
    | "healthNote"
    | "healthSettings"
    | "budgetVisibility"
    | "canSeeBudget"
> & {
    createdBy: string;
};

export type ContactInput = { name: string; email: string | null; role: string | null };

export type DocumentRecord = { id: string; fileName: string; mimeType: string | null; sizeBytes: number | null; createdAt: string };

/* ------------------------------------ Steps (M05.01) ------------------------------------ */

export const SETUP_STEPS = ["client", "details", "documents", "people", "review"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];
export const isSetupStep = (s: unknown): s is SetupStep => typeof s === "string" && (SETUP_STEPS as readonly string[]).includes(s);

export const STEP_LABELS: Record<SetupStep, string> = {
    client: "Client",
    details: "Details",
    documents: "Documents",
    people: "People",
    review: "Review",
};

const uuid = z.string().uuid();
const text = (max: number) => z.string().max(max).default("");

/**
 * Everything typed in the steps, as saved in a draft. Loose on purpose: a draft can be
 * half filled. Create validates with createProjectSchema.
 */
export const setupValuesSchema = z.object({
    kind: z.enum(["client", "internal"]).nullable().default(null),
    clientOrgId: uuid.nullable().default(null),
    /** A client created inline (name, website); created at Create, after "Did you mean...". */
    newClient: z
        .object({ name: text(160), website: text(200), confirmedNew: z.boolean().default(false) })
        .nullable()
        .default(null),
    name: text(160),
    scopeSummary: text(20_000),
    startDate: text(10),
    endDate: text(10),
    timezone: text(64),
    clientTimezone: text(64),
    budgetAmount: text(20),
    budgetCurrency: text(3),
    budgetNote: text(200),
    deliverables: z.array(z.string().max(300)).max(60).default([]),
    team: z
        .array(z.object({ userId: uuid, role: z.enum(["pm", "member"]) }))
        .max(100)
        .default([]),
    teamInvites: z
        .array(z.object({ email: z.string().max(254), role: z.enum(["pm", "member"]) }))
        .max(50)
        .default([]),
    teamLater: z.boolean().default(false),
    clientUsers: z
        .array(z.object({ userId: uuid }))
        .max(100)
        .default([]),
    clientInvites: z
        .array(z.object({ name: z.string().max(120), email: z.string().max(254), approver: z.boolean().default(false) }))
        .max(50)
        .default([]),
    clientLater: z.boolean().default(false),
    /** Fields the PM typed or edited: Fill details never overwrites them (M05.01.S2). */
    touched: z.array(z.string().max(40)).max(40).default([]),
});
export type SetupValues = z.infer<typeof setupValuesSchema>;

export const emptySetupValues = (): SetupValues => setupValuesSchema.parse({});

/** Drafts are read tolerantly: anything invalid falls back to empty rather than breaking the page. */
export function readSetupValues(stored: unknown): SetupValues {
    const parsed = setupValuesSchema.safeParse(stored ?? {});
    if (parsed.success) return parsed.data;
    const base = emptySetupValues();
    const raw = (stored && typeof stored === "object" ? stored : {}) as Record<string, unknown>;
    for (const key of Object.keys(base) as (keyof SetupValues)[]) {
        const one = setupValuesSchema.shape[key].safeParse(raw[key]);
        if (one.success) (base as Record<string, unknown>)[key] = one.data;
    }
    return base;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type SetupProblem = { step: SetupStep; field: string; message: string };

/** The amount as typed ("48,000", "48000.50") to a number, or null when empty; NaN when unreadable. */
export function parseAmount(raw: string): number | null {
    const v = raw.trim().replace(/,/g, "");
    if (!v) return null;
    return /^\d+(\.\d{1,2})?$/.test(v) ? Number(v) : Number.NaN;
}

/**
 * What blocks Create (shown on Review and under the field). Only the name, the type
 * and the client (for client projects) are required; everything else can wait.
 */
export function setupProblems(v: SetupValues): SetupProblem[] {
    const out: SetupProblem[] = [];
    if (!v.kind) out.push({ step: "client", field: "kind", message: "Choose a client project or an internal project." });
    if (v.kind === "client" && !v.clientOrgId && !v.newClient?.name.trim())
        out.push({ step: "client", field: "client", message: "Choose the client, or add a new one." });
    const name = v.name.trim();
    if (name.length < 2) out.push({ step: "details", field: "name", message: "Give the project a name." });
    if (v.startDate && !ISO.test(v.startDate)) out.push({ step: "details", field: "startDate", message: "Use a valid start date." });
    if (v.endDate && !ISO.test(v.endDate)) out.push({ step: "details", field: "endDate", message: "Use a valid end date." });
    if (v.startDate && v.endDate && ISO.test(v.startDate) && ISO.test(v.endDate) && v.endDate < v.startDate)
        out.push({ step: "details", field: "endDate", message: "The end date is before the start date." });
    if (!v.timezone.trim()) out.push({ step: "details", field: "timezone", message: "Choose the project time zone." });
    const amount = parseAmount(v.budgetAmount);
    if (Number.isNaN(amount)) out.push({ step: "details", field: "budgetAmount", message: "Enter the budget as a number, like 48000." });
    if (amount !== null && !Number.isNaN(amount) && !isCurrency(v.budgetCurrency))
        out.push({ step: "details", field: "budgetCurrency", message: "Choose the budget currency." });
    for (const i of v.teamInvites)
        if (!EMAIL.test(i.email.trim())) out.push({ step: "people", field: "teamInvites", message: `${i.email || "An invite"} isn't a valid email.` });
    for (const i of v.clientInvites) {
        if (!EMAIL.test(i.email.trim())) out.push({ step: "people", field: "clientInvites", message: `${i.email || "A client invite"} isn't a valid email.` });
        if (!i.name.trim()) out.push({ step: "people", field: "clientInvites", message: `Add a name for ${i.email || "the client user"}.` });
    }
    return out;
}

/** "Will be added to setup items" on Review: what was left empty. */
export function laterItems(v: SetupValues, documentCount: number): string[] {
    const out: string[] = [];
    if (!v.startDate) out.push("Project dates");
    if (documentCount === 0) out.push("Documents");
    if (v.team.length === 0 && v.teamInvites.length === 0) out.push("Team");
    if (v.kind === "client" && v.clientUsers.length === 0 && v.clientInvites.length === 0) out.push("Client people");
    out.push("Plan", "Check-ins");
    return out;
}

/** Validated input for Create. */
export type CreateProjectInput = {
    kind: ProjectKind;
    clientOrgId: string | null;
    newClient: { name: string; website: string; confirmedNew: boolean } | null;
    name: string;
    scopeSummary: string | null;
    startDate: string | null;
    endDate: string | null;
    timezone: string;
    clientTimezone: string | null;
    budgetAmount: number | null;
    budgetCurrency: string | null;
    budgetNote: string | null;
    deliverables: string[];
    team: SetupValues["team"];
    teamInvites: SetupValues["teamInvites"];
    clientUsers: SetupValues["clientUsers"];
    clientInvites: SetupValues["clientInvites"];
};

const orNull = (s: string) => (s.trim() ? s.trim() : null);

export function toCreateInput(v: SetupValues): { ok: true; input: CreateProjectInput } | { ok: false; problems: SetupProblem[] } {
    const problems = setupProblems(v);
    if (problems.length) return { ok: false, problems };
    const kind = v.kind as ProjectKind;
    const amount = parseAmount(v.budgetAmount);
    return {
        ok: true,
        input: {
            kind,
            clientOrgId: kind === "client" ? v.clientOrgId : null,
            newClient:
                kind === "client" && !v.clientOrgId && v.newClient
                    ? { ...v.newClient, name: v.newClient.name.trim(), website: v.newClient.website.trim() }
                    : null,
            name: v.name.trim(),
            scopeSummary: orNull(v.scopeSummary),
            startDate: orNull(v.startDate),
            endDate: orNull(v.endDate),
            timezone: v.timezone.trim(),
            clientTimezone: kind === "client" ? orNull(v.clientTimezone) : null,
            budgetAmount: amount,
            budgetCurrency: amount === null ? null : v.budgetCurrency,
            budgetNote: orNull(v.budgetNote),
            deliverables: v.deliverables.map((d) => d.trim()).filter(Boolean),
            team: v.team,
            teamInvites: v.teamInvites.map((i) => ({ ...i, email: i.email.trim().toLowerCase() })),
            clientUsers: kind === "client" ? v.clientUsers : [],
            clientInvites: kind === "client" ? v.clientInvites.map((i) => ({ ...i, name: i.name.trim(), email: i.email.trim().toLowerCase() })) : [],
        },
    };
}

/* -------------------------------- Edit details (M05.09) -------------------------------- */

const isoDate = z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null)
    .refine((v) => v === null || ISO.test(v), "Use a valid date.");

const optionalText = (max: number) =>
    z
        .string()
        .trim()
        .max(max, `Use ${max} characters or fewer.`)
        .transform((v) => (v === "" ? null : v))
        .nullable()
        .optional()
        .transform((v) => v ?? null);

/** Project details as edited after creation. The client is changed separately (M05.02). */
export const projectDetailsSchema = z
    .object({
        name: z.string().trim().min(2, "Give the project a name.").max(160, "Use 160 characters or fewer."),
        scopeSummary: optionalText(20_000),
        startDate: isoDate,
        endDate: isoDate,
        timezone: z.string().trim().min(1, "Choose the project time zone.").max(64),
        clientTimezone: optionalText(64),
        budgetAmount: z.string().trim().max(20).default(""),
        budgetCurrency: z.string().trim().max(3).default(""),
        budgetNote: optionalText(200),
        deliverables: z.array(z.string().trim().min(1).max(300)).max(60).default([]),
    })
    .superRefine((v, ctx) => {
        if (v.startDate && v.endDate && v.endDate < v.startDate)
            ctx.addIssue({ code: "custom", path: ["endDate"], message: "The end date is before the start date." });
        const amount = parseAmount(v.budgetAmount);
        if (Number.isNaN(amount)) ctx.addIssue({ code: "custom", path: ["budgetAmount"], message: "Enter the budget as a number, like 48000." });
        else if (amount !== null && !isCurrency(v.budgetCurrency))
            ctx.addIssue({ code: "custom", path: ["budgetCurrency"], message: "Choose the budget currency." });
    });
export type ProjectDetails = z.infer<typeof projectDetailsSchema>;

/* ------------------------------ Setup items (M05.03) ------------------------------ */

export type SetupKey = "dates" | "documents" | "team" | "client_people" | "plan" | "checkins";

export type SetupFacts = {
    hasStart: boolean;
    documents: number;
    /** Internal people on the project, PMs included. */
    team: number;
    /** Client users on the project, or invited to it. */
    clientPeople: number;
    hasBaseline: boolean;
    marks: SetupMarks;
    /** Check-ins on for the project (its own setting, else the workspace default). */
    checkInsOn?: boolean;
};

export type SetupItem = {
    key: SetupKey;
    title: string;
    /** What finishes it, in one line. */
    description: string;
    done: boolean;
    /** The one button that resolves it. */
    action: { label: string; href: string } | null;
    /** Can be marked as not needed ("No documents for this project"). */
    markLabel?: string;
};

/**
 * The project's Setup card. Items tick themselves when done anywhere, because they are
 * worked out from the data every time, never stored. Internal projects have no client people.
 */
export function setupItems(projectId: string, kind: ProjectKind, f: SetupFacts): SetupItem[] {
    const base = `/projects/${projectId}`;
    const items: SetupItem[] = [
        {
            key: "dates",
            title: "Project dates",
            description: "Dates let Hourswise track progress and spot delays.",
            done: f.hasStart,
            action: { label: "Set dates", href: `${base}/edit#dates` },
        },
        {
            key: "documents",
            title: "Documents",
            description: "Keep the SOW, PRD or proposal in one place.",
            done: f.documents > 0 || Boolean(f.marks.no_documents),
            action: { label: "Upload documents", href: `${base}/documents` },
            markLabel: "No documents for this project",
        },
        {
            key: "team",
            title: "Team",
            description: "At least one Team Member besides the PM.",
            done: f.team >= 2,
            action: { label: "Add team", href: `${base}/team` },
        },
        {
            key: "client_people",
            title: "Client people",
            description: "Invite at least one person from the client.",
            done: f.clientPeople > 0,
            action: { label: "Invite client people", href: `${base}/team?client=1` },
        },
        {
            key: "plan",
            title: "Plan",
            description: "Approve the plan as baseline v1.",
            done: f.hasBaseline,
            action: { label: "Open the plan", href: `${base}/plan` },
        },
        {
            key: "checkins",
            title: "Check-ins",
            description: "Turn check-ins on, or mark that this project doesn't use them.",
            done: Boolean(f.checkInsOn) || Boolean(f.marks.no_checkins),
            action: { label: "Turn on check-ins", href: `${base}/edit#check-ins` },
            markLabel: "Not using check-ins",
        },
    ];
    return kind === "client" ? items : items.filter((i) => i.key !== "client_people");
}

export const pendingSetup = (items: SetupItem[]) => items.filter((i) => !i.done);

/** Archived or closed: read only for everyone (M05.10, M17.06). */
export const isReadOnly = (p: { archivedAt: string | null; status?: string; closedAt?: string | null }) =>
    !!p.archivedAt || p.status === "closed" || !!p.closedAt;
