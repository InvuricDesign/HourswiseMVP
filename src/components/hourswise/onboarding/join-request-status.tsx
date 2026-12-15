"use client";

import { useTransition } from "react";
import { Clock, XCircle } from "@untitledui/icons";
import { cancelJoinRequestAction } from "@/app/(onboarding)/welcome/actions";
import { Button } from "@/components/base/buttons/button";
import { LocalTime } from "@/components/hourswise/local-time";
import { HourswiseLogo } from "@/components/hourswise/logo";
import { PageTitle } from "@/components/hourswise/page-title";

/**
 * Join request pending (M01.09.S2): who was asked and when, Cancel request, or create your own workspace.
 * Also tells the person when a request was declined or expired.
 */

type Request = { id: string; companyName: string; status: string; createdAt: string; admins: string[]; declineReason?: string | null };

const when = (iso: string) => <LocalTime iso={iso} />;

const names = (admins: string[]) =>
    admins.length === 0 ? "its Admins" : admins.length === 1 ? admins[0] : `${admins.slice(0, -1).join(", ")} and ${admins[admins.length - 1]}`;

export const JoinRequestStatus = ({ request, email }: { request: Request; email: string }) => {
    const [pending, startTransition] = useTransition();
    const waiting = request.status === "pending";

    return (
        <div className="flex min-h-dvh flex-col bg-secondary">
            <header className="flex items-center justify-between px-6 py-5 lg:px-10">
                <HourswiseLogo className="h-6" />
                <span className="hidden text-sm text-tertiary sm:block">Signed in as {email}</span>
            </header>
            <main className="flex flex-1 items-start justify-center px-4 pt-4 pb-16 sm:pt-10">
                <div className="flex w-full max-w-xl hw-rise flex-col gap-6 rounded-2xl border border-secondary bg-primary p-6 shadow-sm sm:p-10">
                    <span className="flex size-12 items-center justify-center rounded-xl bg-primary text-fg-brand-primary shadow-md ring-1 ring-secondary">
                        {waiting ? <Clock className="size-6" /> : <XCircle className="size-6" />}
                    </span>
                    <div className="flex flex-col gap-2">
                        <PageTitle>
                            {waiting
                                ? `Waiting for ${request.companyName}`
                                : request.status === "declined"
                                  ? `${request.companyName} declined your request`
                                  : `Your request to join ${request.companyName} expired`}
                        </PageTitle>
                        <p className="text-md text-tertiary">
                            {waiting ? (
                                <>
                                    We asked {names(request.admins)} on {when(request.createdAt)}. You&apos;ll get an email when they answer.
                                </>
                            ) : request.status === "declined" ? (
                                request.declineReason ? (
                                    `They wrote: "${request.declineReason}" You can set up your own workspace instead.`
                                ) : (
                                    "You can set up your own workspace instead."
                                )
                            ) : (
                                "Nobody answered within 7 days. Ask again, or set up your own workspace."
                            )}
                        </p>
                    </div>
                    <div className="flex flex-col gap-3 sm:flex-row">
                        {waiting && (
                            <Button
                                size="lg"
                                color="secondary"
                                className="flex-1"
                                isLoading={pending}
                                showTextWhileLoading
                                onClick={() => startTransition(() => cancelJoinRequestAction(request.id))}
                            >
                                Cancel request
                            </Button>
                        )}
                        <Button size="lg" className="flex-1" href="/welcome?new=1">
                            Create my own workspace
                        </Button>
                    </div>
                </div>
            </main>
        </div>
    );
};
