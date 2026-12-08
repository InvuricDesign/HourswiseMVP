import type { z } from "zod";
import type { Availability, LeaveEntry } from "@/server/domain/availability";
import type { AgreedRecord, ChangeSource, ChangeStatus, ChangeType, Impact } from "@/server/domain/change";
import type {
    CheckInAnswer,
    CheckInPerson,
    CheckInProjectInput,
    CheckInQuestion,
    CheckInStatus,
    CheckInTaskInput,
    DaySummaryLine,
    FeedEntry,
    PlannedCheckIn,
} from "@/server/domain/check-in";
import type { CompanyRecord, CreateCompanyRecord, DuplicateMatch, Holiday, HolidayRow, Membership } from "@/server/domain/company";
import type { ActionItem, LogEntry, Placement } from "@/server/domain/coordination";
import type { Reading, StoredReading } from "@/server/domain/document-reading";
import type {
    Comparison,
    DocType,
    DocumentVersion,
    Gap,
    PartValue,
    ProjectDocument,
    Requirement,
    SummaryCorrection,
    SummaryPart,
} from "@/server/domain/documents";
import type { ChecklistFacts, HomeProject, Snooze } from "@/server/domain/home";
import type { NextStep } from "@/server/domain/insights";
import type { Invitation, InvitationOutcome, JoinRequest } from "@/server/domain/invitation";
import type { ClientInvite, ClientOrg, ClientPerson, ClientRole, Directory, EmailState, Team, WorkspaceRole } from "@/server/domain/people";
import type { Baseline, BaselineKind, BaselineRecord, PlanItem, PlanSnapshot } from "@/server/domain/plan";
import type { ContactInput, DocumentRecord, NewProjectRecord, ProjectRecord, SetupFacts, SetupMarks } from "@/server/domain/project";
import type { RiskItem, RiskStatus } from "@/server/domain/risk";
import type { ScanFact, ScanSuggestion } from "@/server/domain/risk-scan";
import type { AuthUser } from "@/server/domain/user";
import type { WorkloadTask } from "@/server/domain/workload";
import type { Result } from "@/server/result";

/**
 * Ports: the contracts the services depend on.
 *
 * Services only know these interfaces. Supabase and Anthropic are adapters that
 * implement them (src/server/adapters). Moving to Azure or AWS means writing new
 * adapters for these interfaces and changing one line each in src/server/container.ts.
 */

export type OAuthProvider = "microsoft" | "google";

export interface AuthGateway {
    currentUser(): Promise<AuthUser | null>;
    /** existingVerified: the email already had a verified account; nothing was created or sent. */
    signUp(input: {
        fullName: string;
        email: string;
        password: string;
        redirectTo: string;
    }): Promise<Result<{ needsVerification: boolean; existingVerified: boolean }>>;
    signIn(input: { email: string; password: string }): Promise<Result<null>>;
    resendVerification(email: string, redirectTo: string): Promise<Result<null>>;
    requestPasswordReset(email: string, redirectTo: string): Promise<Result<null>>;
    updatePassword(password: string): Promise<Result<null>>;
    exchangeEmailLinkCode(code: string): Promise<Result<null>>;
    signOut(): Promise<void>;
    /** Ends every other session of the signed in user (after a password reset). */
    signOutOthers(): Promise<void>;
    startOAuth(provider: OAuthProvider, redirectTo: string): Promise<Result<{ url: string }>>;
}

export type SetupDraft = { step: 1 | 2; details: Record<string, string>; settings?: unknown; savedAt: string };

export interface CompanyRepository {
    listForCurrentUser(): Promise<CompanyRecord[]>;
    memberships(): Promise<Membership[]>;
    lastWorkspaceId(): Promise<string | null>;
    rememberWorkspace(companyId: string): Promise<void>;
    markWelcomed(companyId: string): Promise<void>;
    findPossibleDuplicates(name: string, websiteDomain: string | null, emailDomain: string | null): Promise<Result<DuplicateMatch[]>>;
    create(input: CreateCompanyRecord): Promise<Result<{ id: string }>>;
    countMembers(companyId: string): Promise<number>;
    loadSetupDraft(): Promise<SetupDraft | null>;
    saveSetupDraft(draft: SetupDraft | null): Promise<void>;

    /* Workspace administration (M02), Admins only by row level security. */
    updateCompany(companyId: string, patch: CompanyPatch): Promise<Result<null>>;
    holidays(companyId: string): Promise<Holiday[]>;
    addHolidays(companyId: string, rows: HolidayRow[]): Promise<Result<number>>;
    updateHoliday(id: string, row: HolidayRow): Promise<Result<null>>;
    deleteHoliday(id: string): Promise<Result<null>>;
    members(companyId: string): Promise<WorkspaceMember[]>;
    aiFeatures(companyId: string): Promise<{ feature: string; credits: number; runs: number }[]>;
    /** Active projects and their PMs, to tell PMs when working days change. */
    activeProjectPms(companyId: string): Promise<{ projectId: string; projectName: string; pmIds: string[] }[]>;
    deleteWorkspace(companyId: string, confirmName: string): Promise<Result<null>>;
    restoreWorkspace(companyId: string): Promise<Result<{ already: boolean }>>;
}

export type CompanyPatch = Partial<{
    name: string;
    website: string | null;
    websiteDomain: string | null;
    country: string;
    industry: string | null;
    sizeBand: string | null;
    timezone: string;
    logoUrl: string | null;
    settings: Record<string, unknown>;
    aiEnabled: boolean;
}>;

export type WorkspaceMember = { userId: string; name: string | null; email: string; role: "admin" | "member" | "leadership" };

/** Workspace logos (public: they appear in emails and the client portal). */
export interface LogoStorage {
    upload(companyId: string, file: File): Promise<Result<{ url: string }>>;
    remove(url: string): Promise<void>;
}

/** Everything a workspace holds, for the export (M02.07.S1). */
export type WorkspaceData = { tables: Record<string, Record<string, unknown>[]>; files: { path: string; name: string }[] };

export interface WorkspaceExportStore {
    collect(companyId: string): Promise<Result<WorkspaceData>>;
    /** Bytes of one uploaded document. */
    readFile(path: string): Promise<Uint8Array | null>;
    /** Stores the finished ZIP and returns a link valid for 24 hours. */
    save(companyId: string, zip: Uint8Array): Promise<Result<{ url: string; expiresAt: string }>>;
}

/** Counters for abuse limits. Keys are already hashed by the caller. */
export interface RateLimiter {
    /** consume false only checks. */
    hit(key: string, max: number, windowSeconds: number, consume?: boolean): Promise<{ allowed: boolean; retryAfter: number }>;
    clear(key: string): Promise<void>;
}

export interface InvitationRepository {
    preview(token: string): Promise<Invitation>;
    /** An account created from an invite link needs no verification email: the link proves the address. */
    confirmInvitedEmail(token: string): Promise<boolean>;
    accept(token: string): Promise<InvitationOutcome>;
    respond(token: string, action: "decline" | "ask_again"): Promise<{ ok: boolean; reason?: string }>;
}

export interface JoinRequestRepository {
    request(companyId: string): Promise<Result<{ id: string; already: boolean }>>;
    cancel(id: string): Promise<boolean>;
    mine(): Promise<JoinRequest[]>;
}

/** Reads a public website as plain text (M01.08.S2). Refuses private and local addresses. */
export interface WebsiteReader {
    read(url: string): Promise<Result<{ url: string; title: string | null; text: string; logoUrl: string | null }>>;
}

/** One row of the Projects list (M05.00). */
export type ProjectListRow = {
    id: string;
    name: string;
    kind: "client" | "internal";
    status: string;
    clientName: string | null;
    clientOrgId: string | null;
    startDate: string | null;
    endDate: string | null;
    updatedAt: string;
    archivedAt: string | null;
    pmIds: string[];
    pmNames: string[];
    hasBaseline: boolean;
    nextMilestone: { title: string; date: string } | null;
    healthSettings: unknown;
};

/** A half finished project (M05.04): private to its author, kept 30 days. */
export type SetupDraftRecord = {
    id: string;
    companyId: string;
    step: string;
    route: "manual" | "documents";
    title: string | null;
    values: unknown;
    fill: unknown;
    createdAt: string;
    updatedAt: string;
};

export type NewReading = {
    companyId: string;
    draftId: string | null;
    projectId: string | null;
    documentId: string | null;
    storagePath: string;
    fileName: string;
    outcome: StoredReading["outcome"];
    reading: Reading | null;
};

/** Who the People step can add (M05.01 step 4). */
export type SetupPeople = {
    members: { userId: string; name: string | null; email: string; role: string }[];
    clients: { orgId: string; userId: string; name: string | null; email: string; role: string }[];
};

