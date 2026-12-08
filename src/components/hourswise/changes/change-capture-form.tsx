"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { captureChangeAction } from "@/app/(app)/change-actions";
import { Button } from "@/components/base/buttons/button";
import { area, field } from "@/components/hourswise/changes/change-dialogs";
import { FormAlert } from "@/components/hourswise/forms";
import { CHANGE_TYPE_LABELS, type ChangeType } from "@/server/domain/change";
import { cx } from "@/utils/cx";

export type CapturePrefill = {
    title: string;
    description: string;
    source: "manual" | "document" | "meeting";
    sourceDocumentId: string | null;
    sourceLogEntryId: string | null;
    sourceLabel: string | null;
};

/** New change request (M11.01): title, description and who asked are needed before assessment; the rest can follow. */
export const ChangeCaptureForm = ({
    projectId,
    people,
    today,
    me,
    prefill,
    preview = false,
}: {
    projectId: string;
    people: { userId: string; name: string; role: "pm" | "member" | "client" }[];
    today: string;
    me: string;
    prefill: CapturePrefill | null;
    preview?: boolean;
}) => {
    const router = useRouter();
    const [title, setTitle] = useState(prefill?.title ?? "");
    const [description, setDescription] = useState(prefill?.description ?? "");
    const [who, setWho] = useState(people.find((p) => p.role === "client")?.userId ?? me);
    const [typed, setTyped] = useState("");
    const [on, setOn] = useState(today);
    const [reason, setReason] = useState("");
    const [types, setTypes] = useState<ChangeType[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [pending, start] = useTransition();
    const submit = () =>
        start(async () => {
            if (preview) return setError("This is a preview. Nothing is saved.");
            if (!title.trim()) return setError("Give the request a title.");
            if (!who && !typed.trim()) return setError("Say who requested the change.");
            const r = await captureChangeAction(projectId, {
                title,
                description: description || null,
                requestedByUser: who || null,
                requestedByName: who ? null : typed,
                requestedOn: on,
                reason: reason || null,
                types,
                source: prefill?.source ?? "manual",
                sourceDocumentId: prefill?.sourceDocumentId ?? null,
                sourceLogEntryId: prefill?.sourceLogEntryId ?? null,
            }).catch(() => ({ ok: false as const, message: "We couldn't reach Hourswise. Try again." }));
            if (!r.ok) return setError(r.message);
            router.push(`/projects/${projectId}/changes/${r.id}#impact`);
        });
    return (
        <form
            className="flex hw-rise flex-col gap-4 rounded-xl border border-secondary bg-primary p-5"
            onSubmit={(e) => {
                e.preventDefault();
                submit();
            }}
        >
            {prefill?.sourceLabel && <FormAlert tone="info">{prefill.sourceLabel}</FormAlert>}
            {error && <FormAlert tone="error">{error}</FormAlert>}
            <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-secondary">Title</span>
                <input
                    className={field}
                    autoFocus
                    value={title}
                    maxLength={200}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="For example: Add Apple Pay to checkout"
                />
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-secondary">Description</span>
                <textarea
                    className={area}
                    value={description}
                    maxLength={5000}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="What is being asked for, in plain words"
                />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-sm">
                    <span className="font-medium text-secondary">Requested by</span>
                    <select className={field} value={who} onChange={(e) => setWho(e.target.value)}>
                        <option value="">Someone else (type below)</option>
                        {people.map((p) => (
                            <option key={p.userId} value={p.userId}>
                                {p.name}
                                {p.role === "client" ? " (client)" : ""}
                            </option>
                        ))}
                    </select>
                    {!who && (
                        <input
                            className={field}
                            value={typed}
                            placeholder="Name"
                            aria-label="Name of who requested it"
                            maxLength={160}
                            onChange={(e) => setTyped(e.target.value)}
                        />
                    )}
                </label>
                <label className="flex flex-col gap-1.5 text-sm">
                    <span className="font-medium text-secondary">Date requested</span>
                    <input type="date" className={field} value={on} onChange={(e) => setOn(e.target.value)} />
                </label>
            </div>
            <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-secondary">Reason (optional)</span>
                <textarea className={cx(area, "min-h-16")} value={reason} maxLength={2000} onChange={(e) => setReason(e.target.value)} />
            </label>
            <fieldset className="flex flex-wrap gap-4 text-sm">
                <legend className="mb-1.5 w-full font-medium text-secondary">Type (optional)</legend>
                {(Object.keys(CHANGE_TYPE_LABELS) as ChangeType[]).map((t) => (
                    <label key={t} className="flex items-center gap-2 text-primary">
                        <input
                            type="checkbox"
                            checked={types.includes(t)}
                            onChange={(e) => setTypes(e.target.checked ? [...types, t] : types.filter((x) => x !== t))}
                        />
                        {CHANGE_TYPE_LABELS[t]}
                    </label>
                ))}
            </fieldset>
            <p className="text-sm text-tertiary">
                Next you work out the impact: plan changes, effort and cost. Nothing in the plan changes until the request is applied.
            </p>
            <div className="flex gap-3">
                <Button type="submit" isLoading={pending}>
                    Capture request
                </Button>
                <Button color="secondary" href={preview ? "#" : `/projects/${projectId}/changes`}>
                    Cancel
                </Button>
            </div>
        </form>
    );
};
