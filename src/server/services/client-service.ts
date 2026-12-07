import { z } from "zod";
import type { CompanyRecord } from "@/server/domain/company";
import { normaliseWebsite, parseHolidayRows } from "@/server/domain/company";
import { type ClientOrg, accessMessage, nearClientMatch } from "@/server/domain/people";
import type { AuthUser } from "@/server/domain/user";
import type { ClientRepository } from "@/server/ports";
import { type Result, fail, ok } from "@/server/result";
import type { ChangeHistoryService } from "./change-history-service";

export const clientSchema = z.object({
    name: z.string().trim().min(1, "Enter the client's name.").max(160, "Use 160 characters or fewer."),
    website: z
        .string()
        .trim()
        .max(200)
        .optional()
        .default("")
        .refine((v) => v === "" || normaliseWebsite(v) !== null, "Enter a website like flick.io, or leave it empty."),
    internalNotes: z.string().trim().max(4000, "Keep notes under 4,000 characters.").optional().default(""),
    holidays: z.array(z.array(z.string())).max(500).optional(),
});

const errorsOf = (issues: { path: PropertyKey[]; message: string }[]) => {
    const out: Record<string, string> = {};
    for (const i of issues) out[String(i.path[0] ?? "form")] ??= i.message;
    return out;
};

const domainOf = (website: string | null) => {
    if (!website) return null;
    try {
        return new URL(website).hostname.replace(/^www\./, "").toLowerCase();
    } catch {
        return null;
    }
};

/** Client organisations (Spec A, M03.03): set up once with their people and projects. */
export class ClientService {
    constructor(
        private readonly clients: ClientRepository,
        private readonly history: ChangeHistoryService,
    ) {}

    list(companyId: string): Promise<ClientOrg[]> {
        return this.clients.list(companyId);
    }

    get(companyId: string, id: string) {
        return this.clients.get(companyId, id);
    }

    people(id: string) {
        return this.clients.people(id);
    }

    portalProjects(companyId: string) {
        return this.clients.portalProjects(companyId);
    }

    /** Add client. A near match asks "Did you mean Flick?" first, unless the person already said it's a different client. */
    async create(user: AuthUser, company: CompanyRecord, input: unknown, confirmedNew = false): Promise<Result<{ id: string }>> {
        if (company.role === "leadership") return fail("not_allowed", "Internal Leadership can't add clients.");
        const parsed = clientSchema.safeParse(input);
        if (!parsed.success) return fail("invalid", "Check the highlighted fields.", errorsOf(parsed.error.issues));
        const d = parsed.data;
        if (!confirmedNew) {
            const near = nearClientMatch(d.name, await this.clients.list(company.id));
            if (near) return fail("near_match", `Did you mean ${near.name}?`, { name: near.id });
        }
        const holidays = d.holidays ? parseHolidayRows(d.holidays).good : [];
        const website = d.website ? normaliseWebsite(d.website) : null;
        const created = await this.clients.create(company.id, user.id, {
            name: d.name,
            website,
            domain: domainOf(website),
            internalNotes: d.internalNotes || null,
            holidays,
        });
        if (created.ok)
            await this.history.recordEvent({ companyId: company.id, projectId: null, changedBy: user.id }, "client", created.data.id, "created", d.name);
        return created;
    }

    async update(user: AuthUser, company: CompanyRecord, id: string, input: unknown): Promise<Result<null>> {
        if (company.role === "leadership") return fail("not_allowed", "Internal Leadership can't change clients.");
        const before = await this.clients.get(company.id, id);
        if (!before) return fail("not_found", "We couldn't find that client.");
        const parsed = clientSchema.safeParse(input);
        if (!parsed.success) return fail("invalid", "Check the highlighted fields.", errorsOf(parsed.error.issues));
        const d = parsed.data;
        const website = d.website ? normaliseWebsite(d.website) : null;
        const holidays = d.holidays ? parseHolidayRows(d.holidays).good : before.holidays;
        const patch = { name: d.name, website, domain: domainOf(website), internalNotes: d.internalNotes || null, holidays };
        const saved = await this.clients.update(id, patch);
        if (saved.ok) {
            await this.history.recordPatch(
                { companyId: company.id, projectId: null, changedBy: user.id },
                "client",
                id,
                { name: before.name, website: before.website, internalNotes: before.internalNotes, holidays: before.holidays },
                { name: patch.name, website: patch.website, internalNotes: patch.internalNotes, holidays: patch.holidays },
            );
        }
        return saved;
    }

    async uploadLogo(user: AuthUser, company: CompanyRecord, id: string, file: File | null): Promise<Result<{ url: string }>> {
        if (!(file instanceof File)) return fail("no_file", "Choose an image to upload.");
        const uploaded = await this.clients.uploadLogo(company.id, id, file);
        if (!uploaded.ok) return uploaded;
        const saved = await this.clients.update(id, { logoPath: uploaded.data.path });
        if (!saved.ok) return saved;
        await this.history.recordEvent({ companyId: company.id, projectId: null, changedBy: user.id }, "client", id, "logo", uploaded.data.path);
        return ok({ url: uploaded.data.url });
    }

    /** Archive only with no active projects; the projects blocking it are named (M03.03). */
    async setArchived(user: AuthUser, company: CompanyRecord, id: string, archived: boolean): Promise<Result<null>> {
        const r = await this.clients.setArchived(id, archived);
        if (!r.ok) {
            if (r.reason === "active_projects") {
                const names = ((r.data?.projects as { name: string }[] | undefined) ?? []).map((p) => p.name);
                return fail("active_projects", `Close ${names.join(", ")} first. A client with active projects can't be archived.`);
            }
            return fail(r.reason, accessMessage(r.reason));
        }
        await this.history.recordPatch({ companyId: company.id, projectId: null, changedBy: user.id }, "client", id, { archived: !archived }, { archived });
        return ok(null);
    }
}