export interface ProjectRepository {
    listByCompany(companyId: string): Promise<ProjectRecord[]>;
    listRows(companyId: string): Promise<ProjectListRow[]>;
    findById(projectId: string): Promise<ProjectRecord | null>;
    /** Budget visibility (8 Dec 2026): the budget lives apart from the project and only its holders read or write it. */
    saveBudget(
        projectId: string,
        companyId: string,
        budget: { amount: number | null; currency: string | null; note: string | null },
        by: string,
    ): Promise<Result<null>>;
    adoptReadingBudget(projectId: string): Promise<void>;
    canSeeDraftBudget(companyId: string): Promise<boolean>;
    setBudgetVisibility(projectId: string, rule: ProjectRecord["budgetVisibility"]): Promise<Result<null>>;
    create(input: NewProjectRecord): Promise<Result<{ id: string }>>;
    update(projectId: string, patch: Partial<Omit<NewProjectRecord, "companyId" | "createdBy">>): Promise<Result<null>>;
    setStatus(projectId: string, status: ProjectRecord["status"]): Promise<Result<null>>;
    /** M07.07.S2 project override of the plan change setting; null inherits the workspace's. */
    setPlanChanges(projectId: string, value: ProjectRecord["planChanges"]): Promise<Result<null>>;
    setHealthNote(projectId: string, note: string | null, by: string): Promise<Result<null>>;
    setHealthSettings(projectId: string, settings: Record<string, number>): Promise<Result<null>>;
    setClientStatusHidden(projectId: string, hidden: boolean): Promise<Result<null>>;
    /** M05.10 through the database functions that check the caller. */
    lifecycle(action: "archive" | "restore" | "delete" | "restore_deleted", projectId: string, typedName?: string): Promise<Result<null>>;
    deletedProjects(companyId: string): Promise<{ id: string; name: string; clientName: string | null; deletedAt: string; deletedByName: string | null }[]>;
    /** "deleted" for a link to a project that was deleted, for people who were on it. */
    availability(projectId: string): Promise<"ok" | "deleted" | "none">;
    setMarks(projectId: string, marks: SetupMarks): Promise<Result<null>>;
    setupFacts(projectId: string): Promise<SetupFacts | null>;
    listContacts(projectId: string): Promise<(ContactInput & { id: string })[]>;
    addContacts(projectId: string, companyId: string, contacts: ContactInput[]): Promise<Result<null>>;
    listDocuments(projectId: string): Promise<DocumentRecord[]>;
    /** Stored files of a project, for reading their contents. */
    listDocumentFiles(projectId: string): Promise<StoredFile[]>;
    attachDocuments(
        projectId: string,
        companyId: string,
        uploadedBy: string,
        documents: StoredFile[],
        visibility?: "internal" | "client",
    ): Promise<Result<{ path: string; id: string }[]>>;

    listDrafts(companyId: string): Promise<SetupDraftRecord[]>;
    findDraft(draftId: string): Promise<SetupDraftRecord | null>;
    createDraft(
        companyId: string,
        input: { step: string; route: "manual" | "documents"; title: string | null; values: unknown },
    ): Promise<Result<{ id: string }>>;
    saveDraft(
        draftId: string,
        patch: { step?: string; title?: string | null; values?: unknown; fill?: unknown; route?: "manual" | "documents" },
    ): Promise<Result<null>>;
    deleteDraft(draftId: string): Promise<Result<null>>;

    setupPeople(companyId: string): Promise<SetupPeople | null>;
}

/** Documents and Requirements (Spec B, M06). Changes that need a permission check go through database functions. */
export type DocAnswer = { ok: true; projectId: string; companyId: string; before?: unknown } | { ok: false; reason: string };
export type NewGap = Pick<Gap, "type" | "text" | "sources" | "importance" | "status" | "origin"> & { readingId?: string | null };
export type NewRequirement = Pick<Requirement, "statement" | "source" | "priority" | "suggested" | "origin"> & {
    readingId?: string | null;
    resolvedFromGap?: string | null;
};

export interface DocumentRepository {
    list(projectId: string, includeDeleted?: boolean): Promise<ProjectDocument[]>;
    /** Restricted documents this person can't open: named and dated so their reading (never their money) still counts. */
    restrictedSources(projectId: string): Promise<{ documentId: string; title: string; docType: DocType; versionId: string; createdAt: string }[]>;
    find(documentId: string): Promise<ProjectDocument | null>;
    findVersion(versionId: string): Promise<(DocumentVersion & { documentId: string; projectId: string; companyId: string }) | null>;
    create(
        input: { projectId: string; companyId: string; title: string; docType: DocType; visibility: "internal" | "client"; createdBy: string },
        file: StoredFile,
        note: string | null,
    ): Promise<Result<{ documentId: string; versionId: string }>>;
    addVersion(
        documentId: string,
        projectId: string,
        companyId: string,
        uploadedBy: string,
        file: StoredFile,
        note: string | null,
    ): Promise<Result<{ versionId: string; version: number }>>;
    setDetails(documentId: string, title: string | null, docType: DocType | null): Promise<DocAnswer>;
    setVisibility(documentId: string, visibility: "internal" | "client" | "restricted"): Promise<DocAnswer>;
    remove(documentId: string): Promise<DocAnswer>;
    restore(documentId: string): Promise<DocAnswer>;
    canUpload(projectId: string): Promise<boolean>;
    canManage(projectId: string): Promise<boolean>;
    audience(projectId: string): Promise<string[]>;
    setUploaders(projectId: string, uploaders: "pms_and_members" | "pms_only" | null): Promise<Result<null>>;

    corrections(projectId: string): Promise<SummaryCorrection[]>;
    saveCorrection(
        projectId: string,
        companyId: string,
        c: { part: SummaryPart; value: PartValue; aiValue: PartValue | null; correctedBy: string },
    ): Promise<Result<null>>;
    removeCorrection(projectId: string, part: SummaryPart): Promise<Result<null>>;

    gaps(projectId: string): Promise<Gap[]>;
    addGaps(projectId: string, companyId: string, createdBy: string, gaps: NewGap[]): Promise<Result<string[]>>;
    updateGap(
        gapId: string,
        patch: Partial<
            Pick<
                Gap,
                "status" | "question" | "askedAt" | "askedHow" | "answer" | "resolvedField" | "requirementId" | "dismissReason" | "importance" | "text" | "type"
            >
        > & { resolvedBy?: string | null },
    ): Promise<Result<null>>;

    requirements(projectId: string): Promise<Requirement[]>;
    addRequirements(projectId: string, companyId: string, createdBy: string, reqs: NewRequirement[]): Promise<Result<string[]>>;
    updateRequirement(
        id: string,
        patch: Partial<Pick<Requirement, "statement" | "priority" | "status" | "suggested" | "resolvedFromGap">>,
    ): Promise<Result<null>>;
    removeRequirement(id: string): Promise<Result<null>>;
    link(requirementId: string, planItemId: string, projectId: string, companyId: string): Promise<Result<null>>;
    unlink(requirementId: string, planItemId: string): Promise<Result<null>>;

    comparison(fromVersion: string, toVersion: string): Promise<Comparison | null>;
    saveComparison(fromVersion: string, toVersion: string, projectId: string, companyId: string, createdBy: string, result: Comparison): Promise<Result<null>>;
}

/** What AI read from documents (M05.01.S2, M06.04): one reading per document version, reused everywhere. */
export type ProjectReading = StoredReading & { storagePath: string; documentId: string | null; reason: string | null; createdAt: string };

export interface ReadingRepository {
    saveReading(reading: NewReading & { reason?: string | null }): Promise<Result<{ id: string }>>;
    readingsForDraft(draftId: string): Promise<(StoredReading & { storagePath: string })[]>;
    /** Moves a draft's readings to the created project and its documents. */
    linkReadings(draftId: string, projectId: string, documentIds: Map<string, string>): Promise<Result<null>>;
    /** The newest reading of this exact file anywhere in the workspace (a restored version reuses it). */
    readingByPath(storagePath: string): Promise<ProjectReading | null>;
    readingsForProject(projectId: string): Promise<ProjectReading[]>;
}

export type NewPlanItem = Omit<PlanItem, "id">;

/** How an AI draft was asked for, and the review state kept until Finish review (M07.05). */
export type PlanDraft = {
    assumptions: string[];
    createdAt: string;
    mode: "add" | "replace";
    detail: "milestones" | "tasks";
    /** What AI didn't return, when the draft is partial. */
    partial: string[];
    warnings: string[];
    /** Assumption index to "accepted" or "wrong". */
    assumptionStates: Record<string, "accepted" | "wrong">;
    /** Draft item id to "keep" or "remove"; unreviewed items have no entry. */
    decisions: Record<string, "keep" | "remove">;
};

export type BaselineSummary = Omit<Baseline, "snapshot">;
export type AssignedItem = {
    id: string;
    projectId: string;
    projectName: string;
    type: PlanItem["type"];
    title: string;
    startDate: string | null;
    endDate: string | null;
    status: PlanItem["status"];
    priority: PlanItem["priority"];
    percentComplete?: number | null;
};
export type OwnerChoice = { userId: string; name: string; email: string; role: "pm" | "member" };
export type PlanRequirement = { id: string; code: string; statement: string };

