"use client";

import { useState, useTransition } from "react";
import { PlayCircle, Plus } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { addDemoAction, demoFileLinkAction, handleFeedbackAction, removeDemoAction, shareDemoAction } from "@/app/(app)/quality-actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { Pill, Sheet } from "@/components/hourswise/people/people-kit";
import { GhostTable, PreviewEmptyState } from "@/components/hourswise/previews";
import { Card, Label, area, day, field, unreachable } from "@/components/hourswise/quality/quality-kit";
import type { QualityView } from "@/server/services/quality-service";

type Notice = { tone: "success" | "error"; text: string } | null;
const OUTCOME_WORDS = { noted: "Noted", defect: "Became a defect", change_request: "Became a change request" } as const;

/** Demos (M16.03): a link or video shared with client users, and what was done with their feedback. */
export const DemosTab = ({ projectId, view, preview, onNotice }: { projectId: string; view: QualityView; preview: boolean; onNotice: (n: Notice) => void }) => {
    const [creating, setCreating] = useState(false);
    const names = new Map(view.clients.map((c) => [c.userId, c.name]));
    return (
        <div className="flex flex-col gap-4">
            {view.canManage && view.demos.length > 0 && (
                <Button className="w-fit" size="sm" iconLeading={Plus} onClick={() => setCreating(true)}>
                    New demo
                </Button>
            )}
            {view.demos.length === 0 ? (
                <PreviewEmptyState
                    icon={PlayCircle}
                    title="No demos yet"
                    description="Share a link or a short video of a deliverable with the client. Their feedback lands here, ready to become a defect or a change request."
                    actions={
                        view.canManage ? (
                            <Button iconLeading={Plus} onClick={() => setCreating(true)}>
                                Share the first demo
                            </Button>
                        ) : undefined
                    }
                    preview={<GhostTable rows={4} />}
                />
            ) : (
                view.demos.map((d) => <DemoCard key={d.id} projectId={projectId} view={view} demo={d} names={names} preview={preview} onNotice={onNotice} />)
            )}
            {creating && <NewDemoSheet projectId={projectId} view={view} preview={preview} onClose={() => setCreating(false)} onNotice={onNotice} />}
        </div>
    );
};

const DemoCard = ({
    projectId,
    view,
    demo: d,
    names,
    preview,
    onNotice,
}: {
    projectId: string;
    view: QualityView;
    demo: QualityView["demos"][number];
    names: Map<string, string>;
    preview: boolean;
    onNotice: (n: Notice) => void;
}) => {
    const router = useRouter();
    const [busy, start] = useTransition();
    const [sharing, setSharing] = useState(false);
    const [shared, setShared] = useState(d.sharedWith);
    const act = (fn: () => Promise<{ ok: true; message?: string } | { ok: false; message: string }>) =>
        start(async () => {
            if (preview) return;
            const r = await fn().catch(() => unreachable);
            onNotice(r.ok ? { tone: "success", text: r.message ?? "Done." } : { tone: "error", text: r.message });
            router.refresh();
        });
    const watch = () =>
        start(async () => {
            const r = await demoFileLinkAction(projectId, d.id).catch(() => unreachable);
            if (!r.ok) return onNotice({ tone: "error", text: r.message });
            window.open(r.url, "_blank", "noopener");
        });

    return (
        <Card className="flex flex-col gap-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <h2 className="font-display text-md font-semibold text-primary">{d.title}</h2>
                    <p className="text-sm text-tertiary">
                        {[
                            d.itemTitle,
                            d.sharedWith.length ? `Shared with ${d.sharedWith.map((u) => names.get(u) ?? "a client user").join(", ")}` : "Not shared yet",
                        ]
                            .filter(Boolean)
                            .join(" · ")}
                        {" · "}
                        {day(d.createdAt)}
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    {d.link && (
                        <Button size="sm" color="secondary" href={d.link} target="_blank" rel="noopener noreferrer">
                            Open link
                        </Button>
                    )}
                    {d.filePath && (
                        <Button size="sm" color="secondary" onClick={watch} isDisabled={preview}>
                            Watch video
                        </Button>
                    )}
                    {view.canManage && (
                        <Button size="sm" color="secondary" onClick={() => setSharing(!sharing)}>
                            Share
                        </Button>
                    )}
                </div>
            </div>
            {d.notes && <p className="text-sm whitespace-pre-wrap text-secondary">{d.notes}</p>}
            {sharing && (
                <div className="flex flex-col gap-2 rounded-lg bg-secondary p-4">
                    {view.clients.length === 0 && <p className="text-sm text-tertiary">No client users on this project yet. Add them on the Team page.</p>}
                    {view.clients.map((c) => (
                        <label key={c.userId} className="flex items-center gap-2 text-sm text-secondary">
                            <input
                                type="checkbox"
                                checked={shared.includes(c.userId)}
                                onChange={(e) => setShared(e.target.checked ? [...shared, c.userId] : shared.filter((x) => x !== c.userId))}
                            />
                            {c.name}
                        </label>
                    ))}
                    <div className="flex gap-2">
                        <Button size="sm" isLoading={busy} onClick={() => act(() => shareDemoAction(projectId, d.id, shared))}>
                            Save sharing
                        </Button>
                        <Button size="sm" color="tertiary" onClick={() => act(() => removeDemoAction(d.id))}>
                            Remove demo
                        </Button>
                    </div>
                </div>
            )}
            <div className="flex flex-col gap-2">
                <span className="text-xs font-medium text-tertiary">Client feedback</span>
                {d.feedback.length === 0 && <span className="text-sm text-quaternary">No feedback yet.</span>}
                {d.feedback.map((f) => (
                    <div key={f.id} className="flex flex-col gap-2 rounded-lg bg-secondary px-3 py-2 text-sm">
                        <span className="text-xs text-quaternary">
                            {f.authorName} on {day(f.createdAt)}
                        </span>
                        <p className="whitespace-pre-wrap text-secondary">{f.body}</p>
                        {f.outcome ? (
                            <Pill tone="muted">{OUTCOME_WORDS[f.outcome]}</Pill>
                        ) : (
                            view.canManage && (
                                <div className="flex flex-wrap gap-2">
                                    <Button
                                        size="sm"
                                        color="secondary"
                                        isDisabled={busy}
                                        onClick={() => act(() => handleFeedbackAction(projectId, f.id, "defect", "medium"))}
                                    >
                                        Make a defect
                                    </Button>
                                    <Button
                                        size="sm"
                                        color="secondary"
                                        isDisabled={busy}
                                        onClick={() => act(() => handleFeedbackAction(projectId, f.id, "change_request", null))}
                                    >
                                        Make a change request
                                    </Button>
                                    <Button
                                        size="sm"
                                        color="tertiary"
                                        isDisabled={busy}
                                        onClick={() => act(() => handleFeedbackAction(projectId, f.id, "noted", null))}
                                    >
                                        Mark noted
                                    </Button>
                                </div>
                            )
                        )}
                    </div>
                ))}
            </div>
        </Card>
    );
};

