"use client";

import { useRouter } from "next/navigation";

/** Preview as client (M14.07): pick which client user to see the portal as. */
export const PreviewPicker = ({ projectId, clients, current }: { projectId: string; clients: { userId: string; name: string }[]; current: string }) => {
    const router = useRouter();
    return (
        <label className="flex flex-wrap items-center gap-2 text-sm text-tertiary">
            See it as
            <select
                value={current}
                onChange={(e) => router.push(`/client-preview/${projectId}?as=${e.target.value}`)}
                className="h-9 rounded-lg bg-primary px-3 text-sm text-primary ring-1 ring-primary ring-inset"
            >
                {clients.map((c) => (
                    <option key={c.userId} value={c.userId}>
                        {c.name}
                    </option>
                ))}
            </select>
        </label>
    );
};