export interface PlanRepository {
    /** Every item (draft items included, with review "pending") and dependency, with requirement links. */
    load(projectId: string): Promise<PlanSnapshot>;
    addItems(
        projectId: string,
        companyId: string,
        items: (Partial<NewPlanItem> & Pick<NewPlanItem, "type" | "title"> & { key?: string })[],
    ): Promise<Result<Map<string, string>>>;
    updateItem(itemId: string, patch: Partial<NewPlanItem>): Promise<Result<null>>;
    updateDates(changes: { id: string; startDate: string; endDate: string }[]): Promise<Result<null>>;
    /** Reorder or move between phases: new parent and position for each item. */
    moveItems(changes: { id: string; parentId: string | null; sortOrder: number }[]): Promise<Result<null>>;
    deleteItems(itemIds: string[]): Promise<Result<null>>;
    clear(projectId: string): Promise<Result<null>>;
    addDependency(projectId: string, companyId: string, predecessorId: string, successorId: string, lagDays?: number): Promise<Result<null>>;
    setLag(predecessorId: string, successorId: string, lagDays: number): Promise<Result<null>>;
    removeDependency(predecessorId: string, successorId: string): Promise<Result<null>>;
    setRequirementLinks(projectId: string, companyId: string, itemId: string, requirementIds: string[]): Promise<Result<null>>;
    latestBaseline(projectId: string): Promise<Baseline | null>;
    /** Many projects at once (health on lists): plans without draft items, and each project's latest baseline. */
    loadMany(projectIds: string[]): Promise<Map<string, PlanSnapshot>>;
    latestBaselines(projectIds: string[]): Promise<Map<string, PlanSnapshot>>;
    baselines(projectId: string): Promise<BaselineSummary[]>;
    baseline(projectId: string, version: number): Promise<Baseline | null>;
    /** Saved by the database function that checks the caller is the project's PM (M07.07). */
    saveBaseline(projectId: string, kind: BaselineKind, snapshot: PlanSnapshot, record?: Partial<BaselineRecord>): Promise<Result<{ version: number }>>;
    findDraft(projectId: string): Promise<PlanDraft | null>;
    saveDraft(
        projectId: string,
        companyId: string,
        createdBy: string,
        draft: Omit<PlanDraft, "createdAt" | "assumptionStates" | "decisions">,
    ): Promise<Result<null>>;
    updateDraft(projectId: string, patch: Partial<Pick<PlanDraft, "assumptionStates" | "decisions">>): Promise<Result<null>>;
    deleteDraft(projectId: string): Promise<Result<null>>;
    ownerChoices(projectId: string): Promise<OwnerChoice[]>;
    /** PMs of the project and workspace Admins edit the plan (Product Definition 5); everyone else views it. */
    canEdit(projectId: string): Promise<boolean>;
    /** The project's PMs and Admins: approve the plan and change the baseline (M07.07). */
    canApprove(projectId: string): Promise<boolean>;
    /** Plan items a person owns across their projects (My work, until Spec C adds the rest). */
    assignedTo(userId: string, companyId: string): Promise<AssignedItem[]>;
    /** The project's requirements in the plan's terms (kept ones, not AI suggestions waiting for review). */
    requirements(projectId: string): Promise<PlanRequirement[]>;
}

export type StoredFile = { path: string; fileName: string; mimeType: string; sizeBytes: number };

export interface DocumentStorage {
    upload(companyId: string, folder: string, file: File): Promise<Result<StoredFile>>;
    download(path: string): Promise<Result<{ bytes: ArrayBuffer; mimeType: string }>>;
    /** Files previously uploaded to <companyId>/<folder>. */
    list(companyId: string, folder: string): Promise<StoredFile[]>;
    remove(path: string): Promise<Result<null>>;
    signedUrl(path: string, fileName: string, download: boolean): Promise<Result<string>>;
}

export type AIUnavailableReason =
    "not_configured" | "disabled" | "out_of_credits" | "timeout" | "rate_limited" | "invalid_output" | "cut_off" | "busy" | "error";
export type AIUsage = { inputTokens: number; outputTokens: number };
export type AIResult<T> =
    { ok: true; data: T; model: string; usage?: AIUsage } | { ok: false; reason: AIUnavailableReason; message: string; usage?: AIUsage; model?: string };

/** A document handed to the AI: PDFs go as files, other formats as extracted text. */
/** "omitted" says what was left out when a document was too long to send whole, so it is listed and never skipped silently. */
export type AIDocument = { name: string; omitted?: string } & (
    | { kind: "pdf"; base64: string }
    | { kind: "text"; text: string }
    | { kind: "image"; base64: string; mediaType: "image/png" | "image/jpeg" | "image/gif" | "image/webp" }
);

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
    /** The project the run was about, for usage by project (M19.02). */
    projectId?: string | null;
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
    /** AI credit weights (app settings); the database prices runs from the same settings. */
    creditSettings?(): Promise<import("@/server/domain/limits").CreditSettings | null>;
}

/** Plan and usage view (M19.02). */
export type AiUsage = {
    periodStart: string;
    nextReset: string;
    periods: { start: string; end: string; credits: number }[];
    byFeature: { feature: string; credits: number; runs: number }[];
    byProject: { projectId: string | null; name: string | null; credits: number }[];
};
export type PlanChange = {
    id: string;
    oldPlan: string | null;
    newPlan: string;
    oldOverrides: Record<string, number | null>;
    newOverrides: Record<string, number | null>;
    reason: string;
    by: string | null;
    at: string;
};
export type StaffWorkspace = {
    id: string;
    name: string;
    planKey: string;
    overrides: Record<string, number | null>;
    createdAt: string;
    deleted: boolean;
    usage: Record<string, number>;
};

/** Plans, usage history, upgrade requests and the Hourswise team's plan changes (M19). Limit checks stay in LimitsRepository. */
export interface BillingRepository {
    aiUsage(companyId: string): Promise<AiUsage | null>;
    planChanges(companyId: string): Promise<PlanChange[]>;
    lastUpgradeRequest(companyId: string): Promise<{ at: string; limitKey: string | null } | null>;
    requestUpgrade(companyId: string, limitKey: string | null, note: string | null): Promise<Result<{ id: string }>>;
    isStaff(): Promise<boolean>;
    plans(): Promise<{ key: string; name: string; limits: Record<string, number | null> }[]>;
    staffWorkspaces(query: string | null): Promise<StaffWorkspace[] | null>;
    staffSetPlan(companyId: string, planKey: string, overrides: Record<string, number | null>, reason: string): Promise<Result<null>>;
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
    inbox(companyId: string, limit: number): Promise<NotificationRecord[]>;
    unreadCount(companyId: string): Promise<number>;
    markRead(companyId: string, ids: string[] | "all"): Promise<void>;
}

export type OutgoingEmail = {
    to: string;
    fromName: string;
    replyTo: string | null;
    subject: string;
    html: string;
    text: string;
    /** Sent straight away, never queued: calendar invites (M13.06). Content is plain text. */
    attachments?: { filename: string; content: string; contentType: string; encoding?: "utf8" | "base64" }[];
};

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
export type EmailStatus = "sent" | "logged" | "bounced" | "failed";

/**
 * The outgoing email queue. Only the server writes to it (never a person's own database access),
 * so nobody can make Hourswise send an email they wrote. "durable" queues keep delivery status and
 * group bursts; the fallback used without the service role key sends at once and keeps nothing.
 */
export interface EmailQueue {
    readonly durable: boolean;
    queue(companyId: string | null, email: EmailToQueue & { createdBy: string | null }): Promise<Result<QueuedEmail>>;
    mark(id: string, status: EmailStatus, providerId: string | null, error: string | null): Promise<void>;
    due(limit: number): Promise<QueuedEmail[]>;
}

/** A notification created by the system (a join request, an invite answer) that also wants an email. */
export type SystemNotificationEmail = {
    id: string;
    companyId: string;
    companyName: string;
    userId: string;
    email: string;
    title: string;
    body: string | null;
    link: string | null;
    type: string;
};

/* ------------------------------- People and access (Spec A, M03) ------------------------------- */

/** What the database answers for a change it refused: a reason code the service turns into words. */
export type AccessOutcome<T = Record<string, unknown>> = { ok: true; data: T } | { ok: false; reason: string; data?: Record<string, unknown> };

export type SendInvitationInput = {
    companyId: string;
    kind: "internal" | "client";
    email: string;
    role: WorkspaceRole | null;
    clientOrgId: string | null;
    clientRole: ClientRole | null;
    approver: boolean;
    projectRoles: Record<string, "pm" | "member" | "client">;
    name: string | null;
    note: string | null;
    tokenHash: string;
};

