"use client";

import { useState, useTransition } from "react";
import { ArrowRight, Trash03 } from "@untitledui/icons";
import { switchWorkspaceAction } from "@/app/(app)/actions";
import { restoreWorkspaceAction } from "@/app/workspace-deleted/[id]/actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { LocalTime } from "@/components/hourswise/local-time";
import { HourswiseLogo } from "@/components/hourswise/logo";
import { PageTitle } from "@/components/hourswise/page-title";
import { DAY_LONG } from "@/lib/dates";

type Props = {
    email: string;
    workspace: { id: string; name: string; isAdmin: boolean; restoreBy: string; canRestore: boolean } | null;
    others: { id: string; name: string }[];
    /** Design gallery only: buttons do nothing. */
    preview?: boolean;
};

const day = (iso: string) => <LocalTime iso={iso} options={DAY_LONG} />;

/** Deleted workspace screen (Spec A, M02.07.S2). */
export const WorkspaceDeleted = ({ email, workspace, others, preview = false }: Props) => {
    const [pending, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const name = workspace?.name ?? "This workspace";

    const restore = () =>
        workspace &&
        !preview &&
        start(async () => {
            const r = await restoreWorkspaceAction(workspace.id).catch(() => ({ ok: false as const, message: "We couldn't reach Hourswise. Try again." }));
            if (r && !r.ok) setError(r.message);
        });

    return (
        <div className="flex min-h-dvh flex-col bg-secondary">
            <header className="flex items-center justify-between px-6 py-5 lg:px-10">
                <HourswiseLogo className="h-6" />
                <span className="hidden text-sm text-tertiary sm:block">Signed in as {email}</span>
            </header>
            <main className="flex flex-1 items-start justify-center px-4 pt-4 pb-16 sm:pt-10">
                <div className="flex w-full max-w-xl hw-rise flex-col gap-6 rounded-2xl border border-secondary bg-primary p-6 shadow-sm sm:p-10">
                    <span className="flex size-12 items-center justify-center rounded-xl bg-primary text-fg-error-primary shadow-md ring-1 ring-secondary">
                        <Trash03 className="size-6" />
                    </span>
                    <div className="flex flex-col gap-2">
                        <PageTitle>{workspace ? `${name} was deleted` : "This workspace isn't available"}</PageTitle>
                        <p className="text-md text-tertiary">
                            {!workspace ? (
                                "It was deleted, removed, or you're no longer part of it."
                            ) : !workspace.canRestore ? (
                                "It can no longer be restored. Everything in it is being removed permanently."
                            ) : workspace.isAdmin ? (
                                <>
                                    It is locked for everyone. You can restore it until {day(workspace.restoreBy)}; after that, everything in it is removed
                                    permanently.
                                </>
                            ) : (
                                <>It is locked for everyone. An Admin can restore it until {day(workspace.restoreBy)}. If you need it back, ask one of them.</>
                            )}
                        </p>
                    </div>
                    {error && <FormAlert>{error}</FormAlert>}
                    {workspace?.isAdmin && workspace.canRestore && (
                        <Button size="lg" onClick={restore} isLoading={pending} showTextWhileLoading>
                            Restore {name}
                        </Button>
                    )}
                    {others.length > 0 && (
                        <div className="flex flex-col gap-2">
                            <p className="text-sm font-medium text-secondary">Your other workspaces</p>
                            <ul className="divide-y divide-secondary rounded-xl border border-secondary">
                                {others.map((o) => (
                                    <li key={o.id}>
                                        <button
                                            onClick={() => !preview && start(() => switchWorkspaceAction(o.id))}
                                            disabled={pending}
                                            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm text-primary transition hover:bg-primary_hover disabled:opacity-60"
                                        >
                                            {o.name}
                                            <ArrowRight className="size-4 text-fg-quaternary" />
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                    <Button size="lg" color={workspace?.isAdmin && workspace.canRestore ? "secondary" : "primary"} href={preview ? "#" : "/welcome?new=1"}>
                        Create a new workspace
                    </Button>
                </div>
            </main>
        </div>
    );
};
