"use client";

import { useState, useTransition } from "react";
import { CheckDone01, XClose } from "@untitledui/icons";
import { dismissWelcomeAction } from "@/app/(app)/actions";
import { Button } from "@/components/base/buttons/button";

/**
 * M01.07: the first time an invited person reaches Home, a card names the workspace and their role,
 * lists their projects, and says what to do first. Shown once; dismissing it remembers that.
 */
export const WelcomeCard = ({ workspaceName, role, projects }: { workspaceName: string; role: string; projects: { id: string; name: string }[] }) => {
    const [hidden, setHidden] = useState(false);
    const [, startTransition] = useTransition();
    if (hidden) return null;

    const dismiss = () => {
        setHidden(true);
        startTransition(() => dismissWelcomeAction());
    };

    return (
        <div className="relative flex hw-rise flex-col gap-4 rounded-xl border border-secondary bg-primary p-5 shadow-xs">
            <button
                onClick={dismiss}
                aria-label="Dismiss"
                className="absolute top-3 right-3 rounded-md p-1.5 text-fg-quaternary outline-focus-ring transition hover:bg-primary_hover hover:text-fg-quaternary_hover focus-visible:outline-2"
            >
                <XClose className="size-4" />
            </button>
            <div className="flex flex-col gap-1 pr-8">
                <p className="font-display text-md font-semibold text-primary">
                    You've joined {workspaceName} as {role}.
                </p>
                <p className="text-sm text-tertiary">
                    {projects.length > 0
                        ? "Start with My work: everything assigned to you and anything people are waiting on."
                        : "You'll see your projects here once someone adds you. Until then, My work keeps everything assigned to you."}
                </p>
            </div>
            {projects.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                    {projects.map((p) => (
                        <li key={p.id}>
                            <a
                                href={`/projects/${p.id}`}
                                className="inline-flex rounded-lg border border-secondary px-2.5 py-1 text-sm font-medium text-secondary transition hover:bg-primary_hover"
                            >
                                {p.name}
                            </a>
                        </li>
                    ))}
                </ul>
            )}
            <div className="flex gap-3">
                <Button size="sm" iconLeading={CheckDone01} href="/my-work" onClick={() => startTransition(() => dismissWelcomeAction())}>
                    Open My work
                </Button>
                <Button size="sm" color="secondary" onClick={dismiss}>
                    Got it
                </Button>
            </div>
        </div>
    );
};
