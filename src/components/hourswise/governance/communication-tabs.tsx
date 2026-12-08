import { cx } from "@/utils/cx";

export type CommunicationTab = "log" | "messages" | "stakeholders" | "governance";

/** Communication (project section): Log (M09.01), Messages (M13.05), Stakeholders (M13.04) and Governance (M13.01). */
export const CommunicationTabs = ({ projectId, active, preview = false }: { projectId: string; active: CommunicationTab; preview?: boolean }) => (
    <nav className="flex hw-rise" aria-label="Communication views">
        <div className="flex flex-wrap gap-1 rounded-lg bg-secondary p-1">
            {(
                [
                    ["log", "Log"],
                    ["messages", "Messages"],
                    ["stakeholders", "Stakeholders"],
                    ["governance", "Governance"],
                ] as const
            ).map(([id, label]) => (
                <a
                    key={id}
                    href={preview ? "#" : `/projects/${projectId}/communication${id === "log" ? "" : `?tab=${id}`}`}
                    aria-current={id === active ? "page" : undefined}
                    className={cx(
                        "rounded-md px-3 py-1.5 text-sm font-semibold transition",
                        id === active ? "bg-primary text-primary shadow-xs ring-1 ring-secondary" : "text-tertiary hover:text-secondary",
                    )}
                >
                    {label}
                </a>
            ))}
        </div>
    </nav>
);
