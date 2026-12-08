import { cache } from "react";
import "server-only";
import { todayIn } from "@/lib/time-zones";
import { AnthropicAIProvider } from "@/server/adapters/anthropic/ai-provider";
import { LogEmailSender } from "@/server/adapters/email/log-email-sender";
import { ResendEmailSender } from "@/server/adapters/email/resend-email-sender";
import { ImmediateEmailQueue } from "@/server/adapters/memory/immediate-email-queue";
import { SupabaseAIRunRepository } from "@/server/adapters/supabase/ai-run-repository";
import { SupabaseAuthGateway } from "@/server/adapters/supabase/auth-gateway";
import { SupabaseBillingRepository } from "@/server/adapters/supabase/billing-repository";
import { SupabaseChangeHistoryRepository } from "@/server/adapters/supabase/change-history-repository";
import { SupabaseChangeRepository, SupabaseRiskScanRepository } from "@/server/adapters/supabase/change-repository";
import { SupabaseCheckInRepository } from "@/server/adapters/supabase/check-in-repository";
import { getServiceSupabase, getSupabase } from "@/server/adapters/supabase/client";
import { SupabaseClosureRepository } from "@/server/adapters/supabase/closure-repository";
import { SupabaseCompanyRepository } from "@/server/adapters/supabase/company-repository";
import { SupabaseCoordinationRepository } from "@/server/adapters/supabase/coordination-repository";
import { SupabaseDocumentRepository } from "@/server/adapters/supabase/document-repository";
import { SupabaseDocumentStorage } from "@/server/adapters/supabase/document-storage";
import { SupabaseAvailabilityRepository, SupabaseProgressRepository, SupabaseRiskRepository } from "@/server/adapters/supabase/execution-repositories";
import { SupabaseDigestSystemRepository, SupabaseGovernanceRepository } from "@/server/adapters/supabase/governance-repository";
import { SupabaseHomeRepository } from "@/server/adapters/supabase/home-repository";
import { SupabaseInsightRepository } from "@/server/adapters/supabase/insight-repository";
import { SupabaseInvitationRepository, SupabaseJoinRequestRepository } from "@/server/adapters/supabase/invitation-repository";
import { SupabaseEmailQueue, SupabaseJobsRepository } from "@/server/adapters/supabase/jobs-repository";
import { SupabaseLimitsRepository } from "@/server/adapters/supabase/limits-repository";
import { SupabaseNotificationRepository } from "@/server/adapters/supabase/notification-repository";
import { SupabaseSystemNotificationRepository } from "@/server/adapters/supabase/notification-repository";
import { SupabaseClientRepository, SupabasePeopleRepository } from "@/server/adapters/supabase/people-repository";
import { SupabasePlanRepository } from "@/server/adapters/supabase/plan-repository";
import { SupabasePortalRepository } from "@/server/adapters/supabase/portal-repository";
import { SupabaseProjectRepository } from "@/server/adapters/supabase/project-repository";
import { SupabasePortalQualityRepository, SupabaseQualityRepository } from "@/server/adapters/supabase/quality-repository";
import { SupabaseRateLimiter } from "@/server/adapters/supabase/rate-limiter";
import { SupabaseReadingRepository } from "@/server/adapters/supabase/reading-repository";
import { SupabaseReportRepository } from "@/server/adapters/supabase/report-repository";
import { SupabaseWorkloadRepository } from "@/server/adapters/supabase/workload-repository";
import { SupabaseLogoStorage, SupabaseWorkspaceExportStore } from "@/server/adapters/supabase/workspace-files";
import { HttpWebsiteReader } from "@/server/adapters/web/website-reader";
import { inPlan } from "@/server/domain/plan";
import { isOpenDefect } from "@/server/domain/quality";
import { serverEnv } from "@/server/env";
import type { EmailQueue, EmailSender } from "@/server/ports";
import { AIService } from "@/server/services/ai-service";
import { AuthService } from "@/server/services/auth-service";
import { BillingService } from "@/server/services/billing-service";
import { VarianceService, WorkloadService } from "@/server/services/capacity-service";
import { ChangeHistoryService } from "@/server/services/change-history-service";
import { ChangeService } from "@/server/services/change-service";
import { CheckInJobs, CheckInLinks, CheckInService } from "@/server/services/check-in-service";
import { staleFor } from "@/server/services/check-in-service";
import { ClientService } from "@/server/services/client-service";
import { ClosureService } from "@/server/services/closure-service";
import { CoordinationService } from "@/server/services/coordination-service";
import { DigestJobs, DigestLinks, DigestSubscriptions } from "@/server/services/digest-jobs";
import { DocumentReader } from "@/server/services/document-reader";
import { DocumentService } from "@/server/services/document-service";
import { AvailabilityService, ProgressService, RiskService } from "@/server/services/execution-services";
import { GovernanceService } from "@/server/services/governance-service";
import { HealthService } from "@/server/services/health-service";
import { HomeService } from "@/server/services/home-service";
import { insightLoader } from "@/server/services/insight-loader";
import { InvitationService } from "@/server/services/invitation-service";
import { JobRunner } from "@/server/services/job-runner";
import { LimitedStorage } from "@/server/services/limited-storage";
import { LimitsService } from "@/server/services/limits-service";
import { NotificationService } from "@/server/services/notification-service";
import { PatternService } from "@/server/services/pattern-service";
import { PeopleService } from "@/server/services/people-service";
import { PlanService } from "@/server/services/plan-service";
import { PortalService } from "@/server/services/portal-service";
import { ProjectInsightService } from "@/server/services/project-insight-service";
import { ProjectService } from "@/server/services/project-service";
import { PortalQualityService, QualityService } from "@/server/services/quality-service";
import { ReadingService } from "@/server/services/reading-service";
import { ReportService } from "@/server/services/report-service";
import { RiskScanService } from "@/server/services/risk-scan-service";
import { WorkspaceAdminService } from "@/server/services/workspace-admin-service";
import { WorkspaceService } from "@/server/services/workspace-service";

