import { SegmentedLinks } from "@/components/hourswise/segmented-links";

export type CommunicationTab = "log" | "messages" | "stakeholders" | "governance";

const TABS = [
    ["log", "Log"],
    ["messages", "Messages"],
    ["stakeholders", "Stakeholders"],
    ["governance", "Governance"],
] as const;

/** Communication (project section): Log (M09.01), Messages (M13.05), Stakeholders (M13.04) and Governance (M13.01). */
export const CommunicationTabs = ({ projectId, active, preview = false }: { projectId: string; active: CommunicationTab; preview?: boolean }) => (
    <div className="flex hw-rise">
        <SegmentedLinks
            label="Communication views"
            className="flex-wrap"
            active={active}
            items={TABS.map(([id, label]) => ({ id, label, href: preview ? "#" : `/projects/${projectId}/communication${id === "log" ? "" : `?tab=${id}`}` }))}
        />
    </div>
);
