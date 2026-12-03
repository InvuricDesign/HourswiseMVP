"use client";

import { ArrowRight, Check, ChevronSelectorVertical, Edit05, HelpCircle, Plus, SearchMd, Settings01, Stars02, UploadCloud02 } from "@untitledui/icons";
import { HourswiseLogo } from "@/components/hourswise/logo";
import { cx } from "@/utils/cx";
import { CHECKLIST, CHECKLIST_DONE, GhostProjectCard, NAV, USER, WORKSPACE, greeting } from "./shared";

/**
 * Direction A: "Calm canvas".
 * Quiet grey canvas, the page floats on it as one white sheet. Inspired by premium
 * B2B tools: restrained, precise, the brand appears only where it matters (AI).
 */
export function DirectionA() {
    return (
        <div className="flex min-h-dvh bg-secondary font-body">
            {/* Sidebar sits directly on the canvas */}
            <aside className="sticky top-0 flex h-dvh w-64 shrink-0 flex-col px-3 py-4">
                <div className="px-2.5 pt-1 pb-5">
                    <HourswiseLogo className="h-[22px]" />
                </div>

                <button className="mb-3 flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition hover:bg-primary_hover">
                    <span className="flex size-7 items-center justify-center rounded-md bg-brand-solid font-display text-xs font-semibold text-white">I</span>
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold text-primary">{WORKSPACE.name}</span>
                    <ChevronSelectorVertical className="size-4 text-fg-quaternary" />
                </button>

                <button className="mb-4 flex items-center gap-2 rounded-lg border border-secondary bg-primary px-2.5 py-1.5 text-sm text-quaternary shadow-xs transition hover:border-primary">
                    <SearchMd className="size-4" />
                    <span className="flex-1 text-left">Search</span>
                    <kbd className="rounded border border-secondary px-1.5 font-body text-[11px] text-quaternary">⌘K</kbd>
                </button>

                <nav className="flex flex-col gap-0.5">
                    {NAV.map((item) => {
                        const active = item.href === "/home";
                        return (
                            <a
                                key={item.label}
                                href="#"
                                className={cx(
                                    "group flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition",
                                    active ? "bg-primary text-primary shadow-xs ring-1 ring-secondary" : "text-tertiary hover:bg-primary_hover hover:text-secondary",
                                )}
                            >
                                <item.icon className={cx("size-[18px]", active ? "text-fg-brand-primary" : "text-fg-quaternary group-hover:text-fg-tertiary")} />
                                {item.label}
                            </a>
                        );
                    })}
                </nav>

                <div className="mt-7 flex items-center justify-between px-2.5">
                    <span className="text-xs font-medium text-quaternary">Projects</span>
                    <Plus className="size-4 text-fg-quaternary" />
                </div>
                <p className="mt-2 px-2.5 text-xs leading-5 text-quaternary">Your projects will be listed here.</p>

                <div className="mt-auto flex flex-col gap-0.5">
                    {[
                        { label: "Help", icon: HelpCircle },
                        { label: "Settings", icon: Settings01 },
                    ].map((i) => (
                        <a key={i.label} href="#" className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-tertiary hover:bg-primary_hover">
                            <i.icon className="size-[18px] text-fg-quaternary" />
                            {i.label}
                        </a>
                    ))}
                    <div className="mt-3 flex items-center gap-2.5 rounded-lg px-2 py-2">
                        <span className="flex size-8 items-center justify-center rounded-full bg-tertiary text-xs font-semibold text-secondary">{USER.initials}</span>
                        <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-primary">{USER.name}</p>
                            <p className="truncate text-xs text-tertiary">{USER.email}</p>
                        </div>
                    </div>
                </div>
            </aside>

            {/* The page: one white sheet floating on the canvas */}
            <main className="min-w-0 flex-1 py-2 pr-2">
                <div className="min-h-[calc(100dvh-16px)] rounded-xl border border-secondary bg-primary shadow-xs">
                    <header className="flex h-14 items-center justify-between border-b border-secondary px-8">
                        <span className="text-sm font-medium text-tertiary">Home</span>
                        <button className="flex items-center gap-1.5 rounded-lg bg-brand-solid px-3 py-1.5 text-sm font-semibold text-white shadow-xs transition hover:bg-brand-solid_hover">
                            <Plus className="size-4" /> New project
                        </button>
                    </header>

                    <div className="mx-auto flex max-w-5xl flex-col gap-10 px-8 pt-12 pb-16">
                        <div className="hw-rise flex flex-col gap-2">
                            <h1 className="font-display text-[32px] leading-10 font-semibold tracking-[-0.02em] text-primary">
                                {greeting()}, {USER.firstName}
                            </h1>
                            <p className="text-md text-tertiary">Let's get your first project running. It takes about two minutes.</p>
                        </div>

                        <div className="hw-rise grid grid-cols-1 gap-5 lg:grid-cols-[1fr_320px]" style={{ animationDelay: "60ms" }}>
                            {/* Start a project */}
                            <section className="flex rounded-xl border border-secondary bg-primary p-1.5">
                                <div className="grid flex-1 grid-cols-1 gap-1.5 md:grid-cols-2">
                                    <button className="group relative flex flex-col justify-between gap-10 overflow-hidden rounded-lg bg-secondary p-5 text-left ring-1 ring-transparent transition hover:ring-brand">
                                        <div className="flex items-start justify-between">
                                            <span className="hw-gradient flex size-10 items-center justify-center rounded-lg text-white shadow-sm">
                                                <UploadCloud02 className="size-5" />
                                            </span>
                                            <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-brand-secondary ring-1 ring-secondary">
                                                <Stars02 className="size-3" /> AI drafts it
                                            </span>
                                        </div>
                                        <div className="flex flex-col gap-1">
                                            <h3 className="font-display text-lg font-semibold text-primary">Upload SOW or PRD</h3>
                                            <p className="text-sm text-tertiary">We read your documents and draft the project for you to review.</p>
                                        </div>
                                        <ArrowRight className="absolute right-5 bottom-5 size-5 text-fg-quaternary transition group-hover:translate-x-0.5 group-hover:text-fg-brand-primary" />
                                    </button>
                                    <button className="group relative flex flex-col justify-between gap-10 rounded-lg p-5 text-left ring-1 ring-secondary transition hover:bg-primary_hover">
                                        <span className="flex size-10 items-center justify-center rounded-lg bg-primary text-fg-secondary shadow-xs ring-1 ring-secondary">
                                            <Edit05 className="size-5" />
                                        </span>
                                        <div className="flex flex-col gap-1">
                                            <h3 className="font-display text-lg font-semibold text-primary">Set up manually</h3>
                                            <p className="text-sm text-tertiary">Name, dates and client. Add documents whenever you have them.</p>
                                        </div>
                                        <ArrowRight className="absolute right-5 bottom-5 size-5 text-fg-quaternary transition group-hover:translate-x-0.5" />
                                    </button>
                                </div>
                            </section>

                            {/* Getting started */}
                            <section className="flex flex-col rounded-xl border border-secondary p-5">
                                <div className="flex items-center justify-between">
                                    <h2 className="font-display text-sm font-semibold text-primary">Getting started</h2>
                                    <span className="text-xs font-medium text-tertiary">
                                        {CHECKLIST_DONE} of {CHECKLIST.length}
                                    </span>
                                </div>
                                <div className="mt-3 h-1 overflow-hidden rounded-full bg-secondary">
                                    <span className="block h-full rounded-full bg-brand-solid" style={{ width: `${(CHECKLIST_DONE / CHECKLIST.length) * 100}%` }} />
                                </div>
                                <ul className="mt-4 flex flex-col gap-3.5">
                                    {CHECKLIST.map((c) => (
                                        <li key={c.title} className="flex gap-3">
                                            <span
                                                className={cx(
                                                    "mt-0.5 flex size-[18px] shrink-0 items-center justify-center rounded-full",
                                                    c.done ? "bg-brand-solid text-white" : "ring-[1.5px] ring-border-primary ring-inset",
                                                )}
                                            >
                                                {c.done && <Check className="size-3" />}
                                            </span>
                                            <div className="min-w-0">
                                                <p className={cx("text-sm font-medium", c.done ? "text-quaternary line-through" : "text-primary")}>
                                                    {c.title}
                                                    {c.optional && <span className="ml-1.5 text-xs font-normal text-quaternary">Optional</span>}
                                                </p>
                                                {!c.done && <p className="text-xs text-tertiary">{c.description}</p>}
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        </div>

                        {/* Preview of what Home becomes */}
                        <section className="hw-rise flex flex-col gap-4" style={{ animationDelay: "120ms" }}>
                            <div className="flex items-end justify-between">
                                <div>
                                    <h2 className="font-display text-md font-semibold text-primary">Needs your attention</h2>
                                    <p className="text-sm text-tertiary">Health, blockers and missing check-ins across projects will collect here.</p>
                                </div>
                            </div>
                            <div className="relative">
                                <div className="grid grid-cols-1 gap-4 opacity-70 md:grid-cols-3">
                                    <GhostProjectCard tone="success" />
                                    <GhostProjectCard tone="warning" />
                                    <GhostProjectCard tone="error" />
                                </div>
                                <div className="pointer-events-none absolute inset-0 bg-linear-to-b from-transparent via-white/40 to-white" />
                            </div>
                        </section>
                    </div>
                </div>
            </main>
        </div>
    );
}