export interface PeopleRepository {
    directory(companyId: string): Promise<Directory | null>;
    emailStates(companyId: string, emails: string[]): Promise<Map<string, { state: EmailState; detail: string | null }>>;
    sendInvitation(input: SendInvitationInput): Promise<AccessOutcome<{ outcome: "invited" | "already_member"; id?: string; added_to_projects?: number }>>;
    renewInvitation(id: string, tokenHash: string): Promise<AccessOutcome<{ email: string; kind: string }>>;
    revokeInvitation(id: string): Promise<AccessOutcome<{ email: string }>>;
    answerJoinRequest(
        id: string,
        approve: boolean,
        role: WorkspaceRole,
        projectRoles: Record<string, "pm" | "member">,
        reason: string | null,
    ): Promise<AccessOutcome<{ user_id: string }>>;
    setRole(companyId: string, userId: string, role: WorkspaceRole): Promise<AccessOutcome<{ from: string; to: string }>>;
    setActive(companyId: string, userId: string, active: boolean): Promise<AccessOutcome>;
    footprint(
        companyId: string,
        userId: string,
    ): Promise<{ projectId: string; projectName: string; role: string; onlyPm: boolean; openTasks: number; openActions: number }[]>;
    /** newOwners: per project, who takes the person's open tasks and actions; a project left out leaves them unassigned. */
    remove(
        companyId: string,
        userId: string,
        newPms: Record<string, string>,
        newOwners?: Record<string, string>,
    ): Promise<AccessOutcome<{ new_pms: number; tasks_moved: number; tasks_unassigned: number }>>;
    touch(companyId: string): Promise<void>;
    isPm(companyId: string): Promise<boolean>;
    team(projectId: string): Promise<Team | null>;
    addToProject(projectId: string, userId: string, role: "pm" | "member" | "client"): Promise<AccessOutcome>;
    setProjectRole(projectId: string, userId: string, role: "pm" | "member"): Promise<AccessOutcome<{ from: string }>>;
    removeFromProject(projectId: string, userId: string): Promise<AccessOutcome<{ role: string }>>;
    setPlanEditor(projectId: string, userId: string, allowed: boolean): Promise<AccessOutcome<null>>;
    adminIds(companyId: string): Promise<string[]>;
}

export type ClientInput = {
    name: string;
    website: string | null;
    domain: string | null;
    internalNotes: string | null;
    holidays: { day: string; name: string }[];
};

export interface ClientRepository {
    list(companyId: string): Promise<ClientOrg[]>;
    get(companyId: string, id: string): Promise<ClientOrg | null>;
    create(companyId: string, userId: string, input: ClientInput): Promise<Result<{ id: string }>>;
    update(id: string, patch: Partial<ClientInput> & { logoPath?: string | null }): Promise<Result<null>>;
    people(id: string): Promise<{ canManage: boolean; people: ClientPerson[]; invites: ClientInvite[] } | null>;
    setPerson(
        membershipId: string,
        role: ClientRole | null,
        approver: boolean | null,
    ): Promise<AccessOutcome<{ company_id: string; user_id: string; from_role: string; from_approver: boolean }>>;
    removePerson(membershipId: string): Promise<AccessOutcome<{ user_id: string }>>;
    setArchived(id: string, archived: boolean): Promise<AccessOutcome<{ projects?: { id: string; name: string }[] }>>;
    portalProjects(companyId: string): Promise<{ id: string; name: string; status: string; startDate: string | null; endDate: string | null }[]>;
    uploadLogo(companyId: string, clientId: string, file: File): Promise<Result<{ path: string; url: string }>>;
}

/* ------------------------------------- Home (Spec A, M04) ------------------------------------- */

export type HomeStatePatch = { checklistHidden?: boolean; checklistDoneSeen?: boolean; settingsReviewed?: boolean };

export interface HomeRepository {
    projects(companyId: string): Promise<HomeProject[]>;
    checklist(companyId: string): Promise<(Omit<ChecklistFacts, "checkInsOn"> & { hidden: boolean; doneSeen: boolean }) | null>;
    snoozes(companyId: string): Promise<Snooze[]>;
    snooze(companyId: string, key: string, until: Date | null, dismissed: boolean, level: number): Promise<Result<null>>;
    setState(companyId: string, patch: HomeStatePatch): Promise<Result<null>>;
    myTimezone(): Promise<string | null>;
}

/** Privileged reads and clean ups used only by scheduled jobs. */
export interface JobsRepository {
    notificationsNeedingEmail(limit: number): Promise<SystemNotificationEmail[]>;
    markNotificationEmailed(id: string): Promise<void>;
    purgeUnverifiedAccounts(): Promise<number>;
    /** Removes workspaces deleted more than 30 days ago, files included. Returns how many. */
    purgeDeletedWorkspaces(): Promise<number>;
    /** Removes project drafts untouched for 30 days, files included. Returns how many. */
    purgeOldDrafts(): Promise<number>;
    /** Removes documents deleted more than 30 days ago, with files no other version uses (M06.02). */
    purgeDeletedDocuments(): Promise<number>;
    /** Removes projects deleted more than 30 days ago, with their files (M05.10). Returns how many files. */
    purgeDeletedProjects(): Promise<number>;
    /** Removes assistant conversations older than 30 days (M05.07). Returns how many messages. */
    purgeOldAssistantMessages(): Promise<number>;
}

/* ----------------------------- Project insights (Spec B, M05.06 to M05.08) ----------------------------- */

export type SavedSummary = { content: string; inputHash: string; createdAt: string };
export type SavedSteps = { steps: NextStep[]; dismissed: Record<string, string>; inputHash: string | null; createdAt: string };
export type AssistantMessage = {
    id: string;
    role: "user" | "assistant";
    content: string;
    sources: { id: string; source: string; link: string | null }[];
    fallback: boolean;
    createdAt: string;
};

/** Each person's own AI summary, next steps and assistant conversation for a project (rows are private to them). */
export interface InsightRepository {
    summary(projectId: string, userId: string): Promise<SavedSummary | null>;
    saveSummary(companyId: string, projectId: string, userId: string, content: string, inputHash: string): Promise<Result<null>>;
    steps(projectId: string, userId: string): Promise<SavedSteps | null>;
    saveSteps(
        companyId: string,
        projectId: string,
        userId: string,
        patch: Partial<Pick<SavedSteps, "steps" | "dismissed" | "inputHash">>,
    ): Promise<Result<null>>;
    messages(projectId: string, userId: string, since: string): Promise<AssistantMessage[]>;
    addMessage(companyId: string, projectId: string, userId: string, m: Omit<AssistantMessage, "id" | "createdAt">): Promise<Result<AssistantMessage>>;
    clearMessages(projectId: string, userId: string): Promise<Result<null>>;
}

/* ----------------------------- Execution (Spec C) ----------------------------- */

export type ProgressAnswer =
    | { ok: true; projectId: string; companyId: string; ownerId: string | null; previousStatus: string; previousBy: string | null; title: string }
    | { ok: false; reason: string };
export type TaskUpdate = {
    id: string;
    projectId: string;
    itemId: string;
    itemTitle: string;
    by: string | null;
    byName: string | null;
    source: string;
    status: string;
    percent: number | null;
    previousStatus: string | null;
    note: string | null;
    at: string;
};

/** Task progress (M08.01): only the owner, the PM and Admins change it; every change is logged with its source. */
export interface ProgressRepository {
    update(
        itemId: string,
        status: string,
        percent: number | null,
        source: "task" | "my_work" | "check_in" | "pm",
        note: string | null,
    ): Promise<ProgressAnswer>;
    updates(projectId: string, opts?: { since?: string; itemId?: string; limit?: number }): Promise<TaskUpdate[]>;
}

export type NewRisk = Omit<RiskItem, "id" | "status" | "openedAt" | "closedAt" | "createdAt" | "createdBy" | "outcome"> & {
    status?: RiskStatus;
    outcome?: string | null;
    convertedFrom?: string | null;
};
export type RiskPatch = Partial<
    Pick<
        RiskItem,
        | "title"
        | "description"
        | "status"
        | "ownerId"
        | "likelihood"
        | "impact"
        | "severity"
        | "waitingOn"
        | "waitingOnUserId"
        | "waitingOnText"
        | "outcome"
        | "targetDate"
        | "linkedItemIds"
    >
> & { clientVisible?: boolean };

/** The register (M10). Who may do what is decided by the database (PMs accept, close and delete). */
export interface RiskRepository {
    list(projectId: string): Promise<RiskItem[]>;
    find(riskId: string): Promise<RiskItem | null>;
    openBlockers(projectIds: string[]): Promise<Map<string, RiskItem[]>>;
    /** Open items owned by this person, or on projects they lead, across the workspace (Home). */
    mine(companyId: string): Promise<RiskItem[]>;
    create(companyId: string, createdBy: string, risk: NewRisk): Promise<Result<{ id: string }>>;
    update(riskId: string, patch: RiskPatch): Promise<Result<null>>;
    remove(riskId: string): Promise<Result<null>>;
    projectPms(projectId: string): Promise<string[]>;
}

