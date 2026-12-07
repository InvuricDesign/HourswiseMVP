"use client";

import type { ReactNode } from "react";
import { Check, Plus } from "@untitledui/icons";
import { PageFrame } from "@/components/hourswise/app-shell";
import { StartComposer } from "@/components/hourswise/home/start-composer";
import { GhostProjectCard } from "@/components/hourswise/previews";
import { cx } from "@/utils/cx";

/**
 * Home for a workspace with no projects yet.
 * Direction A shell, with direction C's greeting and conversational start box,
 * plus A's "Needs your attention" preview and getting started checklist.
 */

export type SetupProgress = {
    workspaceName: string;
    hasProject: boolean;
    hasTeammates: boolean;
    hasIntegration: boolean;
};

const greetingFor = (date: Date) => {
    const h = date.getHours();
    return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};

export const HomeFirstVisit = ({
    firstName,
    progress,
    aiAvailable = true,
    aiOffNote,
    canCreateProjects = true,
    hrefFor = (h: string) => h,
    banner,
}: {
    firstName: string | null;
    progress: SetupProgress;
    aiAvailable?: boolean;
    aiOffNote?: string;
    /** M02.06: people who can't create projects don't see Create project. */
    canCreateProjects?: boolean;
    hrefFor?: (href: string) => string;
    /** Shown above the greeting, such as the "You've joined" card for invited people (M01.07). */
    banner?: ReactNode;
}) => {
    const steps = [
        { title: "Create your workspace", description: `${progress.workspaceName} is ready.`, done: true, href: "/settings" },
        { title: "Start your first project", description: "Upload an SOW or set it up manually.", done: progress.hasProject, href: "/projects/new" },
        { title: "Invite your team", description: "They answer check-ins from a link.", done: progress.hasTeammates, href: "/people?invite=1" },
    ];
    const doneCount = steps.filter((s) => s.done).length;

    return (
        <PageFrame
            title="Home"
            hideHeading
            actions={
                canCreateProjects ? (
                    <a
                        href={hrefFor("/projects/new")}
                        className="flex items-center gap-1.5 rounded-lg bg-brand-solid px-3 py-1.5 text-sm font-semibold text-white shadow-xs outline-focus-ring transition hover:bg-brand-solid_hover focus-visible:outline-2"
                    >
                        <Plus className="size-4" /> New project
                    </a>
                ) : undefined
            }
            className="gap-14 pt-14 lg:pt-20"
        >
            {/* Greeting and start box (from direction C) */}
            <section className="mx-auto flex w-full max-w-3xl flex-col gap-8">
                {banner}
                <div className="flex hw-rise flex-col gap-3 text-center">
                    <h1 className="font-display text-[40px] leading-[48px] font-medium tracking-[-0.03em] text-primary lg:text-[52px] lg:leading-[60px]">
                        {greetingFor(new Date())}
                        {firstName ? `, ${firstName}` : ""}
                    </h1>
                    <p className="text-lg text-tertiary">What are we running today?</p>
                </div>
                <div className="hw-rise" style={{ animationDelay: "60ms" }}>
                    {canCreateProjects && <StartComposer aiAvailable={aiAvailable} aiOffNote={aiOffNote} hrefFor={hrefFor} />}
                </div>
            </section>

            {/* Attention preview and checklist (from direction A) */}
            <section className="grid hw-rise grid-cols-1 gap-5 lg:grid-cols-[1fr_340px]" style={{ animationDelay: "120ms" }}>
                <div className="flex flex-col gap-4 rounded-xl border border-secondary p-5">
                    <div>
                        <h2 className="font-display text-md font-semibold text-primary">Needs your attention</h2>
                        <p className="text-sm text-tertiary">Health, blockers and missing check-ins across your projects will collect here.</p>
                    </div>
                    <div className="relative">
                        <div className="grid grid-cols-1 gap-3 opacity-70 sm:grid-cols-2">
                            <GhostProjectCard tone="warning" />
                            <GhostProjectCard tone="error" />
                            <GhostProjectCard tone="success" className="hidden sm:flex" />
                            <GhostProjectCard tone="success" className="hidden sm:flex" />
                        </div>
                        <div className="pointer-events-none absolute inset-0 bg-linear-to-b from-transparent via-white/50 to-white" />
                        <p className="absolute inset-x-0 bottom-3 text-center text-sm font-medium text-tertiary">Nothing needs you yet</p>
                    </div>
                </div>

                <div className="flex flex-col rounded-xl border border-secondary p-5">
                    <div className="flex items-center justify-between">
                        <h2 className="font-display text-md font-semibold text-primary">Getting started</h2>
                        <span className="text-xs font-medium text-tertiary">
                            {doneCount} of {steps.length}
                        </span>
                    </div>
                    <div
                        className="mt-3 h-1 overflow-hidden rounded-full bg-secondary"
                        role="progressbar"
                        aria-valuenow={doneCount}
                        aria-valuemin={0}
                        aria-valuemax={steps.length}
                        aria-label="Setup progress"
                    >
                        <span className="block h-full rounded-full bg-brand-solid transition-all" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
                    </div>
                    <ul className="mt-4 flex flex-col gap-1">
                        {steps.map((s) => (
                            <li key={s.title}>
                                <a
                                    href={hrefFor(s.href)}
                                    className="-mx-2 flex gap-3 rounded-lg px-2 py-2 outline-focus-ring transition hover:bg-primary_hover focus-visible:outline-2"
                                >
                                    <span
                                        className={cx(
                                            "mt-0.5 flex size-[18px] shrink-0 items-center justify-center rounded-full",
                                            s.done ? "bg-brand-solid text-white" : "ring-[1.5px] ring-border-primary ring-inset",
                                        )}
                                    >
                                        {s.done && <Check className="size-3" />}
                                    </span>
                                    <span className="min-w-0">
                                        <span className={cx("block text-sm font-medium", s.done ? "text-quaternary line-through" : "text-primary")}>
                                            {s.title}
                                        </span>
                                        {!s.done && <span className="block text-xs text-tertiary">{s.description}</span>}
                                    </span>
                                </a>
                            </li>
                        ))}
                    </ul>
                </div>
            </section>
        </PageFrame>
    );
};
