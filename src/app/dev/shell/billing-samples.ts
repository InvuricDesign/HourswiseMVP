import type { StaffWorkspace } from "@/server/ports";
import type { PlanUsageView } from "@/server/services/billing-service";

/** Sample data for Plan and usage and the Hourswise admin screen (Spec D M19) in the design gallery. Nothing is sent. */
const BASE = Math.floor(Date.now() / 86400000) * 86400000;
const day = (n: number) => new Date(BASE + n * 86400000).toISOString().slice(0, 10);

export const planUsageSample = (near = false): PlanUsageView => ({
    planName: "Free",
    limits: [
        { key: "active_projects", limit: 2, used: near ? 2 : 1, remaining: near ? 0 : 1, level: near ? "reached" : "ok" },
        { key: "ai_credits_per_month", limit: near ? 100 : null, used: near ? 86 : 41, remaining: near ? 14 : null, level: near ? "near" : "ok" },
        { key: "internal_members", limit: null, used: 6, remaining: null, level: "ok" },
        { key: "client_users", limit: null, used: 4, remaining: null, level: "ok" },
        { key: "storage_gb", limit: null, used: 0.42, remaining: null, level: "ok" },
        { key: "file_size_mb", limit: 50, used: 0, remaining: null, level: "ok" },
    ],
    ai: {
        periodStart: day(-12),
        nextReset: day(19),
        periods: [
            { start: day(-43), end: day(-12), credits: 63 },
            { start: day(-74), end: day(-43), credits: 38 },
            { start: day(-104), end: day(-74), credits: 12 },
        ],
        byFeature: [
            { feature: "document_reading", credits: 20, runs: 4 },
            { feature: "plan_draft", credits: 10, runs: 2 },
            { feature: "risk_scan", credits: 6, runs: 3 },
            { feature: "project_summary", credits: 5, runs: 5 },
        ],
        byProject: [
            { projectId: "p1", name: "Flick Connect", credits: 27 },
            { projectId: "p2", name: "Lewis Rebrand", credits: 9 },
            { projectId: null, name: null, credits: 5 },
        ],
    },
    changes: near
        ? []
        : [
              {
                  id: "c1",
                  oldPlan: "free",
                  newPlan: "free",
                  oldOverrides: {},
                  newOverrides: { active_projects: 5 },
                  reason: "Early tester: room for five projects during the pilot.",
                  by: null,
                  at: `${day(-20)}T10:00:00Z`,
              },
          ],
    lastRequest: near ? { at: `${day(-1)}T09:00:00Z`, limitKey: "active_projects" } : null,
});

export const staffSample = (): { workspaces: StaffWorkspace[]; plans: { key: string; name: string; limits: Record<string, number | null> }[] } => ({
    plans: [
        {
            key: "free",
            name: "Free",
            limits: { active_projects: 2, ai_credits_per_month: null, internal_members: null, client_users: null, storage_gb: null, file_size_mb: 50 },
        },
    ],
    workspaces: [
        {
            id: "w1",
            name: "Invuric Technologies",
            planKey: "free",
            overrides: { active_projects: 5 },
            createdAt: `${day(-40)}T08:00:00Z`,
            deleted: false,
            usage: { active_projects: 4, ai_credits_per_month: 41, internal_members: 6, client_users: 4, storage_gb: 0.42 },
        },
        {
            id: "w2",
            name: "Northwind Studio",
            planKey: "free",
            overrides: {},
            createdAt: `${day(-9)}T08:00:00Z`,
            deleted: false,
            usage: { active_projects: 2, ai_credits_per_month: 12, internal_members: 2, client_users: 0, storage_gb: 0.01 },
        },
    ],
});