/** Availability and leave (M12.01). */
export interface AvailabilityRepository {
    availability(companyId: string, userIds?: string[]): Promise<Availability[]>;
    saveAvailability(companyId: string, a: Availability): Promise<Result<null>>;
    leave(companyId: string, opts?: { userIds?: string[]; from?: string; to?: string }): Promise<LeaveEntry[]>;
    addLeave(companyId: string, createdBy: string, entry: Omit<LeaveEntry, "id" | "createdBy">): Promise<Result<{ id: string }>>;
    removeLeave(leaveId: string): Promise<Result<null>>;
    canManagePerson(companyId: string, userId: string): Promise<boolean>;
    /** Projects the person works on, with their PMs (only for people the caller may manage). */
    projectsOf(companyId: string, userId: string): Promise<{ id: string; name: string; pmIds: string[] }[]>;
}

/* ----------------------------- Check-ins (Spec C, M08.02 to M08.06) ----------------------------- */

export type CheckInRow = {
    id: string;
    companyId: string;
    userId: string;
    day: string;
    status: CheckInStatus;
    late: boolean;
    noChange: boolean;
    sentAt: string;
    dueBy: string;
    linkExpiresAt: string;
    reminders: number;
    lastRemindedAt: string | null;
    submittedAt: string | null;
    updatedAt: string | null;
    closedAt: string | null;
};

/** One project's part of a check-in: what its PMs see. */
export type CheckInPart = {
    checkInId: string;
    projectId: string;
    projectName: string;
    questions: CheckInQuestion[];
    taskIds: string[];
    answers: Record<string, string>;
    askPm: string | null;
    askPmAt: string | null;
    /** The PM's reply to the question (M09.05). */
    pmReply?: string | null;
    blockerIds: string[];
};

export type CheckInTask = {
    id: string;
    projectId: string;
    title: string;
    type: string;
    status: string;
    percentComplete: number | null;
    endDate: string | null;
    ownerId: string | null;
    ownerName: string | null;
};

export type CheckInSubmitOutcome = {
    userId: string;
    companyId: string;
    first: boolean;
    blockers: { id: string; projectId: string; title: string; waitingOn: string; itemTitle: string }[];
    updated: { id: string; projectId: string; title: string; status: string }[];
    asked: string[];
};

export type ItemActivity = { lastActivityAt: string; nudgedAt: string | null; resetNote: string | null };

export type DaySummaryRecord = { projectId: string; day: string; lines: DaySummaryLine[] | null; byAi: boolean; entryCount: number; createdAt: string };

/** Check-ins as the signed in person sees them (their own, or their projects' as PM). */
export interface CheckInRepository {
    /** The person's newest check-in in this workspace, with its parts. */
    latestFor(companyId: string, userId: string): Promise<{ checkIn: CheckInRow; parts: CheckInPart[] } | null>;
    tasks(ids: string[]): Promise<CheckInTask[]>;
    submit(checkInId: string, answer: CheckInAnswer): Promise<Result<CheckInSubmitOutcome>>;
    /** Each person's check-in for a project on a day (the Check-ins tab). */
    forProject(projectId: string, day: string): Promise<{ checkIn: CheckInRow; part: CheckInPart }[]>;
    /** Recent check-ins for these projects, for "missed twice in a row". */
    recent(projectIds: string[], sinceDay: string): Promise<{ userId: string; projectId: string; day: string; status: CheckInStatus }[]>;
    /** Questions for the PM from check-ins of the last week. */
    questions(
        projectIds: string[],
        since: string,
    ): Promise<{ checkInId: string; projectId: string; userId: string; askPm: string; askPmAt: string; pmReply: string | null; repliedAt: string | null }[]>;
    noteReminder(checkInId: string): Promise<Result<{ userId: string; companyId: string; reminders: number }>>;
    settings(projectId: string): Promise<unknown>;
    saveSettings(projectId: string, settings: unknown): Promise<Result<{ before: unknown }>>;
    staleAction(
        itemId: string,
        action: "nudge" | "on_track",
        note: string | null,
    ): Promise<Result<{ projectId: string; companyId: string; ownerId: string | null; title: string }>>;
    /** Last progress or Still on track per open item, for the Stale-Task Flag. */
    activity(projectIds: string[]): Promise<Map<string, ItemActivity>>;
    /** Everything that moved on a project between two instants (M08.05). */
    feed(projectId: string, fromIso: string, toIso: string): Promise<FeedEntry[]>;
    daySummaries(projectId: string, days: string[]): Promise<DaySummaryRecord[]>;
    names(ids: string[]): Promise<Map<string, string>>;
    /** Internal people on each project, for "waiting on a teammate". */
    teammates(projectIds: string[]): Promise<Map<string, { userId: string; name: string; role: "pm" | "member" }[]>>;
}

/** What the scheduled jobs read for one workspace. */
export type CheckInWorkspace = {
    company: { id: string; name: string; timezone: string | null; settings: unknown };
    projects: (CheckInProjectInput & { timezone: string | null; healthSettings: unknown })[];
    people: CheckInPerson[];
    tasks: CheckInTaskInput[];
    leave: LeaveEntry[];
    existing: Map<string, Set<string>>;
};

/** The scheduled jobs' and the email link's access (the server's privileged client). */
export interface CheckInSystemRepository extends Pick<CheckInRepository, "tasks" | "submit" | "feed" | "names" | "noteReminder" | "teammates"> {
    readonly available: boolean;
    workspaces(): Promise<CheckInWorkspace[]>;
    create(companyId: string, plan: PlannedCheckIn, id: string, tokenHash: string): Promise<string | null>;
    /** Pending check-ins that are not closed, with their workspace. */
    pending(): Promise<CheckInRow[]>;
    markMissed(ids: string[]): Promise<void>;
    byToken(tokenHash: string): Promise<{ checkIn: CheckInRow; parts: CheckInPart[]; personName: string; companyName: string } | null>;
    hasSummary(projectId: string, day: string): Promise<boolean>;
    saveSummary(companyId: string, s: Omit<DaySummaryRecord, "createdAt">): Promise<boolean>;
    projectPms(projectIds: string[]): Promise<Map<string, string[]>>;
}

/* ----------------------------- Workload (Spec C, M12.03 to M12.05) ----------------------------- */

/** A person's open work across the workspace; projects the viewer can't see come back as hours only. */
export interface WorkloadRepository {
    items(companyId: string, userIds: string[], from: string, to: string): Promise<WorkloadTask[]>;
    /** Open tasks with no owner starting before `to`, on projects the viewer can see (all, or the ones given). */
    unowned(
        companyId: string,
        to: string,
        projectIds?: string[],
    ): Promise<{ id: string; projectId: string; projectName: string; title: string; startDate: string }[]>;
}

/* ----------------------------- Team coordination (Spec C, M09) ----------------------------- */

export type NewLogEntry = Omit<LogEntry, "id" | "createdBy" | "createdAt" | "updatedAt" | "links"> & { links?: LogEntry["links"] };
export type NewActionItem = Omit<ActionItem, "id" | "status" | "completedAt" | "createdBy" | "createdAt"> & { status?: ActionItem["status"] };

export interface CoordinationRepository {
    /** Client actions still waiting on someone (Spec D M14). */
    clientActions(projectIds: string[]): Promise<ActionItem[]>;
    confirm(id: string, by: string): Promise<Result<null>>;
    answeredRequests(projectIds: string[], since: string): Promise<ActionItem[]>;
    entries(projectId: string): Promise<LogEntry[]>;
    entry(id: string): Promise<LogEntry | null>;
    addEntry(companyId: string, createdBy: string, e: NewLogEntry): Promise<Result<{ id: string }>>;
    updateEntry(id: string, patch: Partial<NewLogEntry>): Promise<Result<null>>;
    removeEntry(id: string): Promise<Result<null>>;
    actions(projectId: string): Promise<ActionItem[]>;
    /** Open action items a person owns across the workspace (My work). */
    actionsOwnedBy(companyId: string, userId: string): Promise<(ActionItem & { projectName: string })[]>;
    action(id: string): Promise<ActionItem | null>;
    addActions(companyId: string, createdBy: string, items: NewActionItem[]): Promise<Result<{ ids: string[] }>>;
    updateAction(id: string, patch: Partial<NewActionItem>): Promise<Result<null>>;
    removeAction(id: string): Promise<Result<null>>;
    placements(projectIds: string[]): Promise<Map<string, Placement[]>>;
    place(projectId: string, companyId: string, placedBy: string, placements: Placement[]): Promise<Result<null>>;
    unplace(projectId: string, itemKind: "task" | "action", itemId: string): Promise<Result<null>>;
    dismissed(projectId: string): Promise<Set<string>>;
    dismiss(projectId: string, companyId: string, key: string, by: string): Promise<Result<null>>;
    reply(checkInId: string, projectId: string, text: string): Promise<Result<{ userId: string; question: string }>>;
    /** When each done item was marked done. */
    doneAt(itemIds: string[]): Promise<Map<string, string>>;
}

