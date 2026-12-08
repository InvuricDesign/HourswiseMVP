/** People, roles and access (Spec A, M03): the rules that need no database. */

export type WorkspaceRole = "admin" | "member" | "leadership";
export type ClientRole = "executive" | "project_member";
export type ProjectRole = "pm" | "member";

export type DirectoryMember = {
    userId: string;
    name: string | null;
    email: string;
    role: WorkspaceRole;
    status: "active" | "deactivated";
    lastActiveAt: string | null;
    joinedAt: string;
    projects: { id: string; name: string; role: "pm" | "member" | "client" }[];
};

export type DirectoryInvite = {
    id: string;
    email: string;
    name: string | null;
    role: WorkspaceRole | null;
    status: "sent" | "expired";
    expiresAt: string;
    createdAt: string;
    invitedBy: string | null;
    mine: boolean;
    projects: { id: string; name: string; role: string | null }[];
};

export type DirectoryRequest = {
    id: string;
    userId: string;
    name: string | null;
    email: string;
    status: "pending" | "approved" | "declined" | "cancelled" | "expired";
    createdAt: string;
    decidedAt: string | null;
    decidedBy: string | null;
};

export type Directory = { members: DirectoryMember[]; invites: DirectoryInvite[]; requests: DirectoryRequest[] };

export type EmailState = "new" | "member" | "deactivated" | "client_user" | "invited";

export type ClientOrg = {
    id: string;
    name: string;
    website: string | null;
    domain: string | null;
    logoUrl: string | null;
    internalNotes: string | null;
    holidays: { day: string; name: string }[];
    archivedAt: string | null;
    projects: { id: string; name: string; status: string }[];
    peopleCount: number;
};

export type ClientPerson = {
    membershipId: string;
    userId: string;
    name: string | null;
    email: string;
    role: ClientRole;
    approver: boolean;
    joinedAt: string;
    projects: { id: string; name: string }[];
};

export type ClientInvite = {
    id: string;
    email: string;
    name: string | null;
    role: ClientRole;
    approver: boolean;
    status: "sent" | "expired";
    createdAt: string;
    mine: boolean;
    canManage: boolean;
    projects: { id: string; name: string }[];
};

export type TeamMember = {
    userId: string;
    name: string | null;
    email: string;
    role: "pm" | "member" | "client";
    clientRole: ClientRole | null;
    approver: boolean;
    membershipId: string | null;
    active: boolean;
    /** A Team Member the PM let edit the plan (M07.04, Ankit 8 Dec 2026). */
    canEditPlan: boolean;
};

export type TeamCandidate = { userId: string; name: string; email: string; kind: "internal" | "client"; role: string; approver?: boolean };

export type Team = { canManage: boolean; members: TeamMember[]; candidates: TeamCandidate[] };

/* ----------------------------------- Emails ----------------------------------- */

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Several emails at once, separated by commas, semicolons, spaces or new lines (M03.01). Duplicates count once. */
export function parseEmailList(text: string): { valid: string[]; invalid: string[] } {
    const seen = new Set<string>();
    const valid: string[] = [];
    const invalid: string[] = [];
    for (const raw of text.split(/[\s,;]+/)) {
        // "Priya Shah <priya@flick.io>" pasted from a mail client.
        const value = raw.replace(/^<|>$/g, "").trim().toLowerCase();
        if (!value || seen.has(value)) continue;
        seen.add(value);
        (EMAIL.test(value) && value.length <= 254 ? valid : invalid).push(value);
    }
    return { valid, invalid };
}

export const domainOfEmail = (email: string) => email.trim().toLowerCase().split("@")[1] ?? "";

/** "This email isn't from flick.io" (M03.04): subdomains of the client's domain count as theirs. */
export function emailOutsideClientDomain(email: string, clientDomain: string | null): boolean {
    if (!clientDomain) return false;
    const d = domainOfEmail(email);
    const c = clientDomain.toLowerCase().replace(/^www\./, "");
    return !(d === c || d.endsWith(`.${c}`));
}

/* ---------------------------------- Client names ---------------------------------- */

