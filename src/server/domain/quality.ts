/**
 * Quality and testing (Spec D M16): defects, completion evidence, demos, test plans and UAT sign off.
 * Pure rules shared by the service, the screens and the tests.
 */

export const SEVERITIES = ["critical", "high", "medium", "low"] as const;
export type Severity = (typeof SEVERITIES)[number];
export const SEVERITY_LABELS: Record<Severity, string> = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };

export const DEFECT_STATUSES = ["new", "open", "in_progress", "fixed", "verified", "closed", "wont_fix", "declined"] as const;
export type DefectStatus = (typeof DEFECT_STATUSES)[number];
export const DEFECT_STATUS_LABELS: Record<DefectStatus, string> = {
    new: "New from client",
    open: "Open",
    in_progress: "In progress",
    fixed: "Fixed",
    verified: "Verified",
    closed: "Closed",
    wont_fix: "Won't fix",
    declined: "Declined",
};

/** What a client user sees for a defect their organisation reported (M16.01). */
export const CLIENT_DEFECT_WORDS: Record<DefectStatus, string> = {
    new: "Received",
    open: "Being worked on",
    in_progress: "Being worked on",
    fixed: "Fixed, being checked",
    verified: "Fixed",
    closed: "Closed",
    wont_fix: "Won't be fixed",
    declined: "Not taken forward",
};

/** Still to deal with: everything not verified, closed, won't fix or declined. New ones count too. */
export const isOpenDefect = (status: DefectStatus) => ["new", "open", "in_progress", "fixed"].includes(status);
/** Critical and High open defects count toward deliverable readiness and closure (M17). */
export const isBlockingDefect = (d: { status: DefectStatus; severity: Severity }) =>
    isOpenDefect(d.status) && (d.severity === "critical" || d.severity === "high");

export type DefectRecord = {
    id: string;
    projectId: string;
    number: number;
    title: string;
    steps: string | null;
    expected: string | null;
    actual: string | null;
    severity: Severity;
    status: DefectStatus;
    statusReason: string | null;
    planItemId: string | null;
    requirementId: string | null;
    ownerId: string | null;
    reportedBy: string | null;
    fromClient: boolean;
    origin: "team" | "demo" | "sign_off" | "test_run";
    demoId: string | null;
    signOffId: string | null;
    testResultId: string | null;
    attachments: { path: string; fileName: string }[];
    closedAt: string | null;
    createdAt: string;
};

export const defectCode = (n: number) => `D-${String(n).padStart(3, "0")}`;

/** Counts for the list header: by severity (open only) and by status. */
export const defectCounts = (defects: readonly Pick<DefectRecord, "status" | "severity">[]) => {
    const bySeverity: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0 };
    const byStatus = Object.fromEntries(DEFECT_STATUSES.map((s) => [s, 0])) as Record<DefectStatus, number>;
    for (const d of defects) {
        byStatus[d.status]++;
        if (isOpenDefect(d.status)) bySeverity[d.severity]++;
    }
    return { bySeverity, byStatus, open: defects.filter((d) => isOpenDefect(d.status)).length };
};

/**
 * Where a defect may go next for this person (M16.01). New ones are the PM's to accept or decline; only the
 * reporter or the PM verifies and closes; Won't fix and Declined need a reason and are the PM's call.
 */
export const defectMoves = (d: Pick<DefectRecord, "status" | "reportedBy">, who: { userId: string; isPm: boolean }): DefectStatus[] => {
    const checker = who.isPm || d.reportedBy === who.userId;
    switch (d.status) {
        case "new":
            return who.isPm ? ["open", "declined"] : [];
        case "open":
            return ["in_progress", "fixed", ...(who.isPm ? (["wont_fix"] as const) : [])];
        case "in_progress":
            return ["open", "fixed", ...(who.isPm ? (["wont_fix"] as const) : [])];
        case "fixed":
            return [...(checker ? (["verified"] as const) : []), "open"];
        case "verified":
            return checker ? ["closed", "open"] : [];
        case "closed":
        case "wont_fix":
        case "declined":
            return who.isPm ? ["open"] : [];
    }
};

export const needsReason = (to: DefectStatus) => to === "wont_fix" || to === "declined";

export type DefectInput = {
    title: string;
    steps?: string | null;
    expected?: string | null;
    actual?: string | null;
    severity: Severity;
    planItemId?: string | null;
    requirementId?: string | null;
    ownerId?: string | null;
};

export const checkDefect = (d: Partial<DefectInput>): string | null => {
    if (!d.title?.trim()) return "Give the defect a title.";
    if (d.title.trim().length > 200) return "Keep the title under 200 characters.";
    if (!d.severity || !SEVERITIES.includes(d.severity)) return "Choose a severity.";
    if ((d.steps ?? "").length > 4000) return "Keep the steps under 4,000 characters.";
    return null;
};

/* ------------------------------ Evidence (M16.02) ------------------------------ */

export type EvidenceRule = "off" | "deliverables" | "all";
export const EVIDENCE_RULE_LABELS: Record<EvidenceRule, string> = {
    off: "Off",
    deliverables: "Deliverables only",
    all: "All tasks and deliverables",
};

export type EvidenceRecord = {
    id: string;
    planItemId: string;
    kind: "file" | "link" | "test_run" | "demo";
    fileName: string | null;
    filePath: string | null;
    link: string | null;
    testRunId: string | null;
    demoId: string | null;
    note: string | null;
    status: "submitted" | "verified" | "sent_back";
    reviewComment: string | null;
    addedBy: string | null;
    createdAt: string;
};

