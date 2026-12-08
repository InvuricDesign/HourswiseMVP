import { cx } from "@/utils/cx";

/** Team (project section): Members, Workload (M12.03), Priorities (M09.04), Actions (M09.02) and Gaps (M09.05). */
export const TeamTabs = ({
    projectId,
    active,
    preview = false,
}: {
    projectId: string;
    active: "members" | "workload" | "priorities" | "actions" | "gaps";
    preview?: boolean;
}) => (
    <nav className="mx-auto flex w-full max-w-6xl px-4 pt-6 lg:px-8" aria-label="Team views">
        <div className="flex gap-1 rounded-lg bg-secondary p-1">
            {(
                [
                    ["members", "Members", `/projects/${projectId}/team`],
                    ["workload", "Workload", `/projects/${projectId}/team/workload`],
                    ["priorities", "Priorities", `/projects/${projectId}/team/priorities`],
                    ["actions", "Actions", `/projects/${projectId}/team/actions`],
                    ["gaps", "Gaps", `/projects/${projectId}/team/gaps`],
                ] as const
            ).map(([id, label, href]) => (
                <a
                    key={id}
                    href={preview ? "#" : href}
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
