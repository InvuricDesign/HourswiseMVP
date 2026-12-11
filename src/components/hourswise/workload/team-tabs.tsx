import { SegmentedLinks } from "@/components/hourswise/segmented-links";

/** Team (project section): Members, Workload (M12.03), Priorities (M09.04), Actions (M09.02) and Gaps (M09.05). */
export const TeamTabs = ({
    projectId,
    active,
    preview = false,
}: {
    projectId: string;
    active: "members" | "workload" | "priorities" | "actions" | "gaps";
    preview?: boolean;
}) => {
    const base = `/projects/${projectId}/team`;
    const tabs = [
        { id: "members", label: "Members", href: base },
        { id: "workload", label: "Workload", href: `${base}/workload` },
        { id: "priorities", label: "Priorities", href: `${base}/priorities` },
        { id: "actions", label: "Actions", href: `${base}/actions` },
        { id: "gaps", label: "Gaps", href: `${base}/gaps` },
    ];
    return (
        <div className="mx-auto flex w-full max-w-6xl px-4 pt-6 lg:px-8">
            <SegmentedLinks label="Team views" active={active} items={tabs.map((t) => ({ ...t, href: preview ? "#" : t.href }))} />
        </div>
    );
};
