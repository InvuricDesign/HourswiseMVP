import { parseAIPlan } from "./ai-plan-parser";

let failed = 0;
const assert = (cond: unknown, label: string) => {
    if (cond) console.log("ok", label);
    else {
        failed++;
        console.log("FAIL", label);
    }
};

const messy = {
    phases: [
        {
            title: "Discovery",
            items: [
                {
                    key: "d1",
                    type: "task",
                    title: "Kickoff",
                    basis: "suggested",
                    sourceRequirement: "should be ignored",
                    startOffsetWorkdays: 0,
                    durationWorkdays: 2.5,
                    dependsOn: [],
                },
                {
                    key: "d2",
                    type: "Deliverable",
                    title: "Requirements",
                    basis: "document",
                    sourceRequirement: "x".repeat(500),
                    startOffsetWorkdays: "3",
                    durationWorkdays: 4,
                    dependsOn: ["d1", "missing", "d2"],
                },
                { key: "d3", type: "milestone", title: "", startOffsetWorkdays: 7, durationWorkdays: 0 },
                { key: "d1", type: "milestone", title: "Sign off", basis: "document", startOffsetWorkdays: -4, durationWorkdays: 9, dependsOn: ["d2"] },
            ],
        },
        { name: "Build", tasks: [{ name: "Develop pages", duration: 10, start: 8 }] },
        { title: "Empty phase", items: [] },
    ],
    assumptions: ["Team of three", "", 42],
};

const plan = parseAIPlan(messy)!;
assert(plan, "messy plan parses");
assert(plan.phases.length === 2, "empty phase dropped: " + plan.phases.length);
const [kick, req, sign] = plan.phases[0].items;
assert(plan.phases[0].items.length === 3 && plan.dropped === 1, "nameless item dropped, others kept");
assert(kick.durationWorkdays === 3, "2.5 days rounds to 3");
assert(kick.sourceRequirement === null, "suggested items carry no requirement");
assert(req.type === "deliverable", "type is case insensitive");
assert(req.startOffsetWorkdays === 3, "numeric strings accepted");
assert(req.sourceRequirement!.length <= 300, "long quotes trimmed");
assert(JSON.stringify(req.dependsOn) === JSON.stringify(["d1"]), "unknown and self links removed: " + JSON.stringify(req.dependsOn));
assert(
    sign.key !== "d1" && sign.startOffsetWorkdays === 0 && sign.durationWorkdays === 0,
    "duplicate key renamed, negative start clamped, milestone is 0 days",
);
assert(sign.sourceRequirement === "From the project documents", "document basis without a quote still counts as from documents");
assert(
    plan.phases[1].title === "Build" && plan.phases[1].items[0].durationWorkdays === 10 && plan.phases[1].items[0].startOffsetWorkdays === 8,
    "alternate field names understood",
);
assert(plan.assumptions.length === 2, "blank assumptions dropped");
assert(parseAIPlan({ phases: [{ title: "x", items: [] }] }) === null, "plan with no items is unusable");
assert(parseAIPlan("nonsense") === null, "non objects are unusable");

if (failed) process.exit(1);