/* ------------------------------ Change control (Spec C M11) ------------------------------ */

export type ChangeAttachment = { path: string; fileName: string };

export type ChangeRequestRecord = {
    id: string;
    projectId: string;
    companyId: string;
    number: number;
    title: string;
    description: string | null;
    requestedByUser: string | null;
    requestedByName: string | null;
    requestedOn: string;
    reason: string | null;
    types: ChangeType[];
    source: ChangeSource;
    sourceDocumentId: string | null;
    sourceLogEntryId: string | null;
    impact: Impact;
    affectedItemIds: string[];
    endEffectDays: number | null;
    status: ChangeStatus;
    decidedBy: string | null;
    decidedAt: string | null;
    decisionReason: string | null;
    deferUntil: string | null;
    version: number;
    sendKind: "acknowledge" | "approve" | null;
    sentVersion: number | null;
    sentAt: string | null;
    sentBy: string | null;
    recipients: string[];
    dueOn: string | null;
    showCost: boolean;
    clientSummary: string | null;
    response: "approved" | "acknowledged" | "rejected" | null;
    responseBy: string | null;
    responseVersion: number | null;
    responseAt: string | null;
    responseReason: string | null;
    appliedAt: string | null;
    appliedBy: string | null;
    baselineVersion: number | null;
    agreed: AgreedRecord | null;
    createdItemIds: string[];
    broadcastAt: string | null;
    attachments: ChangeAttachment[];
    createdBy: string | null;
    createdAt: string;
};

export type NewChangeRequest = Pick<
    ChangeRequestRecord,
    | "projectId"
    | "title"
    | "description"
    | "requestedByUser"
    | "requestedByName"
    | "requestedOn"
    | "reason"
    | "types"
    | "source"
    | "sourceDocumentId"
    | "sourceLogEntryId"
    | "impact"
    | "affectedItemIds"
    | "endEffectDays"
>;

export type ChangeCost = { amount: number; currency: string | null; note: string | null };

export interface ChangeRepository {
    list(projectId: string): Promise<ChangeRequestRecord[]>;
    get(id: string): Promise<ChangeRequestRecord | null>;
    create(companyId: string, userId: string, input: NewChangeRequest): Promise<Result<{ id: string; number: number }>>;
    update(
        id: string,
        patch: Partial<Omit<ChangeRequestRecord, "id" | "projectId" | "companyId" | "number" | "createdBy" | "createdAt">>,
    ): Promise<Result<null>>;
    remove(id: string): Promise<Result<null>>;
    /** Cost changes the viewer may see (budget holders only; others get an empty map). */
    costs(projectId: string): Promise<Map<string, ChangeCost>>;
    setCost(projectId: string, companyId: string, changeId: string, userId: string, cost: ChangeCost | null): Promise<Result<null>>;
    /** Deferred requests whose revisit date has come, on the given projects (Needs your attention). */
    deferredDue(projectIds: string[], today: string): Promise<{ id: string; projectId: string; number: number; title: string; deferUntil: string }[]>;
}

export type RiskScanRecord = { id: string; factsHash: string; facts: ScanFact[]; suggestions: ScanSuggestion[]; createdAt: string };

export interface RiskScanRepository {
    latest(projectId: string): Promise<RiskScanRecord | null>;
    save(companyId: string, userId: string, projectId: string, scan: Omit<RiskScanRecord, "id" | "createdAt">): Promise<Result<{ id: string }>>;
    updateSuggestions(scanId: string, suggestions: ScanSuggestion[]): Promise<Result<null>>;
    dismissed(projectId: string): Promise<Set<string>>;
    dismiss(projectId: string, companyId: string, userId: string, d: { signature: string; title: string; reason: string | null }): Promise<Result<null>>;
}

/* ------------------------------ Client portal (Spec D M14) ------------------------------ */

export type PortalProjectCard = {
    id: string;
    name: string;
    status: string;
    startDate: string | null;
    endDate: string | null;
    statusHidden: boolean;
    level: string | null;
    statusAt: string | null;
    planned: number | null;
    actual: number | null;
    phase: string | null;
    nextMilestone: { title: string; date: string } | null;
    pending: number;
};

export type PortalAction = {
    id: string;
    projectId: string;
    projectName: string;
    kind: import("@/server/domain/client-action").ClientKind;
    title: string;
    details: string | null;
    ownerId: string;
    ownerName: string | null;
    mine: boolean;
    dueDate: string | null;
    status: "open" | "waiting" | "done" | "cancelled";
    questions: import("@/server/domain/client-action").Question[];
    answers: string[] | null;
    summary: string | null;
    subjectType: import("@/server/domain/client-action").SubjectType | null;
    subjectId: string | null;
    subjectVersion: number | null;
    response: "approved" | "acknowledged" | "rejected" | null;
    responseReason: string | null;
    respondedAt: string | null;
    sharedLink: string | null;
    clientNote: string | null;
    submittedAt: string | null;
    askedBy: string | null;
    createdAt: string;
    blocks: string | null;
    documents: { id: string; title: string }[];
    /** Escalation (Spec D M13.03): when, how many times, and whether this person was asked. */
    escalatedAt?: string | null;
    escalationRound?: number;
    escalatedToMe?: boolean;
    followUp?: string | null;
    followUpAt?: string | null;
};

export type PortalProject = {
    id: string;
    name: string;
    status: string;
    startDate: string | null;
    endDate: string | null;
    statusHidden: boolean;
    executive: boolean;
    approver: boolean;
    viewer: string;
    clientStatus: { level: string; planned: number | null; actual: number | null; at: string } | null;
    hasBaseline: boolean;
    plan: import("@/server/domain/client-action").PortalPlanItem[];
    blockers: { id: string; title: string; openedAt: string; waitingOnClient: boolean }[];
    documents: { id: string; title: string; fromClient: boolean; addedAt: string; version: number | null }[];
    changes: {
        id: string;
        number: number;
        title: string;
        summary: string | null;
        status: string;
        source: string;
        requestedOn: string;
        sentAt: string | null;
        appliedAt: string | null;
        mine: boolean;
    }[];
};

export type PortalPerson = {
    userId: string;
    name: string;
    role: "executive" | "project_member";
    approver: boolean;
    awayFrom: string | null;
    awayUntil: string | null;
    backup: string | null;
};
export type PortalMe = {
    approver: boolean;
    role: string;
    awayFrom: string | null;
    awayUntil: string | null;
    backup: string | null;
    colleagues: { userId: string; name: string }[];
};

export interface PortalRepository {
    projects(companyId: string): Promise<PortalProjectCard[]>;
    actions(companyId: string, projectId?: string | null, as?: string | null): Promise<PortalAction[]>;
    project(projectId: string, as?: string | null): Promise<PortalProject | null>;
    updates(projectId: string, as?: string | null): Promise<{ kind: string; text: string; at: string }[]>;
    people(projectId: string): Promise<PortalPerson[]>;
    me(companyId: string): Promise<PortalMe | null>;
    respond(actionId: string, response: "approved" | "acknowledged" | "rejected", reason: string | null): Promise<Result<null>>;
    submit(actionId: string, link: string | null, note: string | null, answers: string[] | null): Promise<Result<{ waiting: boolean }>>;
    addUpload(actionId: string, file: { fileName: string; path: string; mimeType: string; sizeBytes: number }): Promise<Result<{ documentId: string }>>;
    reassign(actionId: string, to: string): Promise<Result<null>>;
    /** Add a note after an escalation (M13.03): the owner or a Client Executive. */
    addNote(actionId: string, note: string): Promise<Result<null>>;
    requestChange(
        projectId: string,
        c: { title: string; why: string | null; urgency: "low" | "normal" | "high"; attachments: { path: string; fileName: string }[] },
    ): Promise<Result<{ id: string; number: number }>>;
    setAway(companyId: string, away: { from: string; until: string; backup: string } | null): Promise<Result<null>>;
    documentFile(documentId: string, as?: string | null): Promise<{ path: string; fileName: string } | null>;
    /** Saves the status clients see (Ankit, 8 Dec 2026): written when the team views the project. */
    saveClientStatus(projectId: string, level: string, planned: number | null, actual: number | null): Promise<void>;
    /** Approvers away on a date, with their backup (M14.05). */
    backups(projectId: string, userIds: string[], on: string): Promise<{ userId: string; backup: string }[]>;
}

/* ------------------------------ Governance and communication (Spec D M13) ------------------------------ */

