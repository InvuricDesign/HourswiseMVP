"use client";

import { useState, useTransition } from "react";
import { LogOut01 } from "@untitledui/icons";
import { leaveWorkspaceAction } from "@/app/(app)/people/actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { Select } from "@/components/hourswise/people/people-kit";

/** Leave a workspace (Spec A, M03.07): projects you lead alone need a new PM first; the last Admin can't leave. */
export const LeaveWorkspace = ({
    workspaceName,
    lastAdmin,
    footprint,
    candidates,
}: {
    workspaceName: string;
    lastAdmin: boolean;
    footprint: { projectId: string; projectName: string; role: string; onlyPm: boolean; openTasks?: number; openActions?: number }[];
    candidates: Record<string, { userId: string; name: string }[]>;
}) => {
    const [picks, setPicks] = useState<Record<string, string>>({});
    const [error, setError] = useState<string | null>(null);
    const [pending, start] = useTransition();
    const lonely = footprint.filter((f) => f.onlyPm);
    const ready = !lastAdmin && lonely.every((f) => picks[f.projectId]);

    return (
        <section className="flex max-w-2xl hw-rise flex-col gap-5 rounded-xl border border-secondary p-5">
            {lastAdmin ? (
                <FormAlert title="You're the only Admin">
                    A workspace always needs an Admin. Make someone else Admin on People first, then you can leave.
                </FormAlert>
            ) : (
                <p className="text-sm text-secondary">
                    {footprint.length === 0
                        ? "You're not on any project here."
                        : `You're on ${footprint.length} ${footprint.length === 1 ? "project" : "projects"}. You'll leave all of them.`}
                    {footprint.some((f) => f.openTasks || f.openActions) &&
                        " Your open tasks and actions become Unassigned, and the PM sees them in Needs your attention."}
                </p>
            )}
            {error && <FormAlert>{error}</FormAlert>}
            {!lastAdmin &&
                lonely.map((f) => (
                    <Select
                        key={f.projectId}
                        label={`New PM for ${f.projectName}`}
                        value={picks[f.projectId] ?? ""}
                        onChange={(v) => setPicks((x) => ({ ...x, [f.projectId]: v }))}
                        options={[{ value: "", label: "Choose a person" }, ...(candidates[f.projectId] ?? []).map((c) => ({ value: c.userId, label: c.name }))]}
                        hint={
                            (candidates[f.projectId] ?? []).length === 0
                                ? "No one else can lead it. Ask an Admin to add a teammate first."
                                : "You lead this project alone, so someone has to take over."
                        }
                    />
                ))}
            <div className="flex gap-3">
                <Button color="secondary" href="/home">
                    Stay
                </Button>
                <Button
                    color="primary-destructive"
                    iconLeading={LogOut01}
                    isDisabled={!ready}
                    isLoading={pending}
                    showTextWhileLoading
                    onClick={() =>
                        start(async () => {
                            const r = await leaveWorkspaceAction(picks).catch(() => null);
                            // Success redirects; anything else is shown here.
                            if (r && !r.ok) setError(r.message);
                        })
                    }
                >
                    Leave {workspaceName}
                </Button>
            </div>
        </section>
    );
};
