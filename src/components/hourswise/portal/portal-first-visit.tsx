"use client";

import { useTransition } from "react";
import { CheckCircle, Eye, MessageChatSquare } from "@untitledui/icons";
import { finishPortalWelcomeAction } from "@/app/(portal)/portal/actions";
import { Button } from "@/components/base/buttons/button";
import { HourswiseLogo } from "@/components/hourswise/logo";
import { possessive } from "@/lib/countries";

/**
 * The client portal's first visit (Spec A, M01.11) and the brand pieces the portal shares (Spec D M14).
 * The vendor's brand leads; Hourswise is small ("Powered by Hourswise").
 */

export type Vendor = { name: string; logoUrl: string | null };

export const VendorMark = ({ vendor, size = "size-12" }: { vendor: Vendor; size?: string }) =>
    vendor.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={vendor.logoUrl} alt="" className={`${size} rounded-xl bg-primary object-contain ring-1 ring-secondary`} />
    ) : (
        <span className={`flex ${size} items-center justify-center rounded-xl bg-brand-solid font-display text-lg font-semibold text-white`}>
            {vendor.name.slice(0, 1).toUpperCase()}
        </span>
    );

export const PoweredBy = () => (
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