export type EscalationRecord = {
    id: string;
    projectId: string;
    kind: "client" | "internal";
    actionItemId: string | null;
    riskId: string | null;
    recipients: string[];
    message: string;
    round: number;
    daysOverdue: number | null;
    sentBy: string;
    sentAt: string;
};

export type Stakeholder = {
    id: string;
    projectId: string;
    name: string;
    email: string | null;
    organisation: string | null;
    role: string | null;
    note: string | null;
    timezone: string | null;
};

export type MessageRecipient = { userId: string | null; stakeholderId: string | null; name: string; email: string | null };
export type ProjectMessage = {
    id: string;
    projectId: string;
    kind: "message" | "meeting_invite";
    purpose: "status_update" | "request" | "reminder" | "delay_notice" | "other" | "meeting";
    subject: string;
    body: string;
    recipients: (MessageRecipient & { delivered?: boolean })[];
    channel: "email" | "outside";
    delivery: "sent" | "logged" | "partly_failed" | "failed" | "recorded";
    occurredOn: string;
    aiDrafted: boolean;
    logEntryId: string | null;
    createdBy: string;
    createdAt: string;
};

/** Facts about change requests for digests and messages (M13.02, M13.05). */
export type ChangeFact = {
    id: string;
    projectId: string;
    number: number;
    title: string;
    status: string;
    clientVisible: boolean;
    at: string;
    itemIds: string[];
};

export interface GovernanceRepository {
    governance(projectId: string): Promise<{ stored: unknown; planChanges: PlanChangePolicyRef | null; companyId: string } | null>;
    setGovernance(projectId: string, value: Record<string, unknown>): Promise<Result<null>>;
    escalations(projectIds: string[], since?: string | null): Promise<EscalationRecord[]>;
    addEscalation(companyId: string, e: Omit<EscalationRecord, "id" | "sentAt">): Promise<Result<{ id: string }>>;
    stakeholders(projectId: string): Promise<Stakeholder[]>;
    addStakeholder(companyId: string, by: string, s: Omit<Stakeholder, "id">): Promise<Result<{ id: string }>>;
    updateStakeholder(id: string, patch: Partial<Omit<Stakeholder, "id" | "projectId">>): Promise<Result<null>>;
    removeStakeholder(id: string): Promise<Result<null>>;
    notes(projectId: string): Promise<Map<string, string>>;
    setNote(projectId: string, companyId: string, userId: string, note: string | null): Promise<Result<null>>;
    messages(projectId: string): Promise<ProjectMessage[]>;
    addMessage(companyId: string, m: Omit<ProjectMessage, "id" | "createdAt">): Promise<Result<{ id: string }>>;
    /** Internal Leadership of the workspace, for internal escalation (M13.03). */
    leadership(companyId: string): Promise<{ userId: string; name: string; email: string }[]>;
    /** Holidays of the project's client organisation (M03.03), counted when client actions go overdue. */
    clientHolidays(projectIds: string[]): Promise<Map<string, string[]>>;
    changeFacts(projectIds: string[], since: string): Promise<ChangeFact[]>;
    clientStatuses(projectIds: string[]): Promise<Map<string, { level: string; planned: number | null; actual: number | null; at: string }>>;
    daySummaries(projectIds: string[], day: string): Promise<Map<string, string>>;
    names(userIds: string[]): Promise<Map<string, { name: string; email: string }>>;
}
type PlanChangePolicyRef = "pm_decides" | "change_request" | "inform_only";

/** Everything the digest job needs about one workspace (service role only). */
export type DigestWorkspace = {
    company: { id: string; name: string; timezone: string | null; settings: unknown };
    members: { userId: string; name: string; email: string; role: string; timezone: string | null; workingDays: number[] | null }[];
    projectMembers: { projectId: string; userId: string; role: "pm" | "member" | "client" }[];
    clientUsers: { userId: string; name: string; email: string; clientOrgId: string; executive: boolean }[];
    projects: {
        id: string;
        name: string;
        kind: "client" | "internal";
        clientOrgId: string | null;
        clientTimezone: string | null;
        governance: unknown;
        planChanges: PlanChangePolicyRef | null;
        healthSettings: unknown;
        startDate: string | null;
        endDate: string | null;
        statusHidden: boolean;
    }[];
    unsubscribed: Set<string>;
    /** user id to the local days they have a check-in for. */
    checkIns: Map<string, Set<string>>;
    leaveDays: Map<string, Set<string>>;
};

export interface DigestSystemRepository {
    readonly available: boolean;
    workspaces(): Promise<DigestWorkspace[]>;
    /** The last digest sent to a person for an audience and scope: its period and signature. */
    lastRuns(companyId: string): Promise<Map<string, { period: string; signature: string; sent: boolean }>>;
    saveRun(companyId: string, r: { userId: string; audience: string; scope: string; period: string; signature: string; sent: boolean }): Promise<boolean>;
    unsubscribe(companyId: string, userId: string): Promise<boolean>;
    resubscribe(companyId: string, userId: string): Promise<boolean>;
    /** Open client actions with a due date, and the reminders already sent for them (Ankit, 8 Dec 2026). */
    openClientActions(companyId: string): Promise<{ id: string; projectId: string; title: string; ownerId: string; dueDate: string; status: string }[]>;
    remindersSent(actionIds: string[]): Promise<Map<string, Set<"before" | "due" | "overdue">>>;
    /** Claims a reminder; false when it was already sent (so it never goes twice). */
    claimReminder(companyId: string, actionId: string, kind: "before" | "due" | "overdue"): Promise<boolean>;
}

/* ------------------------------ Quality and testing (Spec D M16) ------------------------------ */

export type NewDefect = import("@/server/domain/quality").DefectInput & {
    origin: "team" | "demo" | "sign_off" | "test_run";
    demoId?: string | null;
    signOffId?: string | null;
    testResultId?: string | null;
};
export type DefectPatch = Partial<
    Pick<
        import("@/server/domain/quality").DefectRecord,
        "title" | "steps" | "expected" | "actual" | "severity" | "status" | "statusReason" | "planItemId" | "requirementId" | "ownerId" | "attachments"
    >
>;
export type NewEvidence = {
    planItemId: string;
    kind: "file" | "link" | "test_run" | "demo";
    filePath?: string | null;
    fileName?: string | null;
    link?: string | null;
    testRunId?: string | null;
    demoId?: string | null;
    note?: string | null;
};
export type NewDemo = {
    planItemId: string | null;
    title: string;
    link: string | null;
    filePath: string | null;
    fileName: string | null;
    notes: string | null;
    sharedWith: string[];
};

export interface QualityRepository {
    evidenceRule(projectId: string): Promise<import("@/server/domain/quality").EvidenceRule>;
    setEvidenceRule(projectId: string, rule: import("@/server/domain/quality").EvidenceRule): Promise<Result<null>>;
    defects(projectId: string): Promise<import("@/server/domain/quality").DefectRecord[]>;
    defect(id: string): Promise<import("@/server/domain/quality").DefectRecord | null>;
    addDefect(companyId: string, userId: string, projectId: string, d: NewDefect): Promise<Result<{ id: string; number: number }>>;
    updateDefect(id: string, patch: DefectPatch): Promise<Result<null>>;
    evidence(projectId: string): Promise<import("@/server/domain/quality").EvidenceRecord[]>;
    addEvidence(companyId: string, userId: string, projectId: string, e: NewEvidence): Promise<Result<{ id: string }>>;
    reviewEvidence(id: string, status: "verified" | "sent_back", comment: string | null): Promise<Result<null>>;
    removeEvidence(id: string): Promise<Result<null>>;
    cases(projectId: string): Promise<import("@/server/domain/quality").TestCase[]>;
    addCases(
        companyId: string,
        userId: string,
        projectId: string,
        cases: { planItemId: string; title: string; steps: string | null; expected: string | null; requirementId: string | null; origin: "manual" | "ai" }[],
    ): Promise<Result<null>>;
    updateCase(id: string, patch: { title?: string; steps?: string | null; expected?: string | null; requirementId?: string | null }): Promise<Result<null>>;
    removeCase(id: string): Promise<Result<null>>;
    runs(projectId: string): Promise<import("@/server/domain/quality").TestRun[]>;
    recordRun(planItemId: string, results: { caseId: string; result: "pass" | "fail" | "blocked"; note: string | null }[]): Promise<Result<{ id: string }>>;
    linkResultDefect(resultId: string, defectId: string): Promise<Result<null>>;
    demos(projectId: string): Promise<import("@/server/domain/quality").DemoRecord[]>;
    feedback(projectId: string): Promise<import("@/server/domain/quality").DemoFeedback[]>;
    addDemo(companyId: string, userId: string, projectId: string, d: NewDemo): Promise<Result<{ id: string }>>;
    shareDemo(id: string, sharedWith: string[]): Promise<Result<null>>;
    removeDemo(id: string): Promise<Result<null>>;
    setFeedbackOutcome(id: string, userId: string, outcome: "noted" | "defect" | "change_request", outcomeId: string | null): Promise<Result<null>>;
    signOffs(projectId: string): Promise<import("@/server/domain/quality").SignOffRecord[]>;
    addSignOff(
        companyId: string,
        userId: string,
        projectId: string,
        s: { planItemIds: string[]; titles: string[]; summary: string; criticalOpen: number; recipients: string[] },
    ): Promise<Result<{ id: string; version: number }>>;
}

