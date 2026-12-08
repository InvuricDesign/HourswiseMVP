"use client";

import { useState } from "react";
import { updateProjectAction } from "@/app/(app)/projects/actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert, useFormAction } from "@/components/hourswise/forms";
import { DetailsFields, type DetailsValues } from "@/components/hourswise/projects/details-fields";

/** Edit details after creation (M05.09): the same fields as the Details step. */
export const ProjectDetailsForm = ({
    projectId,
    kind,
    clientName,
    initial,
    workingHours,
    otherProjectNames,
}: {
    projectId: string;
    kind: "client" | "internal";
    clientName: string | null;
    initial: DetailsValues;
    workingHours: { start: string; end: string };
    otherProjectNames: string[];
}) => {
    const [values, setValues] = useState<DetailsValues>(initial);
    const [state, action, pending] = useFormAction(updateProjectAction.bind(null, projectId));
    return (
        <form action={action} className="flex flex-col gap-6" noValidate>
            <input type="hidden" name="payload" value={JSON.stringify(values)} />
            {state.message && <FormAlert>{state.message}</FormAlert>}
            <DetailsFields
                values={values}
                onChange={(key, v) => setValues((cur) => ({ ...cur, [key]: v }))}
                kind={kind}
                errors={state.fieldErrors}
                workingHours={workingHours}
                otherProjectNames={otherProjectNames}
                clientName={clientName}
            />
            <div className="flex justify-end gap-3 border-t border-secondary pt-6">
                <Button color="secondary" href={`/projects/${projectId}`}>
                    Cancel
                </Button>
                <Button type="submit" isDisabled={pending}>
                    {pending ? "Saving" : "Save changes"}
                </Button>
            </div>
        </form>
    );
};