/**
 * Composition root: the ONE place that chooses implementations.
 * To move off Supabase (Azure, AWS), write adapters for the interfaces in
 * src/server/ports.ts and swap them here. Nothing else changes.
 *
 * Built once per request (React cache), so every service in a request shares one
 * database client and one signed in user.
 */
export const services = cache(async () => {
    const db = await getSupabase();

    const authGateway = new SupabaseAuthGateway(db);
    const limiter = new SupabaseRateLimiter(db);
    const companies = new SupabaseCompanyRepository(db);
    // Shared services (Product Definition 11): one limits service, one AI service, one notification service.
    const limits = new LimitsService(new SupabaseLimitsRepository(db));
    const storage = new LimitedStorage(new SupabaseDocumentStorage(db), limits);
    const reader = new DocumentReader(storage);
    const projectRepo = new SupabaseProjectRepository(db);
    const planRepo = new SupabasePlanRepository(db);

    const ai = new AIService(new AnthropicAIProvider(serverEnv.anthropicApiKey, serverEnv.anthropicModel), new SupabaseAIRunRepository(db), limits);
    const notifications = new NotificationService(new SupabaseNotificationRepository(db), emailQueue(), emailSender(), serverEnv.siteUrl);
    const history = new ChangeHistoryService(new SupabaseChangeHistoryRepository(db));
    const clientRepo = new SupabaseClientRepository(db);
    const peopleRepo = new SupabasePeopleRepository(db);
    const people = new PeopleService(peopleRepo, clientRepo, limits, notifications, history, serverEnv.siteUrl);
    const clients = new ClientService(clientRepo, history);
    const readings = new ReadingService(new SupabaseReadingRepository(db), reader, ai);
    const docRepo = new SupabaseDocumentRepository(db);
    const documents = new DocumentService(docRepo, projectRepo, planRepo, storage, reader, readings, ai, limits, history);

    const projects = new ProjectService(projectRepo, storage, ai, readings, history, limits, people, clients);
    // Apply now records a Decision in the log (M09.01); the coordination service is made below.
    const decisionLog = { recordAppliedChange: (...a: Parameters<CoordinationService["recordAppliedChange"]>) => coordination.recordAppliedChange(...a) };
    // Raise a change request from a plan edit (Spec C M11.01); the change service is made below.
    const changeCapture = { captureFromPlan: (...a: Parameters<ChangeService["captureFromPlan"]>) => changes.captureFromPlan(...a) };
    const plans = new PlanService(planRepo, projectRepo, documents, ai, history, notifications, docRepo, decisionLog, changeCapture);
    const riskRepo = new SupabaseRiskRepository(db);
    const availabilityRepo = new SupabaseAvailabilityRepository(db);
    const checkInRepo = new SupabaseCheckInRepository(db);
    const workload = new WorkloadService(new SupabaseWorkloadRepository(db), availabilityRepo, planRepo, plans, ai);
    const progressRepo = new SupabaseProgressRepository(db);
    const coordinationRepo = new SupabaseCoordinationRepository(db);
    const health = new HealthService(planRepo, riskRepo, checkInRepo, coordinationRepo);
    const portalRepo = new SupabasePortalRepository(db);
    const coordination: CoordinationService = new CoordinationService(
        coordinationRepo,
        planRepo,
        plans,
        people,
        checkInRepo,
        workload,
        ai,
        notifications,
        history,
        portalRepo,
        riskRepo,
        docRepo,
        { forProjects: (c, ids) => governance.rulesFor(c, ids) },
    );
    const governanceRepo = new SupabaseGovernanceRepository(db);
    const governance: GovernanceService = new GovernanceService(
        governanceRepo,
        { plans: planRepo, health, risks: riskRepo, actions: coordinationRepo, repo: governanceRepo },
        projectRepo,
        planRepo,
        coordinationRepo,
        riskRepo,
        people,
        portalRepo,
        notifications,
        history,
        emailSender(),
        ai,
        { addEntry: (ctx, projectId, e) => coordination.addEntry(ctx, projectId, e as never) },
    ).withPeopleLookups(
        async (company, ids) =>
            new Map((await availabilityRepo.availability(company.id, ids)).map((a) => [a.userId, { zone: a.timezone, workingDays: a.workingDays }])),
        async (company, ids, from) => {
            const out = new Map<string, Set<string>>();
            for (const l of await availabilityRepo.leave(company.id, { userIds: ids, from })) {
                if (l.halfDay) continue;
                const set = out.get(l.userId) ?? out.set(l.userId, new Set()).get(l.userId)!;
                for (let d = Date.parse(`${l.fromDate}T00:00:00Z`), end = Date.parse(`${l.toDate}T00:00:00Z`); d <= end && set.size < 400; d += 86_400_000)
                    set.add(new Date(d).toISOString().slice(0, 10));
            }
            return out;
        },
    );
    const checkIns = new CheckInService(checkInRepo, notifications, history, new CheckInLinks(serverEnv.checkInLinkSecret), systemCheckIns());
    const risks = new RiskService(riskRepo, planRepo, notifications, history, projectRepo);
    const changes: ChangeService = new ChangeService(
        new SupabaseChangeRepository(db),
        planRepo,
        plans,
        projectRepo,
        people,
        checkInRepo,
        documents,
        docRepo,
        coordination,
        storage,
        ai,
        notifications,
        history,
        coordination,
    );
    const riskScan = new RiskScanService(
        new SupabaseRiskScanRepository(db),
        planRepo,
        projectRepo,
        health,
        checkInRepo,
        riskRepo,
        risks,
        {
            gaps: (company, projectId) => coordination.gaps(company, projectId),
            actions: (company, projectId, me) => coordination.actions(company, projectId, me),
            changes: (projectId) => changes.summaries(projectId),
            summary: (projectId) => documents.summaryFor(projectId, null),
        },
        docRepo,
        ai,
    );
    const quality = new QualityService(new SupabaseQualityRepository(db), planRepo, projectRepo, storage, ai, notifications, history, {
        clientUsers: (projectId) => coordination.clientUsers(projectId),
        requestSignOff: (ctx, projectId, i) =>
            coordination.requestResponse(ctx, projectId, {
                kind: "approve",
                subjectType: "sign_off",
                subjectId: i.subjectId,
                version: i.version,
                title: i.title,
                summary: i.summary,
                recipients: i.recipients,
                dueDate: i.dueDate,
            }),
        captureChange: async (ctx, projectId, i) => {
            const r = await changes.capture(ctx, projectId, {
                title: i.title,
                description: i.description,
                requestedByUser: i.requestedByUser,
                requestedByName: null,
                requestedOn: new Date().toISOString().slice(0, 10),
                reason: null,
                types: ["scope"],
                source: "manual",
                sourceDocumentId: null,
                sourceLogEntryId: null,
                itemIds: i.itemIds,
                requirementIds: [],
            });
            return r.ok ? { ok: true as const, data: { id: r.data.id, number: r.data.number } } : r;
        },
    });
    const reportRepo = new SupabaseReportRepository(db);
    const patterns = new PatternService(reportRepo, ai, {
        canManage: (id) => planRepo.canApprove(id),
        staleItems: async (ctx, projectId) => {
            const [project, plan, activity] = await Promise.all([
                projectRepo.findById(projectId),
                planRepo.load(projectId),
                checkIns.activity([projectId]).catch(() => new Map()),
            ]);
            return project
                ? staleFor(inPlan(plan).items, activity, project.healthSettings, ctx.company.settings, todayIn(ctx.company.timezone ?? null)).length
                : 0;
        },
    });
    const reports = new ReportService(reportRepo, ai, notifications, emailSender(), history, {
        project: async (id) => {
            const p = await projectRepo.findById(id);
            return p ? { id: p.id, name: p.name, archivedAt: p.archivedAt } : null;
        },
        canManage: (id) => planRepo.canApprove(id),
        liveFacts: async (ctx, projectId) => {
            const project = await projectRepo.findById(projectId);
            const [h, q, plan, activity] = await Promise.all([
                project ? health.forProject(project, ctx.company) : Promise.resolve(null),
                quality.view(ctx, projectId),
                planRepo.load(projectId),
                checkIns.activity([projectId]).catch(() => new Map()),
            ]);
            const today = todayIn(ctx.company.timezone ?? null);
            const stale = project ? staleFor(inPlan(plan).items, activity, project.healthSettings, ctx.company.settings, today).length : 0;
            return {
                health: {
                    level: h?.level ?? "no_data",
                    reasons: (h?.reasons ?? []).map((r) => r.text),
                    planned: h?.progress.planned ?? null,
                    actual: h?.progress.actual ?? null,
                    forecastEnd: h?.progress.forecastEnd ?? null,
                },
                quality: (q?.deliverables ?? []).map((d) => ({ itemId: d.id, title: d.title, line: d.line, blocking: d.blocking })),
                staleItems: stale,
            };
        },
        people: async (projectId) => {
            const [team, contacts] = await Promise.all([people.team(projectId), governance.stakeholders(projectId).catch(() => null)]);
            const active = (team?.members ?? []).filter((m) => m.active);
            const person = (m: (typeof active)[number]) => ({ userId: m.userId, name: m.name ?? m.email, email: m.email ?? null });
            return {
                members: active.filter((m) => m.role !== "client").map(person),
                clients: active.filter((m) => m.role === "client").map(person),
                externals: (contacts?.contacts ?? []).map((c) => ({ id: c.id, name: c.name, email: c.email })),
            };
        },
    });
    const closure = new ClosureService(new SupabaseClosureRepository(db), storage, ai, notifications, history, {
        portalProject: async (id) => {
            const p = await portalRepo.project(id, null);
            return p
                ? {
                      name: p.name,
                      documents: p.documents.map((d) => ({ id: d.id, title: d.title, version: d.version })),
                      changes: p.changes.map((c) => ({ number: c.number, title: c.title, status: c.status })),
                  }
                : null;
        },
        portalFile: (id) => portalRepo.documentFile(id, null),
        project: async (id) => {
            const p = await projectRepo.findById(id);
            return p
                ? {
                      id: p.id,
                      name: p.name,
                      kind: p.kind,
                      status: p.status,
                      closedAt: p.closedAt ?? null,
                      closedWithoutAcceptance: p.closedWithoutAcceptance ?? null,
                  }
                : null;
        },
        canManage: (id) => planRepo.canApprove(id),
        quality: async (ctx, projectId) => {
            const v = await quality.view(ctx, projectId);
            const evidenceLines: Record<string, string[]> = {};
            for (const e of v?.evidence ?? []) {
                const run = e.testRunId ? v?.runs.find((r) => r.id === e.testRunId) : null;
                const what =
                    e.kind === "link"
                        ? e.link
                        : e.kind === "file"
                          ? e.fileName
                          : run
                            ? `test run, ${run.passed} of ${run.passed + run.failed + run.blocked} passed`
                            : "demo";
                (evidenceLines[e.planItemId] ??= []).push(`${e.kind} (${e.status.replace("_", " ")}): ${what}${e.note ? `. ${e.note}` : ""}`);
            }
            return {
                deliverables: (v?.deliverables ?? []).filter((d) => d.type === "deliverable"),
                openDefects: (v?.defects ?? [])
                    .filter((d) => isOpenDefect(d.status))
                    .map((d) => ({ id: d.id, number: d.number, title: d.title, severity: d.severity, owner: d.ownerName })),
                closedDefects: (v?.defects ?? []).filter((d) => !isOpenDefect(d.status)).length,
                evidenceLines,
            };
        },
        people: async (projectId) => {
            const [team, clientUsers] = await Promise.all([people.team(projectId), coordination.clientUsers(projectId).catch(() => [])]);
            return {
                members: (team?.members ?? []).filter((m) => m.active && m.role !== "client").map((m) => ({ userId: m.userId, name: m.name ?? m.email })),
                clients: clientUsers.map((c) => ({ userId: c.userId, name: c.name, approver: c.approver })),
            };
        },
        requestAcceptance: (ctx, projectId, i) =>
            coordination.requestResponse(ctx, projectId, {
                kind: "approve",
                subjectType: "closure",
                subjectId: projectId,
                version: i.version,
                title: i.title,
                summary: i.summary,
                recipients: i.recipients,
                dueDate: null,
            }),
    });
    const auth = new AuthService(authGateway, limiter, notifications, serverEnv.siteUrl, {
        microsoft: process.env.NEXT_PUBLIC_ENABLE_MICROSOFT_SIGN_IN === "true",
        google: process.env.NEXT_PUBLIC_ENABLE_GOOGLE_SIGN_IN === "true",
    });

    const billing = new BillingService(new SupabaseBillingRepository(db), limits, emailSender(), {
        address: serverEnv.supportEmail,
        fromName: "Hourswise",
        siteUrl: serverEnv.siteUrl,
    });

    return {
        auth,
        limits,
        billing,
        ai,
        notifications,
        history,
        workspaces: new WorkspaceService(companies, new SupabaseJoinRequestRepository(db), ai, new HttpWebsiteReader(), limiter),
        admin: new WorkspaceAdminService(companies, new SupabaseLogoStorage(db), new SupabaseWorkspaceExportStore(db), history, limits, notifications),
        invitations: new InvitationService(new SupabaseInvitationRepository(db), authGateway),
        people,
        clients,
        home: new HomeService(new SupabaseHomeRepository(db), peopleRepo, clientRepo, limits, ai, health, {
            risks: riskRepo,
            availability: availabilityRepo,
            plans: planRepo,
            checkIns: checkInRepo,
            capacity: workload,
            coordination,
            changes,
            escalations: (ids, since) => governanceRepo.escalations(ids, since),
        }),
        projects,
        plans,
        health,
        documents,
        risks,
        checkIns,
        coordination,
        changes,
        riskScan,
        portal: new PortalService(portalRepo, storage),
        quality,
        reports,
        patterns,
        closure,
        portalQuality: new PortalQualityService(new SupabasePortalQualityRepository(db), storage),
        governance,
        digests: new DigestSubscriptions(
            new DigestLinks(serverEnv.checkInLinkSecret),
            (() => {
                const system = getServiceSupabase();
                return system ? new SupabaseDigestSystemRepository(system) : null;
            })(),
        ),
        reader,
        progress: new ProgressService(progressRepo, risks, notifications),
        workload,
        variance: new VarianceService(planRepo, progressRepo),
        availability: new AvailabilityService(availabilityRepo, planRepo, notifications),
        insights: new ProjectInsightService(
            ai,
            new SupabaseInsightRepository(db),
            insightLoader({ projects, plans, health, documents, docRepo, risks: riskRepo, log: coordinationRepo }),
        ),
    };
});

