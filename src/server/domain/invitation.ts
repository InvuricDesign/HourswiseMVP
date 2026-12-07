/** Invitations and join requests (Spec A, M01.06 and M01.09). */

export type InvitationStatus = "sent" | "accepted" | "declined" | "expired" | "revoked" | "removed" | "not_found" | "workspace_gone";

export type Invitation = {
    status: InvitationStatus;
    kind: "internal" | "client";
    email: string;
    role: "admin" | "member" | "leadership" | null;
    clientRole: "executive" | "project_member" | null;
    workspaceId: string | null;
    workspaceName: string | null;
    workspaceLogo: string | null;
    clientOrgName: string | null;
    inviterName: string | null;
    projects: string[];
    hasAccount: boolean;
};

export type InvitationOutcome =
    | { ok: true; kind: "internal" | "client"; companyId: string; already: boolean }
    | { ok: false; reason: "not_found" | "wrong_account" | "removed" | "expired" | "declined" | "revoked" | string };

export type JoinRequest = {
    id: string;
    companyId: string;
    companyName: string;
    status: "pending" | "approved" | "declined" | "cancelled" | "expired";
    createdAt: string;
    expiresAt: string;
    decidedAt: string | null;
    admins: string[];
    /** What the Admin wrote when declining (Spec A M03.02). */
    declineReason?: string | null;
};

/** Role names as people see them (Product Definition 2). */
export const ROLE_LABELS: Record<string, string> = {
    admin: "Workspace Admin",
    member: "Team Member",
    leadership: "Internal Leadership",
    executive: "Client Executive",
    project_member: "Client Project Member",
};

/** Invite links are random and long; only their hash is stored. Shape check before any lookup. */
export const looksLikeInviteToken = (token: unknown): token is string => typeof token === "string" && /^[A-Za-z0-9_-]{32,64}$/.test(token);
