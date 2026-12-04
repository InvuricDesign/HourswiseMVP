import type { z } from "zod";
import type { CompanyRecord, CreateCompanyRecord, DuplicateMatch } from "@/server/domain/company";
import type { Baseline, PlanItem, PlanSnapshot } from "@/server/domain/plan";
import type { ContactInput, DocumentRecord, NewProjectRecord, ProjectRecord } from "@/server/domain/project";
import type { AuthUser } from "@/server/domain/user";
import type { Result } from "@/server/result";

/**
 * Ports: the contracts the services depend on.
 *
 * Services only know these interfaces. Supabase and Anthropic are adapters that
 * implement them (src/server/adapters). Moving to Azure or AWS means writing new
 * adapters for these interfaces and changing one line each in src/server/container.ts.
 */

export type OAuthProvider = "microsoft";

export interface AuthGateway {
    currentUser(): Promise<AuthUser | null>;
    signUp(input: { fullName: string; email: string; password: string; redirectTo: string }): Promise<Result<{ needsVerification: boolean }>>;
    signIn(input: { email: string; password: string }): Promise<Result<null>>;
    resendVerification(email: string, redirectTo: string): Promise<Result<null>>;
    requestPasswordReset(email: string, redirectTo: string): Promise<Result<null>>;
    updatePassword(password: string): Promise<Result<null>>;
    exchangeEmailLinkCode(code: string): Promise<Result<null>>;
    signOut(): Promise<void>;
    startOAuth(provider: OAuthProvider, redirectTo: string): Promise<Result<{ url: string }>>;
}

export interface CompanyRepository {
    listForCurrentUser(): Promise<CompanyRecord[]>;
    findPossibleDuplicates(name: string, emailDomain: string | null): Promise<Result<DuplicateMatch[]>>;
    create(input: CreateCompanyRecord): Promise<Result<{ id: string }>>;
    countMembers(companyId: string): Promise<number>;
}

export interface ProjectRepository {
    listByCompany(companyId: string): Promise<ProjectRecord[]>;
    findById(projectId: string): Promise<ProjectRecord | null>;
    create(input: NewProjectRecord): Promise<Result<{ id: string }>>;
    update(projectId: string, patch: Partial<Omit<NewProjectRecord, "companyId" | "createdBy">>): Promise<Result<null>>;
    setStatus(projectId: string, status: ProjectRecord["status"]): Promise<Result<null>>;
    listContacts(projectId: string): Promise<(ContactInput & { id: string })[]>;
    addContacts(projectId: string, companyId: string, contacts: ContactInput[]): Promise<Result<null>>;
    listDocuments(projectId: string): Promise<DocumentRecord[]>;
    /** Stored files of a project, for reading their contents. */
    listDocumentFiles(projectId: string): Promise<StoredFile[]>;
    attachDocuments(projectId: string, companyId: string, uploadedBy: string, documents: StoredFile[]): Promise<Result<null>>;
}

export type NewPlanItem = Omit<PlanItem, "id">;

export interface PlanRepository {
    load(projectId: string): Promise<PlanSnapshot>;
    addItems(projectId: string, companyId: string, items: (NewPlanItem & { key?: string })[]): Promise<Result<Map<string, string>>>;
    updateItem(itemId: string, patch: Partial<NewPlanItem>): Promise<Result<null>>;
    updateDates(changes: { id: string; startDate: string; endDate: string }[]): Promise<Result<null>>;
    deleteItem(itemId: string): Promise<Result<null>>;
    clear(projectId: string): Promise<Result<null>>;
    addDependency(projectId: string, companyId: string, predecessorId: string, successorId: string): Promise<Result<null>>;
    removeDependency(predecessorId: string, successorId: string): Promise<Result<null>>;
    latestBaseline(projectId: string): Promise<Baseline | null>;
    saveBaseline(projectId: string, companyId: string, approvedBy: string, snapshot: PlanSnapshot): Promise<Result<{ version: number }>>;
    /** An AI draft waiting for keep or discard, with the plan it replaced. */
    findDraft(projectId: string): Promise<PlanDraft | null>;
    /** Starts a draft; if one is already open, keeps its original "previous" plan and updates the assumptions. */
    saveDraft(projectId: string, companyId: string, createdBy: string, previous: PlanSnapshot, assumptions: string[]): Promise<Result<null>>;
    deleteDraft(projectId: string): Promise<Result<null>>;
}

export type PlanDraft = { previous: PlanSnapshot; assumptions: string[]; createdAt: string };

export type StoredFile = { path: string; fileName: string; mimeType: string; sizeBytes: number };

export interface DocumentStorage {
    upload(companyId: string, folder: string, file: File): Promise<Result<StoredFile>>;
    download(path: string): Promise<Result<{ bytes: ArrayBuffer; mimeType: string }>>;
    /** Files previously uploaded to <companyId>/<folder>. */
    list(companyId: string, folder: string): Promise<StoredFile[]>;
}

export type AIUnavailableReason = "not_configured" | "timeout" | "rate_limited" | "invalid_output" | "cut_off" | "error";
export type AIResult<T> = { ok: true; data: T; model: string } | { ok: false; reason: AIUnavailableReason; message: string };

/** A document handed to the AI: PDFs go as files, other formats as extracted text. */
export type AIDocument = { name: string } & ({ kind: "pdf"; base64: string } | { kind: "text"; text: string });

export type AIRequest = { system: string; prompt: string; documents?: AIDocument[]; maxTokens?: number; timeoutMs?: number };

export interface AIProvider {
    readonly isConfigured: boolean;
    askText(request: AIRequest): Promise<AIResult<string>>;
    askJSON<T>(request: AIRequest & { schema: z.ZodType<T> }): Promise<AIResult<T>>;
}