/** Real email when a Resend key is set; otherwise emails are recorded as "logged" and not sent. */
function emailSender(): EmailSender {
    const key = serverEnv.resendApiKey;
    return key ? new ResendEmailSender(key, serverEnv.emailFromAddress) : new LogEmailSender();
}

/**
 * Only the server writes the email queue, with the privileged client. Without the service role key
 * (local development) emails go out at once, ungrouped, and are not stored.
 */
function emailQueue(): EmailQueue {
    const db = getServiceSupabase();
    return db ? new SupabaseEmailQueue(db) : new ImmediateEmailQueue();
}

/** The server's own access for check-ins: the email link and scheduled jobs (privileged client), or none. */
function systemCheckIns() {
    const db = getServiceSupabase();
    if (!db) return null;
    return {
        repo: new SupabaseCheckInRepository(db),
        notifications: new NotificationService(new SupabaseSystemNotificationRepository(db), emailQueue(), emailSender(), serverEnv.siteUrl),
    };
}

/** Scheduled jobs run outside any person's request, with the privileged client (or are skipped). */
export function jobRunner() {
    const db = getServiceSupabase();
    const system = systemCheckIns();
    const ai = db
        ? new AIService(
              new AnthropicAIProvider(serverEnv.anthropicApiKey, serverEnv.anthropicModel),
              new SupabaseAIRunRepository(db),
              new LimitsService(new SupabaseLimitsRepository(db)),
          )
        : null;
    const checkIns = system ? new CheckInJobs(system.repo, system.notifications, new CheckInLinks(serverEnv.checkInLinkSecret), ai) : null;
    // Digests (Spec D M13.02) read every project with the privileged client.
    const digests = db
        ? (() => {
              const plans = new SupabasePlanRepository(db);
              const risks = new SupabaseRiskRepository(db);
              const actions = new SupabaseCoordinationRepository(db);
              const repo = new SupabaseGovernanceRepository(db);
              return new DigestJobs(
                  new SupabaseDigestSystemRepository(db),
                  { plans, health: new HealthService(plans, risks, new SupabaseCheckInRepository(db), actions), risks, actions, repo },
                  emailQueue(),
                  new DigestLinks(serverEnv.checkInLinkSecret),
                  serverEnv.siteUrl,
              );
          })()
        : null;
    return new JobRunner(db ? new SupabaseJobsRepository(db) : null, emailQueue(), emailSender(), serverEnv.siteUrl, Date.now, checkIns, digests);
}
