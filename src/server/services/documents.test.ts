/**
 * Spec B, M06 Documents and Requirements: versions, read state, the summary with corrections, gaps,
 * questions, requirements and coverage, checked without a network. The database side is checked in
 * supabase/checks/20261209120000_documents_and_requirements.sql.
 */
import { checkFile, unreadableReason } from "../../lib/files";
import { type Reading, readingSchema } from "../domain/document-reading";
import {
    type ProjectDocument,
    aiParts,
    blockingGaps,
    coverage,
    fallbackQuestion,
    newGapsFrom,
    newRequirementsFrom,
    questionsAsText,
    readStateOf,
    requirementCode,
    sameNameDocument,
    sortGaps,
    summaryParts,
} from "../domain/documents";
import { ok } from "../result";
import { DocumentService } from "./document-service";
import { ReadingService } from "./reading-service";

let failed = 0;
const assert = (c: boolean, m: string) => {
    if (!c) {
        failed++;
        console.error("FAIL", m);
        process.exitCode = 1;
    } else console.log("ok", m);
};

const reading = (over: Partial<Reading> = {}): Reading => readingSchema.parse({ isProjectDocument: true, documentKind: "sow", ...over });
const version = (id: string, n: number, path = `c1/p1/${id}.pdf`) => ({
    id,
    version: n,
    fileName: "SOW.pdf",
    mimeType: "application/pdf",
    sizeBytes: 100,
    storagePath: path,
    note: null,
    uploadedBy: "u1",
    uploadedByName: "Ankit",
    createdAt: `2026-12-0${n}T00:00:00Z`,
});
const doc = (id: string, versions: ReturnType<typeof version>[], over: Partial<ProjectDocument> = {}): ProjectDocument => ({
    id,
    projectId: "p1",
    title: "SOW.pdf",
    docType: "sow",
    visibility: "internal",
    fromClient: false,
    createdBy: "u1",
    createdAt: "2026-12-01T00:00:00Z",
    deletedAt: null,
    versions,
    ...over,
});

/* ------------------------------ Files and versions ------------------------------ */

assert(
    checkFile("plan.xlsx", 10) === null && checkFile("deck.pptx", 10) === null && checkFile("photo.jpg", 10) === null,
    "Excel, PowerPoint and images are accepted (Product Definition 8.5)",
);
assert(checkFile("big.pdf", 51 * 1024 * 1024)?.includes("50 MB") === true, "over 50 MB is rejected with the reason");
assert(checkFile("tool.exe", 10)?.includes("isn't a supported type") === true, "unsupported types are rejected with the reason");
assert(checkFile("big.pdf", 30 * 1024 * 1024, 20)?.includes("20 MB") === true, "a plan with a lower file size limit is respected");
assert(
    unreadableReason("budget.xlsx") !== null && unreadableReason("sow.pdf") === null && unreadableReason("scan.png") === null,
    "spreadsheets can't be read by AI yet; PDFs and images can",
);

const sow = doc("d1", [version("v2", 2), version("v1", 1)]);
assert(sameNameDocument("sow.PDF", [sow])?.id === "d1", "same name (any case) offers new version or keep both");
assert(sameNameDocument("PRD.pdf", [sow]) === null, "a different name is just added");

assert(readStateOf(sow, []).state === "not_read", "never read: Not read");
assert(readStateOf(sow, [{ documentId: "v2", storagePath: "x", outcome: "read" }]).state === "read", "current version read: Read");
assert(
    readStateOf(sow, [{ documentId: "v1", storagePath: "x", outcome: "read" }]).state === "outdated",
    "an older version was read: the summary is Outdated (M06.02)",
);
const restored = doc("d1", [version("v3", 3, "c1/p1/v1.pdf"), version("v2", 2), version("v1", 1)]);
assert(
    readStateOf(restored, [{ documentId: "v1", storagePath: "c1/p1/v1.pdf", outcome: "read" }]).state === "read",
    "restoring an old version reuses its reading (same file)",
);

