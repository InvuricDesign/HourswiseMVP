"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Edit05, Lock01, Save01, Stars02 } from "@untitledui/icons";
import { startFromDocumentsAction, startManualAction } from "@/app/(app)/projects/actions";
import { Button } from "@/components/base/buttons/button";
import { LocalTime } from "@/components/hourswise/local-time";
import { RequestUpgrade } from "@/components/hourswise/plan/request-upgrade";
import { DocumentDropzone } from "@/components/hourswise/projects/document-dropzone";
import { isRedirect } from "@/lib/next-redirect";

/* ------------------------------ Start: choose (M05.01 step 2) ------------------------------ */

export const NewProjectStart = ({
    aiAvailable,
    aiOffNote,
    drafts,
    preview,
}: {
    aiAvailable: boolean;
    aiOffNote?: string;
    drafts: { id: string; title: string | null; updatedAt: string }[];
    preview?: boolean;
}) => (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
        {drafts.length > 0 && (
            <a
                href={drafts.length === 1 ? `/projects/new/${drafts[0].id}` : "/projects?tab=drafts"}
                className="group col-span-full flex hw-rise items-center gap-4 rounded-xl border border-secondary px-5 py-4 transition hover:bg-primary_hover"
            >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-primary text-fg-brand-primary">
                    <Save01 className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-primary">
                        {drafts.length === 1 ? `Continue your draft: ${drafts[0].title ?? "Untitled project"}` : `You have ${drafts.length} project drafts`}
                    </p>
                    <p className="text-sm text-tertiary" suppressHydrationWarning>
                        {drafts.length === 1 ? (
                            <>
                                Saved <LocalTime iso={drafts[0].updatedAt} />
                            </>
                        ) : (
                            "Open Projects, Drafts to continue one."
                        )}
                    </p>
                </div>
                <ArrowRight className="size-5 text-fg-quaternary transition group-hover:translate-x-0.5" />
            </a>
        )}
        <section className="hw-rise rounded-xl border border-secondary p-6">
            <div className="mb-5 flex items-start justify-between gap-4">
                <div>
                    <h2 className="font-display text-lg font-semibold text-primary">Start from documents</h2>
                    <p className="text-sm text-tertiary">
                        {aiAvailable
                            ? "Upload the SOW, PRD or proposal. Then choose Fill details, and Hourswise suggests the details for you to check."
                            : `Upload your documents and set the details manually. ${aiOffNote ?? "AI reading is switched off."}`}
                    </p>
                </div>
                {aiAvailable && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand-primary px-2.5 py-1 text-xs font-medium text-brand-secondary">
                        <Stars02 className="size-3.5" /> AI can fill it
                    </span>
                )}
            </div>
            <DocumentDropzone action={startFromDocumentsAction} submitLabel="Upload and continue" pendingLabel="Uploading" />
        </section>

        <form action={preview ? undefined : startManualAction.bind(null, {})} className="flex hw-rise" style={{ animationDelay: "60ms" }}>
            <button
                type="submit"
                className="group flex w-full flex-col justify-between gap-8 rounded-xl border border-secondary p-6 text-left transition hover:bg-primary_hover"
            >
                <span className="flex size-10 items-center justify-center rounded-lg bg-primary text-fg-secondary shadow-xs ring-1 ring-secondary">
                    <Edit05 className="size-5" />
                </span>
                <span>
                    <span className="block font-display text-lg font-semibold text-primary">Set up manually</span>
                    <span className="mt-1 block text-sm text-tertiary">A few short steps. Only the name, type and client are required; skip the rest.</span>
                    <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-brand-secondary">
                        Start <ArrowRight className="size-4 transition group-hover:translate-x-0.5" />
                    </span>
                </span>
            </button>
        </form>
    </div>
);

/* ------------------------- At the limit, before any form (M05.01 step 1) ------------------------- */

export const ProjectLimitScreen = ({
    message,
    isAdmin,
    admins,
    canRequest = isAdmin,
    preview = false,
}: {
    message: string;
    isAdmin: boolean;
    admins: string[];
    /** Admins and PMs can Request an upgrade (M19.03). */
    canRequest?: boolean;
    preview?: boolean;
}) => (
    <div className="mx-auto flex max-w-lg hw-rise flex-col items-center gap-4 py-16 text-center">
        <span className="flex size-12 items-center justify-center rounded-xl bg-primary text-fg-brand-primary shadow-md ring-1 ring-secondary">
            <Lock01 className="size-6" />
        </span>
        <h2 className="font-display text-xl font-semibold text-primary">No room for another project</h2>
        <p className="text-md text-tertiary">
            {message}
            {!canRequest && ` To upgrade, ask ${admins.length ? admins.slice(0, 2).join(" or ") : "your Admin"}.`}
        </p>
        <div className="flex flex-wrap justify-center gap-3">
            <Button href="/projects" color="secondary">
                Go to projects
            </Button>
            {canRequest && <RequestUpgrade limitKey="active_projects" size="md" color="primary" preview={preview} />}
            {isAdmin && (
                <Button href="/settings?tab=plan" color="secondary">
                    See plan and usage
                </Button>
            )}
        </div>
        <p className="text-sm text-quaternary">Drafts don&apos;t count toward the limit, so any you have are safe.</p>
    </div>
);

/* ------------------- Prefilled start (Home start box, client page): a POST, never a GET side effect ------------------- */

export const AutoStartManual = ({ prefill }: { prefill: Parameters<typeof startManualAction>[0] }) => {
    const started = useRef(false);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        if (started.current) return;
        started.current = true;
        startManualAction(prefill).catch((e: unknown) => {
            if (isRedirect(e)) return;
            setFailed(true);
        });
    }, [prefill]);
    return failed ? (
        <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center">
            <p className="text-md text-tertiary">We couldn't start the project. Check your connection and try again.</p>
            <Button href="/projects/new" color="secondary">
                Try again
            </Button>
        </div>
    ) : (
        <div className="flex flex-col gap-4 py-10" role="status" aria-label="Starting your project">
            <span className="h-8 w-80 animate-pulse rounded-full bg-secondary" />
            <span className="h-40 w-full max-w-3xl animate-pulse rounded-xl bg-secondary" />
        </div>
    );
};
