"use client";

import { useTransition } from "react";
import { CheckCircle, Eye, LogOut01, MessageChatSquare } from "@untitledui/icons";
import { finishPortalWelcomeAction } from "@/app/(portal)/portal/actions";
import { Button } from "@/components/base/buttons/button";
import { HourswiseLogo } from "@/components/hourswise/logo";
import { GhostProjectCard } from "@/components/hourswise/previews";
import { possessive } from "@/lib/countries";

/**
 * The client portal's first visit (Spec A, M01.11) and a holding page for the portal home,
 * which Spec D (M14) builds: projects, pending actions and requests.
 * The vendor's brand leads; Hourswise is small ("Powered by Hourswise").
 */

type Vendor = { name: string; logoUrl: string | null };

const VendorMark = ({ vendor, size = "size-12" }: { vendor: Vendor; size?: string }) =>
    vendor.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={vendor.logoUrl} alt="" className={`${size} rounded-xl bg-primary object-contain ring-1 ring-secondary`} />
    ) : (
        <span className={`flex ${size} items-center justify-center rounded-xl bg-brand-solid font-display text-lg font-semibold text-white`}>
            {vendor.name.slice(0, 1).toUpperCase()}
        </span>
    );

const PoweredBy = () => (
    <p className="flex items-center justify-center gap-2 text-xs text-quaternary">
        Powered by <HourswiseLogo className="h-3.5 opacity-70" />
    </p>
);

export const PortalWelcome = ({ vendor }: { vendor: Vendor }) => {
    const [pending, startTransition] = useTransition();
    return (
        <div className="flex min-h-dvh flex-col items-center justify-center gap-8 bg-secondary px-4 py-12">
            <div className="flex w-full max-w-lg hw-rise flex-col gap-8 rounded-2xl border border-secondary bg-primary p-8 shadow-sm sm:p-10">
                <VendorMark vendor={vendor} />
                <div className="flex flex-col gap-2">
                    <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">
                        Welcome to {possessive(vendor.name)} project portal.
                    </h1>
                    <p className="text-md text-tertiary">One place for your projects with {vendor.name}.</p>
                </div>
                <ul className="flex flex-col gap-4">
                    {[
                        { icon: Eye, text: "See where your projects stand." },
                        { icon: MessageChatSquare, text: "See what the team needs from you." },
                        { icon: CheckCircle, text: "Acknowledge or approve when asked." },
                    ].map((p) => (
                        <li key={p.text} className="flex items-center gap-3 text-md text-secondary">
                            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-fg-brand-primary shadow-xs ring-1 ring-secondary">
                                <p.icon className="size-5" />
                            </span>
                            {p.text}
                        </li>
                    ))}
                </ul>
                <Button size="lg" isLoading={pending} showTextWhileLoading onClick={() => startTransition(() => finishPortalWelcomeAction())}>
                    View my projects
                </Button>
            </div>
            <PoweredBy />
        </div>
    );
};

const PORTAL_STATUS: Record<string, string> = {
    setup: "Getting started",
    planning: "Planning",
    active: "In progress",
    on_hold: "On hold",
    closed: "Completed",
};
const shortDate = (iso: string | null) =>
    iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "?";

export const PortalHomePlaceholder = ({
    vendor,
    user,
    otherWorkspaces,
    onSwitch,
    onSignOut,
    projects = [],
}: {
    vendor: Vendor;
    user: { name: string; role: string; org: string | null };
    /** Only this person's projects: every project of their organisation for a Client Executive (Spec A M03.04). */
    projects?: { id: string; name: string; status: string; startDate: string | null; endDate: string | null }[];
    otherWorkspaces: { id: string; name: string }[];
    onSwitch: (companyId: string) => Promise<void>;
    onSignOut: () => Promise<void>;
}) => (
    <div className="flex min-h-dvh flex-col bg-secondary">
        <header className="flex items-center justify-between gap-4 px-6 py-4 lg:px-10">
            <div className="flex items-center gap-3">
                <VendorMark vendor={vendor} size="size-8" />
                <span className="font-display text-md font-semibold text-primary">{vendor.name}</span>
            </div>
            <div className="flex items-center gap-3">
                {otherWorkspaces.map((w) => (
                    <form key={w.id} action={onSwitch.bind(null, w.id)}>
                        <Button type="submit" size="sm" color="secondary">
                            Open {w.name}
                        </Button>
                    </form>
                ))}
                <span className="hidden text-right text-sm sm:block">
                    <span className="block font-semibold text-primary">{user.name}</span>
                    <span className="block text-xs text-tertiary">
                        {user.role}
                        {user.org ? `, ${user.org}` : ""}
                    </span>
                </span>
                <form action={onSignOut}>
                    <button type="submit" aria-label="Sign out" className="rounded-md p-2 text-fg-quaternary transition hover:bg-primary_hover">
                        <LogOut01 className="size-4" />
                    </button>
                </form>
            </div>
        </header>
        <main className="flex flex-1 justify-center px-2 pb-2 lg:px-2">
            {projects.length > 0 ? (
                <div className="flex w-full flex-col gap-6 rounded-xl border border-secondary bg-primary px-6 py-10 shadow-xs lg:px-10">
                    <div className="flex flex-col gap-1">
                        <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">Your projects</h1>
                        <p className="text-md text-tertiary">Status, timeline and anything {vendor.name} needs from you will show here.</p>
                    </div>
                    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        {projects.map((p) => (
                            <li key={p.id} className="flex hw-rise flex-col gap-2 rounded-xl border border-secondary p-5">
                                <span className="font-display text-md font-semibold text-primary">{p.name}</span>
                                <span className="text-sm text-tertiary">
                                    {PORTAL_STATUS[p.status] ?? "In progress"}
                                    {p.startDate || p.endDate ? `, ${shortDate(p.startDate)} to ${shortDate(p.endDate)}` : ""}
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
            ) : (
                <div className="flex w-full flex-col items-center gap-8 rounded-xl border border-secondary bg-primary px-6 py-16 shadow-xs">
                    <div className="grid w-full max-w-3xl grid-cols-1 gap-4 opacity-60 sm:grid-cols-2" aria-hidden>
                        <GhostProjectCard />
                        <GhostProjectCard />
                    </div>
                    <div className="flex max-w-md flex-col items-center gap-2 text-center">
                        <h1 className="font-display text-xl font-semibold text-primary">Your projects will show here</h1>
                        <p className="text-md text-tertiary">
                            {vendor.name} will share project status and anything they need from you. You'll get an email when something needs you.
                        </p>
                    </div>
                </div>
            )}
        </main>
        <footer className="py-4">
            <PoweredBy />
        </footer>
    </div>
);