const NewDemoSheet = ({
    projectId,
    view,
    preview,
    onClose,
    onNotice,
}: {
    projectId: string;
    view: QualityView;
    preview: boolean;
    onClose: () => void;
    onNotice: (n: Notice) => void;
}) => {
    const router = useRouter();
    const [busy, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const [d, setD] = useState({ title: "", planItemId: "", link: "", notes: "" });
    const [file, setFile] = useState<File | null>(null);
    const [shared, setShared] = useState<string[]>([]);
    const save = () =>
        start(async () => {
            if (preview) return onClose();
            const form = new FormData();
            Object.entries(d).forEach(([k, v]) => form.set(k, v));
            form.set("sharedWith", JSON.stringify(shared));
            if (file) form.set("file", file);
            const r = await addDemoAction(projectId, form).catch(() => unreachable);
            if (!r.ok) return setError(r.message);
            onNotice({ tone: "success", text: r.message ?? "Demo saved." });
            router.refresh();
            onClose();
        });
    return (
        <Sheet
            open
            onClose={onClose}
            title="New demo"
            description="A link or a short video. Client users you pick get an email and see it in their portal."
            width="max-w-xl"
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button isLoading={busy} onClick={save}>
                        {shared.length ? "Share demo" : "Save demo"}
                    </Button>
                </>
            }
        >
            {error && <FormAlert tone="error">{error}</FormAlert>}
            <label className="flex flex-col gap-1.5">
                <Label>Title</Label>
                <input className={field} value={d.title} maxLength={200} onChange={(e) => setD({ ...d, title: e.target.value })} autoFocus />
            </label>
            <label className="flex flex-col gap-1.5">
                <Label>Deliverable</Label>
                <select className={field} value={d.planItemId} onChange={(e) => setD({ ...d, planItemId: e.target.value })}>
                    <option value="">Not linked</option>
                    {view.items
                        .filter((i) => i.type === "deliverable")
                        .map((i) => (
                            <option key={i.id} value={i.id}>
                                {i.title}
                            </option>
                        ))}
                </select>
            </label>
            <label className="flex flex-col gap-1.5">
                <Label hint="A Loom, Figma prototype, staging site or recording.">Link</Label>
                <input className={field} placeholder="https://" value={d.link} onChange={(e) => setD({ ...d, link: e.target.value })} />
            </label>
            <label className="flex flex-col gap-1.5">
                <Label hint="MP4, MOV or WebM, up to your plan's file size. Longer videos: share a link.">Or upload a video</Label>
                <input type="file" accept=".mp4,.mov,.webm" className="text-sm" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <label className="flex flex-col gap-1.5">
                <Label>Notes for the client</Label>
                <textarea className={area} rows={3} value={d.notes} onChange={(e) => setD({ ...d, notes: e.target.value })} />
            </label>
            <fieldset className="flex flex-col gap-2">
                <Label>Share with</Label>
                {view.clients.length === 0 && (
                    <p className="text-sm text-tertiary">No client users on this project yet. You can save it now and share it later.</p>
                )}
                {view.clients.map((c) => (
                    <label key={c.userId} className="flex items-center gap-2 text-sm text-secondary">
                        <input
                            type="checkbox"
                            checked={shared.includes(c.userId)}
                            onChange={(e) => setShared(e.target.checked ? [...shared, c.userId] : shared.filter((x) => x !== c.userId))}
                        />
                        {c.name}
                    </label>
                ))}
            </fieldset>
        </Sheet>
    );
};