/** Mirrors the database's waiting_for_evidence: the rule and the item's type decide; sent back evidence doesn't count. */
export const needsEvidence = (rule: EvidenceRule, type: string) =>
    rule === "all" ? type === "deliverable" || type === "task" : rule === "deliverables" ? type === "deliverable" : false;

export type EvidenceState = "not_needed" | "waiting" | "submitted" | "verified";
export const evidenceState = (rule: EvidenceRule, type: string, evidence: readonly Pick<EvidenceRecord, "status">[]): EvidenceState => {
    const live = evidence.filter((e) => e.status !== "sent_back");
    if (live.some((e) => e.status === "verified")) return "verified";
    if (live.length) return "submitted";
    return needsEvidence(rule, type) ? "waiting" : "not_needed";
};

export const NEEDS_EVIDENCE_MESSAGE = "This needs evidence before it can be Done. Add a file, link, test run or demo first.";

/* ------------------------------ Test plans (M16.04) ------------------------------ */

export type TestCase = {
    id: string;
    planItemId: string;
    title: string;
    steps: string | null;
    expected: string | null;
    requirementId: string | null;
    origin: "manual" | "ai";
    sortOrder: number;
};
export type TestResult = {
    id: string;
    caseId: string | null;
    title: string;
    result: "pass" | "fail" | "blocked";
    note: string | null;
    defectId: string | null;
};
export type TestRun = {
    id: string;
    planItemId: string;
    runBy: string | null;
    passed: number;
    failed: number;
    blocked: number;
    createdAt: string;
    results: TestResult[];
};

/** "18 of 20 passed, 2 defects open" (M16.04 step 4). */
export const runLine = (run: Pick<TestRun, "passed" | "failed" | "blocked"> | null, openDefects: number) => {
    const defects = `${openDefects} ${openDefects === 1 ? "defect" : "defects"} open`;
    if (!run) return `Not tested yet, ${defects}`;
    const total = run.passed + run.failed + run.blocked;
    return `${run.passed} of ${total} passed, ${defects}`;
};

/** A failed case becomes a defect, prefilled (M16.04 step 3). */
export const defectFromFailure = (
    c: Pick<TestCase, "title" | "steps" | "expected" | "requirementId">,
    planItemId: string,
    note: string | null,
): DefectInput => ({
    title: `Failed: ${c.title}`.slice(0, 200),
    steps: c.steps,
    expected: c.expected,
    actual: note,
    severity: "medium",
    planItemId,
    requirementId: c.requirementId,
});

/** AI drafted cases are kept only when they name a linked requirement and have a title (AI rulebook: checked field by field). */
export const checkDraftCases = (
    raw: unknown,
    requirements: readonly { id: string; code: string }[],
): { title: string; steps: string | null; expected: string | null; requirementId: string }[] => {
    const list = Array.isArray((raw as { cases?: unknown })?.cases) ? (raw as { cases: unknown[] }).cases : [];
    const digits = (v: unknown) => Number(String(v ?? "").replace(/\D/g, "")) || null;
    const byNumber = new Map(requirements.map((r) => [digits(r.code), r.id]));
    const out: { title: string; steps: string | null; expected: string | null; requirementId: string }[] = [];
    for (const c of list.slice(0, 40)) {
        const o = c as Record<string, unknown>;
        const title = typeof o.title === "string" ? o.title.trim().slice(0, 300) : "";
        const requirementId = byNumber.get(digits(o.requirement));
        if (!title || !requirementId) continue;
        const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
        out.push({ title, steps: text(o.steps, 4000), expected: text(o.expected, 2000), requirementId });
    }
    return out;
};

/* ------------------------------ UAT sign off (M16.05) ------------------------------ */

export type SignOffRecord = {
    id: string;
    projectId: string;
    planItemIds: string[];
    titles: string[];
    summary: string;
    criticalOpen: number;
    version: number;
    status: "sent" | "approved" | "rejected" | "withdrawn";
    recipients: string[];
    responseBy: string | null;
    responseAt: string | null;
    responseReason: string | null;
    sentBy: string | null;
    sentAt: string;
};

/** What the client reads: per deliverable, the latest run and the open defects. Client defects only by title. */
export const signOffSummary = (
    deliverables: readonly {
        title: string;
        run: Pick<TestRun, "passed" | "failed" | "blocked"> | null;
        openDefects: readonly { number: number; title: string; severity: Severity }[];
    }[],
): string =>
    deliverables
        .map((d) => {
            const lines = [`${d.title}: ${runLine(d.run, d.openDefects.length)}.`];
            for (const x of d.openDefects.slice(0, 10)) lines.push(`  ${defectCode(x.number)} ${SEVERITY_LABELS[x.severity]}: ${x.title}`);
            if (d.openDefects.length > 10) lines.push(`  and ${d.openDefects.length - 10} more`);
            return lines.join("\n");
        })
        .join("\n\n")
        .slice(0, 5000);

/* ------------------------------ Demos (M16.03) ------------------------------ */

export type DemoRecord = {
    id: string;
    projectId: string;
    planItemId: string | null;
    title: string;
    link: string | null;
    filePath: string | null;
    fileName: string | null;
    notes: string | null;
    sharedWith: string[];
    sharedAt: string | null;
    createdBy: string | null;
    createdAt: string;
};
export type DemoFeedback = {
    id: string;
    demoId: string;
    authorId: string | null;
    authorName: string;
    body: string;
    outcome: "noted" | "defect" | "change_request" | null;
    outcomeId: string | null;
    createdAt: string;
};

/** Plain web links only (http or https). */
export const checkLink = (link: string): string | null => {
    try {
        const u = new URL(link.trim());
        return u.protocol === "http:" || u.protocol === "https:" ? null : "Use a web link starting with https://";
    } catch {
        return "That doesn't look like a web link. Paste the full address, starting with https://";
    }
};
