import { normaliseItem } from "@/server/domain/plan";
import type { RiskItem } from "@/server/domain/risk";
import type { RegisterView } from "@/server/services/execution-services";
import { RiskService } from "@/server/services/execution-services";
import { P } from "./project-samples";

/** Sample register for the design gallery (Spec C Part 1). Invented names; nothing is sent. */
const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const ahead = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const U = { asha: "u1", dev: "u2", priya: "u3" };
const T = { design: "t-design", build: "t-build", qa: "t-qa", copy: "t-copy" };

const items = [
    normaliseItem({ id: "ph", type: "phase", title: "Delivery" }),
    normaliseItem({
        id: T.design,
        type: "task",
        title: "Checkout page design",
        parentId: "ph",
        startDate: ahead(-6),
        endDate: ahead(2),
        ownerId: U.priya,
        status: "blocked",
        percentComplete: 60,
    }),
    normaliseItem({ id: T.build, type: "task", title: "Build checkout", parentId: "ph", startDate: ahead(3), endDate: ahead(12), ownerId: U.dev }),
    normaliseItem({ id: T.qa, type: "task", title: "QA round 1", parentId: "ph", startDate: ahead(13), endDate: ahead(16), ownerId: U.dev }),
    normaliseItem({ id: T.copy, type: "task", title: "Help centre copy", parentId: "ph", startDate: ahead(-2), endDate: ahead(8), ownerId: U.asha }),
];
const deps = [
    { id: "d1", predecessorId: T.design, successorId: T.build },
    { id: "d2", predecessorId: T.build, successorId: T.qa },
];
const base = {
    projectId: P.flick,
    description: null,
    outcome: null,
    targetDate: null,
    closedAt: null,
    createdBy: U.asha,
    waitingOnUserId: null,
    waitingOnText: null,
    likelihood: null,
    impact: null,
    severity: null,
    waitingOn: null,
    ownerId: null,
    origin: "manual" as const,
    linkedItemIds: [],
};
const risks: RiskItem[] = [
    {
        ...base,
        id: "r1",
        type: "blocker",
        title: "Waiting for Flick's brand assets",
        status: "open",
        severity: "medium",
        waitingOn: "client",
        waitingOnText: "Charito at Flick",
        ownerId: U.priya,
        origin: "task",
        linkedItemIds: [T.design],
        openedAt: day(4),
        createdAt: day(4),
    },
    {
        ...base,
        id: "r2",
        type: "risk",
        title: "The payment vendor may not finish their API in time",
        status: "open",
        likelihood: "high",
        impact: "high",
        ownerId: U.dev,
        targetDate: ahead(10),
        openedAt: day(9),
        createdAt: day(9),
    },
    {
        ...base,
        id: "r3",
        type: "issue",
        title: "Staging server is down",
        status: "mitigating",
        severity: "high",
        ownerId: U.dev,
        openedAt: day(1),
        createdAt: day(1),
    },
    {
        ...base,
        id: "r4",
        type: "risk",
        title: "Copy review may take longer over the holidays",
        status: "open",
        likelihood: "medium",
        impact: "low",
        ownerId: U.asha,
        openedAt: day(3),
        createdAt: day(3),
    },
    {
        ...base,
        id: "r5",
        type: "blocker",
        title: "Need the test card numbers",
        status: "resolved",
        severity: "low",
        outcome: "Vendor sent them on Monday",
        ownerId: U.dev,
        linkedItemIds: [T.qa],
        openedAt: day(12),
        closedAt: day(10),
        createdAt: day(12),
    },
];

export const registerSample = (empty = false): RegisterView => ({
    items: empty ? [] : RiskService.assess(risks, { items, dependencies: deps }, {}, new Date().toISOString().slice(0, 10), 2),
    canManage: true,
    canWork: true,
    members: [
        { userId: U.asha, name: "Asha Rao" },
        { userId: U.dev, name: "Dev Mehta" },
        { userId: U.priya, name: "Priya Nair" },
    ],
    clients: [{ userId: "client-paul", name: "Paul Grant" }],
    tasks: items.filter((i) => i.type !== "phase").map((i) => ({ id: i.id, title: i.title, type: i.type })),
    redAfterDays: 2,
});
