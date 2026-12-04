"use client";

import type { FC, ReactNode } from "react";
import { cx } from "@/utils/cx";

/**
 * "What this page will look like" previews used by empty states.
 * Ghost shapes only: no fake names or numbers, so nothing reads as real data.
 */

export const Ghost = ({ className }: { className?: string }) => <span className={cx("block rounded-full bg-quaternary", className)} />;

export const GhostProjectCard = ({ tone = "success", className }: { tone?: "success" | "warning" | "error"; className?: string }) => {
    const dot = { success: "bg-success-solid", warning: "bg-warning-solid", error: "bg-error-solid" }[tone];
    return (
        <div className={cx("flex flex-col gap-4 rounded-xl border border-secondary bg-primary p-4", className)}>
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                    <span className="size-8 rounded-lg bg-secondary" />
                    <div className="flex flex-col gap-1.5">
                        <Ghost className="h-2 w-24" />
                        <Ghost className="h-2 w-14 bg-secondary" />
                    </div>
                </div>
                <span className={cx("size-2 rounded-full opacity-60", dot)} />
            </div>
            <div className="flex flex-col gap-2">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                    <span className="block h-full w-3/5 rounded-full bg-quaternary" />
                </div>
                <div className="flex justify-between">
                    <Ghost className="h-2 w-16 bg-secondary" />
                    <Ghost className="h-2 w-10 bg-secondary" />
                </div>
            </div>
        </div>
    );
};

/** A ghost table: header plus rows, for list pages (projects, people). */
export const GhostTable = ({ rows = 5, avatar = false }: { rows?: number; avatar?: boolean }) => (
    <div className="overflow-hidden rounded-xl border border-secondary bg-primary">
        <div className="flex items-center gap-6 border-b border-secondary bg-secondary px-5 py-3">
            <Ghost className="h-2 w-24 bg-tertiary" />
            <Ghost className="ml-auto h-2 w-14 bg-tertiary" />
            <Ghost className="h-2 w-16 bg-tertiary" />
            <Ghost className="h-2 w-12 bg-tertiary" />
        </div>
        {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="flex items-center gap-6 border-b border-secondary px-5 py-4 last:border-b-0">
                <div className="flex items-center gap-3">
                    <span className={cx("size-8 bg-secondary", avatar ? "rounded-full" : "rounded-lg")} />
                    <div className="flex flex-col gap-1.5">
                        <Ghost className={cx("h-2", ["w-32", "w-24", "w-40", "w-28", "w-36"][i % 5])} />
                        <Ghost className="h-2 w-16 bg-secondary" />
                    </div>
                </div>
                <Ghost className="ml-auto h-5 w-16 bg-secondary" />
                <div className="hidden h-1.5 w-24 overflow-hidden rounded-full bg-secondary sm:block">
                    <span className={cx("block h-full rounded-full bg-quaternary", ["w-3/4", "w-1/3", "w-1/2", "w-5/6", "w-2/5"][i % 5])} />
                </div>
                <Ghost className="h-2 w-12 bg-secondary" />
            </div>
        ))}
    </div>
);

/** A ghost report document card. */
export const GhostReportCard = () => (
    <div className="flex flex-col gap-4 rounded-xl border border-secondary bg-primary p-5">
        <div className="flex items-center justify-between">
            <Ghost className="h-2.5 w-32" />
            <Ghost className="h-5 w-14 bg-secondary" />
        </div>
        <div className="flex h-16 items-end gap-1.5">
            {[40, 65, 50, 80, 60, 90, 70].map((h, i) => (
                <span key={i} className="flex-1 rounded-sm bg-secondary" style={{ height: `${h}%` }} />
            ))}
        </div>
        <div className="flex flex-col gap-1.5">
            <Ghost className="h-2 w-full bg-secondary" />
            <Ghost className="h-2 w-4/5 bg-secondary" />
        </div>
    </div>
);

/**
 * Empty state that shows a faded preview of the filled page with a message on top.
 * Use it for every first time page: it explains what will live here, not just that it's empty.
 */
export const PreviewEmptyState = ({
    icon: Icon,
    title,
    description,
    actions,
    preview,
}: {
    icon: FC<{ className?: string }>;
    title: string;
    description: string;
    actions?: ReactNode;
    preview: ReactNode;
}) => (
    <div className="relative isolate hw-rise overflow-hidden rounded-2xl" style={{ animationDelay: "60ms" }}>
        <div aria-hidden className="pointer-events-none opacity-90 select-none">
            {preview}
        </div>
        <div className="absolute inset-0 bg-linear-to-b from-white/20 via-white/75 to-white" />
        <div className="absolute inset-0 flex items-center justify-center p-6">
            <div className="flex max-w-md flex-col items-center gap-5 text-center">
                <span className="flex size-12 items-center justify-center rounded-xl bg-primary text-fg-brand-primary shadow-md ring-1 ring-secondary">
                    <Icon className="size-6" />
                </span>
                <div className="flex flex-col gap-1.5">
                    <h2 className="font-display text-xl font-semibold text-primary">{title}</h2>
                    <p className="text-md text-tertiary">{description}</p>
                </div>
                {actions && <div className="flex flex-wrap items-center justify-center gap-3">{actions}</div>}
            </div>
        </div>
    </div>
);