/* ------------------------------ Summary (M06.04) ------------------------------ */

const r1 = reading({
    scopeSummary: { value: "Field app and portal.", where: "page 2", confidence: "high" },
    budgets: [{ amount: 48000, currency: "EUR", asWritten: "EUR 48,000", where: "page 7", confidence: "high" }],
    deliverables: [{ text: "Field app", where: "page 3" }],
});
const parts = aiParts([{ fileName: "SOW.pdf", reading: r1 }]);
assert(parts.scope?.kind === "text" && parts.scope.source === "SOW.pdf, page 2", "each part keeps its source (document and page)");
assert(parts.budget?.kind === "list" && parts.budget.items[0].text === "EUR 48,000", "budget as written");

const correction = {
    part: "budget" as const,
    value: { kind: "list" as const, items: [{ text: "EUR 50,000", source: "Checked by PM" }] },
    aiValue: parts.budget,
    correctedAt: "",
    correctedBy: "u1",
};
const same = summaryParts(parts, [correction]).find((p) => p.part === "budget")!;
assert(
    same.checkedByPm && same.conflict === null && same.value === correction.value,
    "a PM correction stays and is marked checked when the reading didn't change it",
);
const newer = aiParts([
    { fileName: "SOW.pdf", reading: reading({ budgets: [{ amount: 52000, currency: "EUR", asWritten: "EUR 52,000", where: "page 7", confidence: "high" }] }) },
]);
const changed = summaryParts(newer, [correction]).find((p) => p.part === "budget")!;
assert(changed.conflict !== null && changed.conflict.ai !== null, "a new reading that contradicts the correction shows both for the PM to choose");

/* ------------------------------ Gaps (M06.05, M06.06) ------------------------------ */

const gapReading = reading({
    gaps: [
        { type: "conflicting", text: "Two fees are given.", where: ["section 5", "section 9"], importance: "important" },
        { type: "missing", text: "No hosting owner.", where: [], importance: "blocks_start" },
    ],
});
const fresh = newGapsFrom(gapReading, "SOW.pdf", [{ text: "two fees are GIVEN" }]);
assert(fresh.length === 1 && fresh[0].text === "No hosting owner." && fresh[0].sources[0] === "SOW.pdf", "gaps already on the project are not added twice");
const conflict = newGapsFrom(gapReading, "SOW.pdf", []);
assert(conflict[0].sources.length === 2 && conflict[0].sources[1] === "SOW.pdf, section 9", "a conflicting gap carries both sources");

const g = (id: string, importance: "blocks_start" | "important" | "minor", status: "open" | "suggested" | "resolved" | "dismissed") => ({
    id,
    importance,
    status,
    createdAt: `2026-12-0${id}`,
});
const sorted = sortGaps([g("1", "minor", "open"), g("2", "blocks_start", "suggested"), g("3", "blocks_start", "open"), g("4", "important", "resolved")]);
assert(sorted.map((x) => x.id).join(",") === "3,1,2,4", "open before suggested, blocks start first, resolved last");
assert(
    blockingGaps([g("1", "blocks_start", "open"), g("2", "blocks_start", "dismissed"), g("3", "blocks_start", "suggested")]) === 2,
    "the overview count of gaps that block start",
);

assert(
    fallbackQuestion({ type: "conflicting", text: "Two fees are given." }) === "Our documents disagree here: Two fees are given. Which is correct?",
    "without AI, a plain question per gap",
);
const text = questionsAsText(
    [
        { topic: "Budget", questions: [{ question: "Which fee is right?" }] },
        { topic: "Dates", questions: [{ question: "When do we start?" }] },
    ],
    "Flick Connect",
);
assert(text.includes("Budget\n1. Which fee is right?") && text.includes("Dates\n2. When do we start?"), "copied questions are grouped by topic and numbered");

/* ------------------------------ Requirements (M06.07) ------------------------------ */

