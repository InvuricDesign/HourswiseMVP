import type { ReactNode } from "react";
import { Check, Stars02 } from "@untitledui/icons";
import { HourswiseLogo } from "@/components/hourswise/logo";

/**
 * Layout for every signed out page (W01 TF01).
 * Left: the form on white. Right: the calm canvas with a quiet preview of the product,
 * so the first thing people see already feels like Hourswise.
 */
export const AuthLayout = ({ children }: { children: ReactNode }) => (
    <div className="flex min-h-dvh bg-primary">
        <div className="flex w-full flex-col px-6 py-8 sm:px-12 lg:w-[52%] lg:px-16 xl:px-24">
            <a href="/log-in" aria-label="Hourswise">
                <HourswiseLogo className="h-6" />
            </a>
            <main className="flex flex-1 items-center py-12">
                <div className="mx-auto w-full max-w-[400px] hw-rise">{children}</div>
            </main>
            <footer className="text-sm text-quaternary">© {new Date().getFullYear()} Hourswise</footer>
        </div>

        <aside className="relative hidden flex-1 overflow-hidden bg-secondary lg:m-2 lg:flex lg:rounded-2xl" aria-hidden>
            <div
                className="absolute inset-0"
                style={{
                    background:
                        "radial-gradient(70% 60% at 20% 10%, rgb(130 1 255 / 0.10), transparent 70%), radial-gradient(60% 50% at 90% 90%, rgb(219 1 255 / 0.08), transparent 70%)",
                }}
            />
            <div className="relative flex w-full flex-col justify-between p-12 xl:p-16">
                <div className="flex flex-col gap-3">
                    <p className="font-display text-[32px] leading-10 font-semibold tracking-[-0.02em] text-primary">
                        Run every project
                        <br />
                        <span className="hw-gradient-text">without chasing updates.</span>
                    </p>
                    <p className="max-w-md text-md text-tertiary">
                        Hourswise sits alongside Jira, Slack and Teams, pulls the state of every project into one place, and does the follow ups for you.
                    </p>
                </div>

                {/* A quiet preview of the product: ghost shapes, no fake data */}
                <div className="relative mx-auto w-full max-w-lg">
                    <div className="rounded-2xl border border-secondary bg-primary p-5 shadow-xl">
                        <div className="flex items-center justify-between">
                            <span className="h-2.5 w-28 rounded-full bg-quaternary" />
                            <span className="inline-flex items-center gap-1 rounded-full bg-brand-primary px-2 py-0.5 text-xs font-medium text-brand-secondary">
                                <Stars02 className="size-3" /> Daily brief
                            </span>
                        </div>
                        <div className="mt-5 flex flex-col gap-3">
                            {[
                                ["bg-success-solid", "w-40"],
                                ["bg-warning-solid", "w-32"],
                                ["bg-error-solid", "w-36"],
                            ].map(([dot, w], i) => (
                                <div key={i} className="flex items-center gap-3 rounded-xl border border-secondary p-3">
                                    <span className="size-8 rounded-lg bg-secondary" />
                                    <div className="flex flex-1 flex-col gap-1.5">
                                        <span className={`h-2 rounded-full bg-quaternary ${w}`} />
                                        <span className="h-2 w-20 rounded-full bg-secondary" />
                                    </div>
                                    <span className={`size-2 rounded-full opacity-70 ${dot}`} />
                                </div>
                            ))}
                        </div>
                    </div>
                    <div className="absolute -right-6 -bottom-6 flex items-center gap-2 rounded-xl border border-secondary bg-primary px-3.5 py-2.5 shadow-lg">
                        <span className="flex size-6 items-center justify-center rounded-full bg-success-solid text-white">
                            <Check className="size-3.5" />
                        </span>
                        <span className="text-sm font-medium text-secondary">Check-ins collected</span>
                    </div>
                </div>

                <div className="flex flex-col gap-2.5">
                    {["Daily check-ins without another tool to learn", "Plans, risks and changes in one place", "AI drafts, you decide"].map((t) => (
                        <p key={t} className="flex items-center gap-2.5 text-sm text-secondary">
                            <span className="flex size-5 items-center justify-center rounded-full bg-brand-primary text-fg-brand-primary">
                                <Check className="size-3" />
                            </span>
                            {t}
                        </p>
                    ))}
                </div>
            </div>
        </aside>
    </div>
);

/** Heading block used at the top of every auth form. */
export const AuthHeading = ({ title, description }: { title: string; description?: ReactNode }) => (
    <div className="mb-8 flex flex-col gap-2">
        <h1 className="font-display text-[30px] leading-[38px] font-semibold tracking-[-0.02em] text-primary">{title}</h1>
        {description && <p className="text-md text-tertiary">{description}</p>}
    </div>
);
