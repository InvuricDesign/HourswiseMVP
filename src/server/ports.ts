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

export type AIUnavailableReason =
    "not_configured" | "disabled" | "out_of_credits" | "timeout" | "rate_limited" | "invalid_output" | "cut_off" | "busy" | "error";
export type AIUsage = { inputTokens: number; outputTokens: number };
export type AIResult<T> =
    { ok: true; data: T; model: string; usage?: AIUsage } | { ok: false; reason: AIUnavailableReason; message: string; usage?: AIUsage; model?: string };

/** A document handed to the AI: PDFs go as files, other formats as extracted text. */
export type AIDocument = { name: string } & ({ kind: "pdf"; base64: string } | { kind: "text"; text: string });

export type AIRequest = { system: string; prompt: string; documents?: AIDocument[]; maxTokens?: number; timeoutMs?: number };

export interface AIProvider {
    readonly isConfigured: boolean;
    askText(request: AIRequest): Promise<AIResult<string>>;
    askJSON<T>(request: AIRequest & { schema: z.ZodType<T> }): Promise<AIResult<T>>;
}

/* ----------------------------- Shared services ----------------------------- */

/** One recorded AI call (Product Definition 7, "AI run"). */
export type AIRunRecord = {
    companyId: string | null;
    userId: string | null;
    feature: string;
    inputRef: string | null;
    model: string | null;
    inputTokens: number;
    outputTokens: number;
    credits: number;
    complimentary: boolean;
    durationMs: number;
    outcome: "success" | "partial" | "failed";
    reason: string | null;
};

export interface AIRunRepository {
    record(run: AIRunRecord): Promise<void>;
}

/** A workspace's plan and the facts the limits and AI services need about it. */
export type WorkspacePlan = {
    planKey: string;
    planName: string;
    /** Limit key to value; null or missing means no limit. Overrides already applied. */
    limits: Record<string, number | null>;
    aiEnabled: boolean;
    workspaceName: string;
};

export interface LimitsRepository {
    planFor(companyId: string): Promise<WorkspacePlan | null>;
    /** Current usage per limit key (active projects, AI credits this month, seats). */
    usage(companyId: string): Promise<Record<string, number>>;
}

export type NotificationInput = {
    userId: string;
    type: string;
    title: string;
    body?: string | null;
    link?: string | null;
    projectId?: string | null;
    inApp?: boolean;
};

export type NotificationRecord = {
    id: string;
    userId: string;
    projectId: string | null;
    type: string;
    title: string;
    body: string | null;
    link: string | null;
    inApp: boolean;
    readAt: string | null;
    createdAt: string;
};

export type EmailToQueue = {
    toEmail: string;
    toUserId?: string | null;
    notificationId?: string | null;
    fromName: string;
    replyTo?: string | null;
    subject: string;
    /** Subject used when several emails are grouped into one. */
    groupSubject?: string | null;
    html: string;
    textBody: string;
    /** Emails with the same key within 15 minutes become one email. */
    groupKey?: string | null;
};

export type QueuedEmail = EmailToQueue & { id: string; sendAfter: string; status: string };

export interface NotificationRepository {
    /** Creates in app notifications; recipients outside the workspace are skipped. */
    create(companyId: string, items: NotificationInput[]): Promise<NotificationRecord[]>;
    recipientEmails(companyId: string, userIds: string[]): Promise<{ userId: string; email: string; fullName: string | null }[]>;
    queueEmail(companyId: string | null, email: EmailToQueue): Promise<Result<QueuedEmail>>;
    markEmail(id: string, status: "sent" | "logged" | "bounced" | "failed", providerId: string | null, error: string | null): Promise<void>;
    inbox(companyId: string, limit: number): Promise<NotificationRecord[]>;
    unreadCount(companyId: string): Promise<number>;
    markRead(companyId: string, ids: string[] | "all"): Promise<void>;
}

export type OutgoingEmail = { to: string; fromName: string; replyTo: string | null; subject: string; html: string; text: string };

export interface EmailSender {
    /** "provider" sends real email; "log" only records it (development without an email account). */
    readonly kind: "provider" | "log";
    send(email: OutgoingEmail): Promise<Result<{ providerId: string | null }>>;
}

export type ChangeEntry = {
    companyId: string;
    projectId: string | null;
    recordType: string;
    recordId: string;
    field: string;
    oldValue: unknown;
    newValue: unknown;
    viaAi: boolean;
    changedBy: string;
};

export interface ChangeHistoryRepository {
    record(entries: ChangeEntry[]): Promise<void>;
    forRecord(recordType: string, recordId: string): Promise<(ChangeEntry & { id: string; createdAt: string })[]>;
}

/** Privileged access used only by scheduled jobs (never by a person's request). */
export interface JobsRepository {
    dueEmails(limit: number): Promise<QueuedEmail[]>;
    markEmail(id: string, status: "sent" | "logged" | "bounced" | "failed", providerId: string | null, error: string | null): Promise<void>;
}