const dupReading = reading({
    requirements: [
        { text: "Offline mode for a full shift", priority: "must", where: "B.1" },
        { text: "Offline mode for a full shift.", priority: "must", where: "B.11" },
        { text: "Export to CSV", priority: null, where: "B.2" },
    ],
});
const reqs = newRequirementsFrom(dupReading, "SOW.pdf", []);
assert(reqs.length === 2 && reqs[0].priority === "must" && reqs[1].priority === "should", "duplicated requirements are listed once; no priority means Should");
assert(requirementCode(1) === "R01" && requirementCode(12) === "R12", "IDs R01, R02");
const cov = coverage([
    { id: "a", suggested: false, taskIds: ["t1"] },
    { id: "b", suggested: false, taskIds: [] },
    { id: "c", suggested: true, taskIds: [] },
]);
assert(
    cov.line === "1 of 2 requirements have tasks. 1 has none." && cov.without.join() === "b",
    "coverage line counts kept requirements; clicking shows the ones without tasks",
);

/* ------------------------------ DocumentService ------------------------------ */

(async () => {
    const user = { id: "u1", email: "a@x.com", emailVerified: true, fullName: "Ankit" } as never;
    const company = { id: "c1", name: "Invuric", role: "admin", settings: {} } as never;

    const make = (
        opts: {
            docs?: ProjectDocument[];
            ai?: boolean;
            restricted?: { documentId: string; title: string; docType: "contract"; versionId: string; createdAt: string }[];
        } = {},
    ) => {
        const calls = {
            ai: 0,
            versions: [] as string[],
            created: [] as string[],
            gaps: [] as string[],
            reqs: [] as string[],
            uploads: 0,
            projectUpdate: null as unknown,
        };
        let docs = opts.docs ?? [];
        const saved: {
            id: string;
            documentId: string | null;
            storagePath: string;
            fileName: string;
            outcome: "read";
            reading: Reading;
            reason: null;
            createdAt: string;
        }[] = [];
        const gaps: { id: string; text: string; status: string; type: "missing"; sources: string[]; importance: "important"; createdAt: string }[] = [];
        const corrections: { part: string; value: unknown; aiValue: unknown }[] = [];
        const repo = {
            list: async () => docs,
            restrictedSources: async () => opts.restricted ?? [],
            find: async (id: string) => docs.find((d) => d.id === id) ?? null,
            canUpload: async () => true,
            canManage: async () => true,
            create: async (input: { title: string }) => {
                calls.created.push(input.title);
                return ok({ documentId: "new", versionId: "nv" });
            },
            addVersion: async (documentId: string) => {
                calls.versions.push(documentId);
                return ok({ versionId: "nv", version: 3 });
            },
            gaps: async () => gaps,
            requirements: async () => [],
            addGaps: async (_p: string, _c: string, _u: string, g: { text: string; status: string }[]) => {
                calls.gaps.push(...g.map((x) => `${x.text}:${x.status}`));
                return ok([]);
            },
            addRequirements: async (_p: string, _c: string, _u: string, r: { statement: string; suggested: boolean }[]) => {
                calls.reqs.push(...r.map((x) => `${x.statement}:${x.suggested ? "suggested" : "kept"}`));
                return ok([]);
            },
            updateGap: async () => ok(null),
            corrections: async () => corrections,
            saveCorrection: async (_p: string, _c: string, c: { part: string; value: unknown; aiValue: unknown }) => {
                corrections.push(c);
                return ok(null);
            },
            comparison: async () => null,
        };
        const readingsRepo = {
            readingsForProject: async () => saved,
            readingByPath: async (path: string) => saved.find((s) => s.storagePath === path) ?? null,
            saveReading: async (r: { documentId: string | null; storagePath: string; fileName: string; reading: Reading }) => {
                saved.push({
                    id: `r${saved.length}`,
                    documentId: r.documentId,
                    storagePath: r.storagePath,
                    fileName: r.fileName,
                    outcome: "read",
                    reading: r.reading,
                    reason: null,
                    createdAt: "",
                });
                return ok({ id: `r${saved.length}` });
            },
        };
        const ai = {
            status: async () => (opts.ai === false ? { available: false, reason: "disabled", message: "AI is off." } : { available: true }),
            askJSON: async (ctx: { feature: string }) => {
                calls.ai++;
                if (ctx.feature === "client_questions")
                    return { ok: true, data: { groups: [{ topic: "Budget", questions: [{ gapId: "g1", question: "Which fee is right?" }] }] } };
                return {
                    ok: true,
                    data: reading({
                        gaps: [{ type: "missing", text: "No hosting owner.", where: [], importance: "important" }],
                        requirements: [{ text: "Offline mode", priority: "must", where: "B.1" }],
                    }),
                };
            },
        };
        const reader = { load: async (f: { fileName: string }) => ({ ok: true, doc: { name: f.fileName, kind: "text", text: "x" } }) };
        const projects = {
            findById: async () => ({ id: "p1", companyId: "c1", startDate: "2027-01-04", endDate: "2027-04-30", documentUploaders: null }),
            update: async (_id: string, patch: unknown) => {
                calls.projectUpdate = patch;
                return ok(null);
            },
        };
        const storage = {
            upload: async (_c: string, _f: string, file: File) => (
                calls.uploads++,
                ok({ path: `c1/p1/${file.name}`, fileName: file.name, mimeType: "application/pdf", sizeBytes: file.size })
            ),
            remove: async () => ok(null),
        };
        const limits = { check: async () => ({ allowed: true, limit: 50, message: null }) };
        const history = { recordEvent: async () => undefined, recordPatch: async () => undefined };
        const readings = new ReadingService(readingsRepo as never, reader as never, ai as never);
        const svc = new DocumentService(
            repo as never,
            projects as never,
            { load: async () => ({ items: [], dependencies: [] }) } as never,
            storage as never,
            reader as never,
            readings,
            ai as never,
            limits as never,
            history as never,
        );
        return { svc, calls, setDocs: (d: ProjectDocument[]) => (docs = d), gaps, saved };
    };

    const file = (name: string, size = 10) => new File([new Uint8Array(size)], name);

    const dup = make({ docs: [sow] });
    const asked = await dup.svc.upload(user, company, "p1", file("SOW.pdf"));
    assert(asked.ok && asked.data.kind === "duplicate" && dup.calls.uploads === 0, "a duplicate name asks first and uploads nothing yet");
    const asVersion = await dup.svc.upload(user, company, "p1", file("SOW.pdf"), { asVersionOf: "d1" });
    assert(asVersion.ok && asVersion.data.kind === "version" && dup.calls.versions[0] === "d1", "Upload as a new version: the old one becomes Superseded");
    const both = await dup.svc.upload(user, company, "p1", file("SOW.pdf"), { keepBoth: true });
    assert(both.ok && both.data.kind === "added" && dup.calls.created.includes("SOW.pdf"), "Keep both adds a separate document");
    const tooBig = await dup.svc.upload(user, company, "p1", file("huge.pdf", 0));
    assert(!tooBig.ok, "an empty or unsupported file is rejected; the others still upload");

    const reads = make({ docs: [doc("d1", [version("v1", 1)]), doc("d2", [version("v9", 1, "c1/p1/prd.pdf")], { title: "PRD.pdf", docType: "prd" })] });
    const first = await reads.svc.read(user, company, "p1", ["d1", "d2"]);
    assert(first.ok && first.data.read === 2 && reads.calls.ai === 2, "Read with AI: one AI run per document");
    assert(
        reads.calls.gaps.every((x) => x.endsWith(":suggested")) && reads.calls.reqs.includes("Offline mode:suggested"),
        "gaps and requirements from the reading come in as Suggested",
    );
    const again = await reads.svc.read(user, company, "p1", ["d1", "d2"]);
    assert(again.ok && again.data.read === 0 && reads.calls.ai === 2, "reading again with no new version costs nothing");
    reads.setDocs([doc("d1", [version("v2", 2), version("v1", 1)]), doc("d2", [version("v9", 1, "c1/p1/prd.pdf")], { title: "PRD.pdf", docType: "prd" })]);
    const outdated = await reads.svc.summary("p1");

    // Ankit, 8 Dec 2026: a restricted SOW gives its scope to the PM who can't open it; the file stays closed.
    const closed = make({ restricted: [{ documentId: "dr", title: "Contract", docType: "contract", versionId: "vr", createdAt: "" }] });
    closed.saved.push({
        id: "rr",
        documentId: "vr",
        storagePath: "c1/p1/contract.pdf",
        fileName: "Contract",
        outcome: "read",
        reading: reading({ scopeSummary: { value: "A booking app", where: "page 1", confidence: "high" } }),
        reason: null,
        createdAt: "",
    });
    const closedSummary = await closed.svc.summary("p1");
    const closedFor = await closed.svc.summaryFor("p1", null);
    const closedChoices = await closed.svc.readChoices("p1");
    assert(
        JSON.stringify(closedSummary.parts).includes("A booking app") &&
            closedSummary.readDocuments[0]?.closed === true &&
            closedFor.documents[0]?.closed === true &&
            closedChoices.length === 0,
        "a restricted document's scope still reaches the summary and plan for someone who can't open it; it is never offered to read again",
    );
    assert(outdated.outdated.length === 1 && outdated.outdated[0].documentId === "d1", "a new SOW version marks the summary Outdated");
    const readAgain = await reads.svc.read(user, company, "p1", ["d1", "d2"]);
    assert(readAgain.ok && readAgain.data.read === 1 && reads.calls.ai === 3, "Read again reads only the changed document");

    const off = make({ docs: [doc("d1", [version("v1", 1)])], ai: false });
    const offRead = await off.svc.read(user, company, "p1", ["d1"]);
    assert(!offRead.ok && offRead.error.message === "AI is off." && off.calls.ai === 0, "AI off: a plain message, nothing is lost");
    const offQuestions = await off.svc.draftQuestions(user, company, "p1", ["g1"]);
    assert(!offQuestions.ok, "questions need at least one open gap");
    off.gaps.push({ id: "g1", text: "No hosting owner.", status: "open", type: "missing", sources: [], importance: "important", createdAt: "" });
    const manual = await off.svc.draftQuestions(user, company, "p1", ["g1"]);
    assert(
        manual.ok && !manual.data.byAi && manual.data.groups[0].questions[0].question === "Could you tell us this: No hosting owner?",
        "without AI the questions are written by rule",
    );

    const withAi = make({ docs: [] });
    withAi.gaps.push(
        { id: "g1", text: "Two fees.", status: "open", type: "missing", sources: [], importance: "important", createdAt: "" },
        { id: "g2", text: "No hosting owner.", status: "suggested", type: "missing", sources: [], importance: "important", createdAt: "" },
    );
    const drafted = await withAi.svc.draftQuestions(user, company, "p1", ["g1", "g2"]);
    const all = drafted.ok ? drafted.data.groups.flatMap((g) => g.questions.map((q) => q.gapId)) : [];
    assert(drafted.ok && drafted.data.byAi && all.length === 2 && all.includes("g2"), "AI drafts one question per gap; a gap AI skipped still gets one");

    const resolve = make();
    const bad = await resolve.svc.resolveGap(user, "p1", "g1", { answer: "Agreed on a call", target: "end_date", value: "2026-12-01" });
    assert(!bad.ok && resolve.calls.projectUpdate === null, "resolving with an end date before the start is refused");
    const good = await resolve.svc.resolveGap(user, "p1", "g1", { answer: "Launch moves to 14 May", target: "end_date", value: "2027-05-14" });
    assert(
        good.ok && JSON.stringify(resolve.calls.projectUpdate) === JSON.stringify({ endDate: "2027-05-14" }),
        "a resolved gap about the launch date updates the project end date",
    );

    console.log(failed ? `\n${failed} document checks failed` : "\nall document checks passed");
})();