/** For near matches: case, spaces and common company suffixes (Pvt, Ltd, Inc) don't make a different client. */
export function normaliseClientName(name: string) {
    return name
        .toLowerCase()
        .replace(/[.,]/g, " ")
        .replace(/\b(pvt|private|ltd|limited|inc|llc|llp|gmbh|plc|co|corp|corporation|company)\b/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function editDistance(a: string, b: string, cap = 3): number {
    if (Math.abs(a.length - b.length) > cap) return cap + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const cur = [i];
        let best = i;
        for (let j = 1; j <= b.length; j++) {
            cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            best = Math.min(best, cur[j]);
        }
        if (best > cap) return cap + 1;
        prev = cur;
    }
    return prev[b.length];
}

/** Short names must match exactly: "Lew" and "Lex" are different clients. */
const typosAllowed = (length: number) => (length <= 3 ? 0 : length <= 5 ? 1 : 2);

/**
 * "Did you mean Flick?" (M03.03): an existing client whose name is the same once normalised,
 * starts with the other, or is one or two typos away.
 */
export function nearClientMatch<T extends { name: string }>(name: string, existing: readonly T[]): T | null {
    const n = normaliseClientName(name);
    if (n.length < 2) return null;
    let best: { item: T; score: number } | null = null;
    for (const item of existing) {
        const e = normaliseClientName(item.name);
        if (!e) continue;
        const score =
            e === n ? 0 : e.startsWith(`${n} `) || n.startsWith(`${e} `) ? 1 : editDistance(e, n) <= typosAllowed(Math.min(e.length, n.length)) ? 2 : -1;
        if (score >= 0 && (!best || score < best.score)) best = { item, score };
    }
    return best?.item ?? null;
}

/* ---------------------------------- Plain words ---------------------------------- */

const list = (items: string[]) => (items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** The summary before sending a client invite (M03.04): what this person will see, in plain words. */
export function clientAccessSummary(input: { name: string; clientName: string; role: ClientRole; approver: boolean; projects: string[] }) {
    const who = input.name.trim().split(" ")[0] || "This person";
    const what = "status, timeline, their actions, shared documents and reports";
    const scope =
        input.role === "executive"
            ? `every ${input.clientName} project, now and in future: ${what}`
            : input.projects.length
              ? `${list(input.projects)}: ${what}`
              : "no projects yet. Pick at least one";
    return `${who} will see ${scope}.${input.approver ? ` ${who} can also approve.` : ""} Nothing internal is ever shown.`;
}

/** "12 open tasks, 3 actions, PM of 1 project": what a person leaves behind (M03.07). Tasks and actions come with Spec B and D. */
export function footprintSummary(projects: { role: string; onlyPm: boolean }[]) {
    const led = projects.filter((p) => p.role === "pm").length;
    const on = projects.length;
    if (on === 0) return "Not on any project.";
    const parts = [led ? `PM of ${led} ${led === 1 ? "project" : "projects"}` : null, `on ${on} ${on === 1 ? "project" : "projects"}`].filter(Boolean);
    return `${parts.join(", ")}.`;
}

/** Plain messages for the reasons the database gives (never a code on screen). */
export const ACCESS_MESSAGES: Record<string, string> = {
    not_allowed: "You don't have permission to do that.",
    not_budget_holder: "Only people who see this project's budget can restrict a document or lift the restriction.",
    not_pm: "Only the project's PM can change that.",
    not_yours: "Only the person who uploaded it, or a PM of the project, can change or delete this document.",
    from_client: "The client gave this file, so it stays visible to them.",
    too_late: "This was deleted more than 30 days ago and can't be restored.",
    not_found: "We couldn't find that person or invite. Refresh and try again.",
    invalid_email: "That doesn't look like an email address.",
    invalid_projects: "One of the chosen projects isn't available. Refresh and try again.",
    invalid_role: "Pick a role.",
    invalid_client: "That client isn't available. It may have been archived.",
    projects_required: "Pick at least one project for a Client Project Member.",
    not_your_project: "You can only invite people into projects you manage.",
    pm_members_only: "PMs can invite people as Team Members into their own projects.",
    internal_member: "This person is already in your workspace as a teammate.",
    last_admin: "A workspace needs at least one Admin. Make someone else Admin first.",
    last_pm: "A project always needs a PM. Add another PM first.",
    self: "You can't deactivate yourself. Use Leave workspace instead.",
    needs_pm: "Pick a new PM for each project this person leads alone.",
    leadership_read_only: "Internal Leadership is read only and can't be a PM.",
    not_member: "This person isn't in the workspace or this client any more.",
    already: "Already on this project.",
    active_projects: "This client still has active projects.",
    answered: "Another Admin already answered this request.",
    expired: "This request expired after 7 days.",
    revoked: "This invite was revoked.",
    accepted: "This invite was already accepted.",
};

export const accessMessage = (reason: string | undefined) => ACCESS_MESSAGES[reason ?? ""] ?? "Something went wrong. Try again.";
