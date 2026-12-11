import type { CSSProperties } from "react";
import { cx } from "@/utils/cx";

/**
 * Views of one page as a grey pill bar of links, each view with its own address (the current one is a white pill).
 * Used by Team, Communication, Progress and Workload.
 */
export const SegmentedLinks = ({
    label,
    items,
    active,
    className,
    style,
}: {
    label: string;
    items: readonly { id: string; label: string; href: string }[];
    active: string;
    className?: string;
    style?: CSSProperties;
}) => (
    <nav className={cx("flex gap-1 rounded-lg bg-secondary p-1", className)} aria-label={label} style={style}>
        {items.map((t) => (
            <a
                key={t.id}
                href={t.href}
                aria-current={t.id === active ? "page" : undefined}
                className={cx(
                    "rounded-md px-3 py-1.5 text-sm font-semibold transition",
                    t.id === active ? "bg-primary text-primary shadow-xs ring-1 ring-secondary" : "text-tertiary hover:text-secondary",
                )}
            >
                {t.label}
            </a>
        ))}
    </nav>
);
