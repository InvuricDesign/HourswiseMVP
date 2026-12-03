"use client";

import { ArrowRight, Check, ChevronSelectorVertical, File06, HelpCircle, Plus, SearchMd, Settings01, Stars02, UploadCloud02 } from "@untitledui/icons";
import { HourswiseLogo } from "@/components/hourswise/logo";
import { cx } from "@/utils/cx";
import { CHECKLIST, CHECKLIST_DONE, GhostProjectCard, NAV, USER, WORKSPACE, greeting } from "./shared";

/**
 * Direction B: "Brand forward".
 * Deep violet sidebar carries the brand; the page opens with a soft gradient wash and
 * one confident, AI-first action. Most expressive of the three.
 */
export function DirectionB() {
    return (
        <div className="flex min-h-dvh bg-primary font-body">
            <aside className="sticky top-0 flex h-dvh w-[264px] shrink-0 flex-col bg-brand-950 px-3 py-5 text-white">
                <div className="px-2.5 pb-6">
                    <HourswiseLogo className="h-[22px] text-white" />
                </div>

                <button className="mb-5 flex items-center gap-2.5 rounded-xl bg-white/[0.06] px-2.5 py-2 text-left ring-1 ring-white/10 transition hover:bg-white/10">
                    <span className="hw-gradient flex size-8 items-center justify-center rounded-lg font-display text-sm font-semibold text-white">I</span>
                    <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-white">{WORKSPACE.name}</p>
                        <p className="text-xs text-brand-200">{WORKSPACE.plan} workspace</p>
                    </div>
                    <ChevronSelectorVertical className="size-4 text-brand-300" />
                </button>

                <nav className="flex flex-col gap-1">
                    {NAV.map((item) => {
                        const active = item.href === "/home";
                        return (
                            <a
                                key={item.label}
                                href="#"
                                className={cx(
                                    "relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition",
                                    active ? "bg-white/10 text-white" : "text-brand-200 hover:bg-white/[0.06] hover:text-white",
                                )}
                            >
                                {active && <span className="hw-gradient absolute top-2 bottom-2 -left-3 w-[3px] rounded-r-full" />}
                                <item.icon className={cx("size-5", active ? "text-white" : "text-brand-300")} />
                                {item.label}
                            </a>
                        );
                    })}
                </nav>

                <div className="mt-auto flex flex-col gap-1">
                    {[
                        { label: "Help", icon: HelpCircle },
                        { label: "Settings", icon: Settings01 },
                    ].map((i) => (
                        <a key={i.label} href="#" className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-brand-200 hover:bg-white/[0.06]">
                            <i.icon className="size-5 text-brand-300" />
                            {i.label}
                        </a>
                    ))}
                    <div className="mt-3 flex items-center gap-3 border-t border-white/10 px-1 pt-4">
                        <span className="flex size-9 items-center justify-center rounded-full bg-white/10 text-xs font-semibold text-white ring-1 ring-white/15">
                            {USER.initials}
                        </span>
                        <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-white">{USER.name}</p>
                            <p className="truncate text-xs text-brand-200">{USER.email}</p>
                        </div>
                    </div>
                </div>
            </aside>

            <main className="relative min-w-0 flex-1 overflow-hidden">
                {/* Soft gradient wash behind the hero */}
                <div
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0 top-0 h-[460px]"
                    style={{
                        background:
                            "radial-gradient(60% 80% at 15% 0%, rgb(130 1 255 / 0.10), transparent 70%), radial-gradient(50% 70% at 85% 10%, rgb(219 1 255 / 0.08), transparent 70%)",
                    }}
                />

                <header className="relative flex h-16 items-center justify-between px-10">
                    <div className="flex w-80 items-center gap-2 rounded-xl bg-primary/70 px-3 py-2 text-sm text-quaternary ring-1 ring-secondary backdrop-blur">
                        <SearchMd className="size-4" /> Search projects, people, documents
                    </div>
                    <span className="flex size-9 items-center justify-center rounded-full bg-primary text-xs font-semibold text-secondary ring-1 ring-secondary">
                        {USER.initials}
                    </span>
                </header>

                <div className="relative mx-auto flex max-w-5xl flex-col gap-12 px-10 pt-10 pb-16">
                    <div className="hw-rise flex flex-col gap-3">
                        <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-primary px-3 py-1 text-xs font-medium text-brand-secondary ring-1 ring-brand-200">
                            <span className="size-1.5 rounded-full bg-brand-solid" /> Your workspace is ready
                        </span>
                        <h1 className="font-display text-[44px] leading-[52px] font-semibold tracking-[-0.025em] text-primary">
                            {greeting()}, {USER.firstName}.
                            <br />
                            <span className="hw-gradient-text">Let's start your first project.</span>
                        </h1>
                    </div>

                    {/* AI first drop zone */}
                    <section className="hw-rise hw-glow flex flex-col gap-6 rounded-2xl bg-primary p-2" style={{ animationDelay: "60ms" }}>
                        <div className="flex flex-col items-center gap-4 rounded-xl border-[1.5px] border-dashed border-brand-200 bg-brand-50/60 px-8 py-10 text-center">
                            <span className="hw-gradient flex size-12 items-center justify-center rounded-xl text-white shadow-md">
                                <UploadCloud02 className="size-6" />
                            </span>
                            <div className="flex flex-col gap-1">
                                <h2 className="font-display text-xl font-semibold text-primary">Drop your SOW or PRD here</h2>
                                <p className="text-sm text-tertiary">
                                    Hourswise reads it and drafts scope, deliverables, dates and team. You review everything before it's saved.
                                </p>
                            </div>
                            <div className="flex items-center gap-3">
                                <button className="hw-gradient flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white shadow-md transition hover:opacity-95">
                                    <Stars02 className="size-4" /> Choose files
                                </button>
                                <button className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-secondary shadow-xs ring-1 ring-primary transition hover:bg-primary_hover">
                                    Set up manually instead
                                </button>
                            </div>
                            <p className="flex items-center gap-1.5 text-xs text-quaternary">
                                <File06 className="size-3.5" /> PDF, DOCX or TXT up to 20 MB
                            </p>
                        </div>
                    </section>

                    {/* Steps as a horizontal track */}
                    <section className="hw-rise flex flex-col gap-4" style={{ animationDelay: "120ms" }}>
                        <div className="flex items-center justify-between">
                            <h2 className="font-display text-lg font-semibold text-primary">Getting started</h2>
                            <span className="text-sm text-tertiary">
                                {CHECKLIST_DONE} of {CHECKLIST.length} done
                            </span>
                        </div>
                        <ol className="grid grid-cols-1 gap-3 md:grid-cols-4">
                            {CHECKLIST.map((c, i) => (
                                <li
                                    key={c.title}
                                    className={cx("flex flex-col gap-3 rounded-xl p-4 ring-1", c.done ? "bg-brand-50/60 ring-brand-200" : "bg-primary ring-secondary")}
                                >
                                    <span
                                        className={cx(
                                            "flex size-7 items-center justify-center rounded-full text-xs font-semibold",
                                            c.done ? "bg-brand-solid text-white" : "bg-secondary text-tertiary",
                                        )}
                                    >
                                        {c.done ? <Check className="size-3.5" /> : i + 1}
                                    </span>
                                    <div>
                                        <p className="text-sm font-semibold text-primary">{c.title}</p>
                                        <p className="text-xs leading-5 text-tertiary">{c.optional ? `Optional. ${c.description}` : c.description}</p>
                                    </div>
                                </li>
                            ))}
                        </ol>
                    </section>

                    <section className="hw-rise flex flex-col gap-4" style={{ animationDelay: "180ms" }}>
                        <div className="flex items-center justify-between">
                            <div>
                                <h2 className="font-display text-lg font-semibold text-primary">Your projects</h2>
                                <p className="text-sm text-tertiary">Each project shows its health, blockers and today's check-ins at a glance.</p>
                            </div>
                            <button className="flex items-center gap-1 text-sm font-semibold text-brand-secondary">
                                <Plus className="size-4" /> New project <ArrowRight className="size-4" />
                            </button>
                        </div>
                        <div className="relative">
                            <div className="grid grid-cols-1 gap-4 opacity-60 md:grid-cols-3">
                                <GhostProjectCard tone="success" />
                                <GhostProjectCard tone="warning" />
                                <GhostProjectCard tone="error" />
                            </div>
                            <div className="pointer-events-none absolute inset-0 bg-linear-to-b from-transparent to-white" />
                        </div>
                    </section>
                </div>
            </main>
        </div>
    );
}