export type PortalDemo = {
    id: string;
    title: string;
    link: string | null;
    fileName: string | null;
    hasFile: boolean;
    notes: string | null;
    deliverable: string | null;
    sharedAt: string;
    feedback: { id: string; body: string; at: string; by: string; mine: boolean; outcome: string | null }[];
};
export type PortalDefect = {
    id: string;
    number: number;
    title: string;
    severity: import("@/server/domain/quality").Severity;
    status: import("@/server/domain/quality").DefectStatus;
    reason: string | null;
    by: string;
    mine: boolean;
    at: string;
    demo: string | null;
};

export interface PortalQualityRepository {
    demos(projectId: string, as?: string | null): Promise<PortalDemo[]>;
    demoFile(projectId: string, demoId: string): Promise<{ path: string; fileName: string } | null>;
    feedback(demoId: string, body: string): Promise<Result<null>>;
    reportDefect(
        projectId: string,
        d: {
            title: string;
            steps: string | null;
            expected: string | null;
            actual: string | null;
            severity: string;
            demoId: string | null;
            signOffId: string | null;
        },
    ): Promise<Result<{ id: string; number: number }>>;
    defects(projectId: string, as?: string | null): Promise<PortalDefect[]>;
}

/* ------------------------------ Reports (Spec D M15) ------------------------------ */

export type ReportRecord = {
    id: string;
    projectId: string;
    templateId: string | null;
    templateKey: import("@/server/domain/reports").TemplateKey;
    title: string;
    audience: import("@/server/domain/reports").Audience;
    periodStart: string;
    periodEnd: string;
    status: "draft" | "shared";
    version: number;
    parentId: string | null;
    intro: string | null;
    showLogo: boolean;
    summary: string | null;
    summaryAi: boolean;
    sections: import("@/server/domain/reports").ReportSection[];
    accepted: string[];
    generatedAt: string;
    verifiedAt: string | null;
    verifiedBy: string | null;
    sharedAt: string | null;
    sharedBy: string | null;
    recipients: ReportRecipient[];
    createdBy: string | null;
    createdAt: string;
};
export type ReportRecipient = { userId: string | null; name: string; email: string | null; kind: "member" | "client" | "external" };
export type ReportPatch = Partial<
    Pick<ReportRecord, "title" | "intro" | "summary" | "summaryAi" | "sections" | "accepted" | "generatedAt" | "verifiedAt" | "verifiedBy">
>;

/** Raw facts a report is built from, for one project and period; health, quality and stale flags come from their services. */
export type ReportRawFacts = Omit<import("@/server/domain/reports").ReportFacts, "asOf" | "today" | "health" | "quality" | "staleItems">;

export interface ReportRepository {
    seedTemplates(companyId: string): Promise<void>;
    templates(companyId: string, projectId: string | null): Promise<import("@/server/domain/reports").ReportTemplate[]>;
    saveTemplate(
        companyId: string,
        userId: string,
        t: Omit<import("@/server/domain/reports").ReportTemplate, "id"> & { id?: string },
    ): Promise<Result<{ id: string }>>;
    removeTemplate(id: string): Promise<Result<null>>;
    list(projectId: string): Promise<ReportRecord[]>;
    listForCompany(companyId: string): Promise<(ReportRecord & { projectName: string })[]>;
    get(id: string): Promise<ReportRecord | null>;
    create(
        companyId: string,
        userId: string,
        r: Omit<
            ReportRecord,
            "id" | "status" | "accepted" | "verifiedAt" | "verifiedBy" | "sharedAt" | "sharedBy" | "recipients" | "createdBy" | "createdAt" | "generatedAt"
        >,
    ): Promise<Result<{ id: string }>>;
    update(id: string, patch: ReportPatch): Promise<Result<null>>;
    remove(id: string): Promise<Result<null>>;
    /** Freezes the report as shared and records who it went to; members and client users get report_shares rows. */
    share(id: string, projectId: string, companyId: string, userId: string, recipients: ReportRecipient[]): Promise<Result<null>>;
    lastEnd(projectId: string, templateKey: string): Promise<string | null>;
    portalReports(projectId: string, as: string | null): Promise<PortalReport[]>;
    /** History for insights (M15.05), without stale flags (they come from the check-in service). */
    patternFacts(projectId: string, today: string): Promise<Omit<import("@/server/domain/patterns").PatternFacts, "today" | "staleItems">>;
    wording(projectId: string, signature: string): Promise<Record<string, string> | null>;
    saveWording(projectId: string, companyId: string, signature: string, wording: Record<string, string>): Promise<void>;
    facts(projectId: string, period: { start: string; end: string }): Promise<ReportRawFacts>;
}

export type PortalReport = {
    id: string;
    title: string;
    periodStart: string;
    periodEnd: string;
    version: number;
    sharedAt: string;
    intro: string | null;
    summary: string | null;
    sections: import("@/server/domain/reports").ReportSection[];
};

/* ------------------------------ Closure and handover (Spec D M17) ------------------------------ */

export type ClosureRecord = {
    projectId: string;
    startedAt: string;
    internalSummary: string | null;
    clientSummary: string | null;
    lessons: string | null;
    aiDrafted: { internal?: boolean; client?: boolean; lessons?: boolean; handover?: boolean };
    acceptanceStatus: import("@/server/domain/closure").Acceptance;
    acceptanceVersion: number;
    acceptanceApprover: string | null;
    acceptanceReason: string | null;
    acceptanceBy: string | null;
    acceptanceAt: string | null;
    handoverNotes: string | null;
    handoverReceiver: string | null;
    handoverStatus: "not_sent" | "sent" | "accepted" | "question";
    handoverQuestion: string | null;
    handoverSentAt: string | null;
    handoverAnsweredAt: string | null;
};
export type ClosurePatch = Partial<
    Pick<
        ClosureRecord,
        | "internalSummary"
        | "clientSummary"
        | "lessons"
        | "aiDrafted"
        | "acceptanceStatus"
        | "acceptanceVersion"
        | "acceptanceApprover"
        | "handoverNotes"
        | "handoverReceiver"
        | "handoverStatus"
        | "handoverSentAt"
    >
>;
/** What the closure needs beyond Quality: the plan, register, actions and changes, plus the handover pack's contents. */
export type ClosureRawFacts = Omit<import("@/server/domain/closure").ClosureFacts, "projectId" | "kind" | "deliverables" | "defects"> & {
    deliverableIds: string[];
    plannedEnd: string | null;
    scope: string | null;
    changesApplied: { title: string; clientVisible: boolean }[];
    risksClosed: number;
    decisions: { title: string; occurredOn: string; clientVisible: boolean }[];
    documents: { id: string; title: string; version: number; clientVisible: boolean; path: string; fileName: string }[];
    contacts: { name: string; role: string | null; email: string | null }[];
    allChanges: { number: number; title: string; status: string; clientVisible: boolean }[];
    linkedRequirements: Record<string, string[]>;
};
export type PortalClosure = {
    closedAt: string | null;
    summary: string | null;
    acceptance: import("@/server/domain/closure").Acceptance;
    exceptions: { title: string; reason: string; impact: string }[];
    handover: { status: "sent" | "accepted" | "question"; notes: string | null; question: string | null; sentAt: string | null } | null;
};

export interface ClosureRepository {
    get(projectId: string): Promise<ClosureRecord | null>;
    start(companyId: string, userId: string, projectId: string): Promise<Result<null>>;
    update(projectId: string, patch: ClosurePatch): Promise<Result<null>>;
    exceptions(projectId: string): Promise<import("@/server/domain/closure").ClosureException[]>;
    addException(
        companyId: string,
        userId: string,
        projectId: string,
        e: { itemKey: string; itemTitle: string; reason: string; impact: string; clientFacing: boolean },
    ): Promise<Result<null>>;
    removeException(id: string): Promise<Result<null>>;
    facts(projectId: string): Promise<ClosureRawFacts>;
    setRequirementStatus(requirementId: string, status: "verified" | "delivered"): Promise<Result<null>>;
    respond(projectId: string, response: "accepted" | "rejected", reason: string | null): Promise<Result<null>>;
    respondHandover(projectId: string, response: "accepted" | "question", question: string | null): Promise<Result<null>>;
    close(projectId: string, withoutAcceptance: string | null): Promise<Result<null>>;
    reopen(projectId: string, reason: string): Promise<Result<null>>;
    portalClosure(projectId: string, as: string | null): Promise<PortalClosure | null>;
}
