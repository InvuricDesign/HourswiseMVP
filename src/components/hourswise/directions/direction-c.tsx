"use client";

import { ArrowUp, Calendar, Check, File06, HelpCircle, Paperclip, Plus, SearchMd, Settings01, Stars02, Users01 } from "@untitledui/icons";
import { HourswiseMark } from "@/components/hourswise/logo";
import { cx } from "@/utils/cx";
import { CHECKLIST, NAV, USER, WORKSPACE, greeting } from "./shared";

/**
 * Direction C: "Editorial focus".
 * A slim icon rail gives the page all the room. Large type, one conversational
 * starting point (drop a document or just type), lots of white space. Calm and modern.
 */
export function DirectionC() {
    return (
        <div className="flex min-h-dvh bg-primary font-body">
            <aside className="sticky top-0 flex h-dvh w-[72px] shrink-0 flex-col items-center border-r border-secondary py-5">
                <HourswiseMark className="h-6" />
                <span className="mt-6 flex size-9 items-center justify-center rounded-lg bg-primary font-display text-sm font-semibold text-secondary ring-1 ring-secondary" title={WORKSPACE.name}>
                    I
                </span>
                <nav className="mt-6 flex flex-col items-center gap-1.5">
                    <a href="#" title="Search" className="flex size-10 items-center justify-center rounded-lg text-fg-quaternary transition hover:bg-primary_hover">
                        <SearchMd className="size-5" />
                    </a>
                    {NAV.map((item) => {
                        const active = item.href === "/home";
                        return (
                            <a
                                key={item.label}
                                href="#"
                                title={item.label}
                                className={cx(
                                    "flex size-10 items-center justify-center rounded-lg transition",
                                    active ? "bg-brand-primary text-fg-brand-primary" : "text-fg-quaternary hover:bg-primary_hover hover:text-fg-tertiary",
                                )}
                            >
                                <item.icon className="size-5" />
                            </a>
                        );
                    })}
                </nav>
                <div className="mt-auto flex flex-col items-center gap-1.5">
                    <a href="#" title="Help" className="flex size-10 items-center justify-center rounded-lg text-fg-quaternary hover:bg-primary_hover">
                        <HelpCircle className="size-5" />
                    </a>
                    <a href="#" title="Settings" className="flex size-10 items-center justify-center rounded-lg text-fg-quaternary hover:bg-primary_hover">
                        <Settings01 className="size-5" />
                    </a>
                    <span className="mt-2 flex size-9 items-center justify-center rounded-full bg-tertiary text-xs font-semibold text-secondary">{USER.initials}</span>
                </div>
            </aside>

            <main className="min-w-0 flex-1">
                <header className="flex h-16 items-center justify-between px-12">
                    <p className="text-sm text-tertiary">
                        <span className="font-medium text-secondary">{WORKSPACE.name}</span> / Home
                    </p>
                    <p className="text-sm text-quaternary">{new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</p>
                </header>

                <div className="mx-auto flex max-w-3xl flex-col gap-14 px-12 pt-20 pb-20">
                    <div className="hw-rise flex flex-col gap-4 text-center">
                        <h1 className="font-display text-[56px] leading-[64px] font-medium tracking-[-0.035em] text-primary">
                            {greeting()}, {USER.firstName}
                        </h1>
                        <p className="text-lg text-tertiary">What are we running today?</p>
                    </div>

                    {/* Conversational starting point */}
                    <section className="hw-rise flex flex-col gap-4" style={{ animationDelay: "60ms" }}>
                        <div className="rounded-2xl border border-primary bg-primary p-2 shadow-lg transition focus-within:border-brand">
                            <div className="px-4 pt-3 pb-8 text-lg text-placeholder">Drop an SOW or PRD, or describe the project in a sentence…</div>
                            <div className="flex items-center justify-between px-2 pb-1">
                                <div className="flex items-center gap-1">
                                    <button className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-tertiary transition hover:bg-primary_hover">
                                        <Paperclip className="size-4" /> Attach documents
                                    </button>
                                    <span className="mx-1 h-4 w-px bg-border-secondary" />
                                    <span className="inline-flex items-center gap-1 px-2 text-xs font-medium text-brand-secondary">
                                        <Stars02 className="size-3.5" /> AI drafts, you review
                                    </span>
                                </div>
                                <button className="hw-gradient flex size-9 items-center justify-center rounded-lg text-white shadow-sm" aria-label="Start">
                                    <ArrowUp className="size-5" />
                                </button>
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-center gap-2">
                            {[
                                { label: "Client project from an SOW", icon: File06 },
                                { label: "Internal project", icon: Users01 },
                                { label: "Set up manually", icon: Plus },
                            ].map((c) => (
                                <button
                                    key={c.label}
                                    className="flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm text-secondary ring-1 ring-secondary transition hover:bg-primary_hover"
                                >
                                    <c.icon className="size-4 text-fg-quaternary" /> {c.label}
                                </button>
                            ))}
                        </div>
                    </section>

                    {/* What happens next: typographic, no boxes */}
                    <section className="hw-rise flex flex-col gap-6 border-t border-secondary pt-10" style={{ animationDelay: "120ms" }}>
                        <p className="text-xs font-semibold tracking-[0.08em] text-quaternary uppercase">Your setup</p>
                        <ol className="grid grid-cols-1 gap-x-10 gap-y-7 md:grid-cols-2">
                            {CHECKLIST.map((c, i) => (
                                <li key={c.title} className="flex gap-4">
                                    <span
                                        className={cx(
                                            "w-11 shrink-0 font-display text-[28px] leading-8 font-medium tracking-tight",
                                            c.done ? "hw-gradient-text" : "text-quaternary",
                                        )}
                                    >
                                        {c.done ? <Check className="mt-1 size-6 text-fg-brand-primary" /> : `0${i + 1}`}
                                    </span>
                                    <div>
                                        <p className={cx("font-display text-md font-semibold", c.done ? "text-quaternary" : "text-primary")}>{c.title}</p>
                                        <p className="text-sm text-tertiary">{c.optional ? `Optional. ${c.description}` : c.description}</p>
                                    </div>
                                </li>
                            ))}
                        </ol>
                    </section>

                    <section className="hw-rise flex items-center gap-4 rounded-2xl bg-secondary px-6 py-5" style={{ animationDelay: "180ms" }}>
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-fg-brand-primary shadow-xs">
                            <Calendar className="size-5" />
                        </span>
                        <p className="text-sm text-tertiary">
                            <span className="font-semibold text-primary">Once a project is running,</span> this page becomes your daily brief: what changed overnight,
                            who's blocked, and which check-ins are still pending.
                        </p>
                    </section>
                </div>
            </main>
        </div>
    );
}
