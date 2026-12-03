"use client";

import type { FC } from "react";
import { BarChartSquare02, Folder, Home03, Users01, Zap } from "@untitledui/icons";
import { cx } from "@/utils/cx";

/**
 * Shared content for the three visual directions (design review only).
 * Same content in every direction, so the comparison is about look and feel.
 */

export type NavEntry = { label: string; href: string; icon: FC<{ className?: string }>; badge?: string };

export const NAV: NavEntry[] = [
    { label: "Home", href: "/home", icon: Home03 },
    { label: "Projects", href: "/projects", icon: Folder },
    { label: "Team", href: "/team", icon: Users01 },
    { label: "Reports", href: "/reports", icon: BarChartSquare02 },
    { label: "Integrations", href: "/integrations", icon: Zap },
];

export const USER = { name: "Ankit Dev Dumra", firstName: "Ankit", email: "ankit@invuric.co", initials: "AD" };
export const WORKSPACE = { name: "Invuric Technologies", plan: "Trial" };

export type ChecklistItem = { title: string; description: string; done: boolean; optional?: boolean };

export const CHECKLIST: ChecklistItem[] = [
    { title: "Create your workspace", description: "Invuric Technologies is ready.", done: true },
    { title: "Start your first project", description: "Upload an SOW or set it up manually.", done: false },
    { title: "Invite your team", description: "They answer check-ins from a link.", done: false },
    { title: "Connect Jira or Slack", description: "Updates flow in on their own.", done: false, optional: true },
];

export const CHECKLIST_DONE = CHECKLIST.filter((c) => c.done).length;

/** A grey placeholder bar used to sketch "what this will look like" previews. */
export const Ghost = ({ className }: { className?: string }) => <span className={cx("block rounded-full bg-quaternary", className)} />;

/** A ghosted project card: shows the shape of a future project without fake data. */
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

export const greeting = (date = new Date()) => {
    const h = date.getHours();
    return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};
