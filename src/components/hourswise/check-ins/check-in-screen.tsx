"use client";

import { ClipboardCheck } from "@untitledui/icons";
import { submitCheckInAction } from "@/app/(app)/check-in-actions";
import { submitCheckInByLinkAction } from "@/app/check-in/[token]/actions";
import { Button } from "@/components/base/buttons/button";
import { CheckInForm } from "@/components/hourswise/check-ins/check-in-form";
import { HourswiseLogo } from "@/components/hourswise/logo";
import { GhostTable, PreviewEmptyState } from "@/components/hourswise/previews";
import type { CheckInView } from "@/server/services/check-in-service";

const Heading = ({ view }: { view: CheckInView }) => (
    <div className="flex hw-rise flex-col gap-1.5">
        <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">Your check-in for {view.dayLabel}</h1>
        <p className="text-md text-tertiary">
            {view.viaLink ? `${view.personName}'s check-in at ${view.workspaceName}. ` : ""}Under 2 minutes: set your tasks, answer the questions, flag anything blocking you.
        </p>
    </div>
);

/** The check-in inside the app (M08.03): the person's newest check-in, or an empty state. */
export const AppCheckIn = ({ view, preview = false }: { view: CheckInView | null; preview?: boolean }) =>
    view ? (
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
            <Heading view={view} />
            <CheckInForm view={view} preview={preview} submit={(a) => submitCheckInAction(view.id, a)} />
        </div>
    ) : (
        <PreviewEmptyState
            icon={ClipboardCheck}
            title="No check-in for you yet"
            description="Each working day a short check-in arrives at your check-in time, already filled with your tasks. It shows up here and in your email."
            actions={<Button href="/my-work">Update my tasks</Button>}
            preview={<GhostTable rows={4} />}
        />
    );

/** The check-in from the email link (M08.03): no sign in, on its own page. */
export const LinkCheckIn = ({ token, view, preview = false }: { token: string; view: CheckInView | null; preview?: boolean }) => (
    <div className="min-h-dvh bg-secondary px-4 py-8">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
            <HourswiseLogo className="h-7" />
            <main className="flex flex-col gap-6 rounded-xl border border-secondary bg-primary p-5 shadow-xs sm:p-8">
                {view ? (
                    <>
                        <Heading view={view} />
                        <CheckInForm view={view} preview={preview} submit={(a) => submitCheckInByLinkAction(token, a)} />
                    </>
                ) : (
                    <div className="py-10 text-center">
                        <h1 className="font-display text-lg font-semibold text-primary">This check-in has closed</h1>
                        <p className="mt-1 text-sm text-tertiary">Sign in to update your tasks.</p>
                        <div className="mt-4 flex justify-center">
                            <Button href="/log-in?next=/my-work">Sign in</Button>
                        </div>
                    </div>
                )}
            </main>
        </div>
    </div>
);
