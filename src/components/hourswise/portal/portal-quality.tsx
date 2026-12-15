"use client";

import { useState, useTransition } from "react";
import { PlayCircle } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { demoFeedbackAction, demoVideoAction, reportClientDefectAction } from "@/app/(portal)/portal/actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { LocalTime } from "@/components/hourswise/local-time";
import { Pill, Sheet } from "@/components/hourswise/people/people-kit";
import { DAY_SHORT } from "@/lib/dates";
import { CLIENT_DEFECT_WORDS, SEVERITIES, SEVERITY_LABELS, type Severity } from "@/server/domain/quality";
import type { PortalDefect, PortalDemo } from "@/server/ports";

const field = "h-10 w-full rounded-lg bg-primary px-3 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
const area = "w-full rounded-lg bg-primary px-3 py-2 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again." };
const day = (iso: string) => <LocalTime iso={iso} options={DAY_SHORT} />;

/** Demos shared with this client user and the defects their organisation reported (Spec D M16.01, M16.03). */
export const PortalQualitySection = ({
    projectId,
    demos,
    defects,
    readOnly,
}: {
    projectId: string;
    demos: PortalDemo[];
    defects: PortalDefect[];
    readOnly: boolean;
}) => (
    <section className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
            <h2 className="font-display text-md font-semibold text-primary">Demos</h2>
            {demos.length === 0 ? (
                <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed border-secondary p-6">
                    <span className="flex size-10 items-center justify-center rounded-lg bg-secondary text-fg-quaternary">
                        <PlayCircle className="size-5" />
                    </span>
                    <p className="font-display text-md font-semibold text-primary">No demos shared yet</p>
                    <p className="max-w-md text-sm text-tertiary">
                        When the team shows you a piece of work, it appears here so you can watch it and tell them what you think.
                    </p>
                </div>
            ) : (
                demos.map((d) => <DemoCard key={d.id} projectId={projectId} demo={d} readOnly={readOnly} />)
            )}
        </div>
        {defects.length > 0 && (
            <div className="flex flex-col gap-3">
                <h2 className="font-display text-md font-semibold text-primary">Defects your team reported</h2>
                <ul className="flex flex-col divide-y divide-secondary rounded-xl border border-secondary bg-primary" aria-label="Defects your team reported">
                    {defects.map((x) => (
                        <li key={x.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3 text-sm">
                            <span className="min-w-0 flex-1">
                                <span className="font-semibold text-primary">{x.title}</span>
                                <span className="block text-xs text-tertiary">
                                    {x.mine ? "You" : x.by} on {day(x.at)}
                                    {x.demo ? ` · from ${x.demo}` : ""}
                                </span>
                                {x.reason && <span className="block text-xs text-secondary">The team said: {x.reason}</span>}
                            </span>
                            <Pill tone={x.status === "verified" || x.status === "closed" ? "success" : x.status === "new" ? "brand" : "neutral"}>
                                {CLIENT_DEFECT_WORDS[x.status]}
                            </Pill>
                        </li>
                    ))}
                </ul>
            </div>
        )}
    </section>
);

const DemoCard = ({ projectId, demo: d, readOnly }: { projectId: string; demo: PortalDemo; readOnly: boolean }) => {
    const router = useRouter();
    const [busy, start] = useTransition();
    const [text, setText] = useState("");
    const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const [reporting, setReporting] = useState(false);
    const send = () =>
        start(async () => {
            const r = await demoFeedbackAction(d.id, text).catch(() => unreachable);
            setMsg({ tone: r.ok ? "success" : "error", text: r.message });
            if (r.ok) setText("");
            router.refresh();
        });
    const watch = () =>
        start(async () => {
            const r = await demoVideoAction(projectId, d.id).catch(() => unreachable);
            if (!r.ok) return setMsg({ tone: "error", text: r.message });
            window.open(r.url, "_blank", "noopener");
        });
    return (
        <article className="flex flex-col gap-3 rounded-xl border border-secondary bg-primary p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h3 className="font-display text-md font-semibold text-primary">{d.title}</h3>
                    <p className="text-sm text-tertiary">
                        {d.deliverable ? `${d.deliverable} · ` : ""}Shared {day(d.sharedAt)}
                    </p>
                </div>
                <div className="flex gap-2">
                    {d.link && (
                        <Button size="sm" href={d.link} target="_blank" rel="noopener noreferrer">
                            Open the demo
                        </Button>
                    )}
                    {d.hasFile && (
                        <Button size="sm" onClick={watch} isDisabled={readOnly}>
                            Watch the video
                        </Button>
                    )}
                </div>
            </div>
            {d.notes && <p className="text-sm whitespace-pre-wrap text-secondary">{d.notes}</p>}
            {d.feedback.map((f) => (
                <div key={f.id} className="rounded-lg bg-secondary px-3 py-2 text-sm">
                    <span className="text-xs text-quaternary">
                        {f.mine ? "You" : f.by} on {day(f.at)}
                    </span>
                    <p className="whitespace-pre-wrap text-secondary">{f.body}</p>
                </div>
            ))}
            {msg && <FormAlert tone={msg.tone}>{msg.text}</FormAlert>}
            {!readOnly && (
                <div className="flex flex-col gap-2">
                    <textarea
                        className={area}
                        rows={3}
                        placeholder="What do you think? What should change?"
                        aria-label={`Feedback on ${d.title}`}
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                    />
                    <div className="flex flex-wrap gap-2">
                        <Button size="sm" isLoading={busy} isDisabled={!text.trim()} onClick={send}>
                            Send feedback
                        </Button>
                        <Button size="sm" color="secondary" onClick={() => setReporting(true)}>
                            Report a defect
                        </Button>
                    </div>
                </div>
            )}
            {reporting && <ReportDefectSheet projectId={projectId} demoId={d.id} signOffId={null} onClose={() => setReporting(false)} />}
        </article>
    );
};

/** A client reports a defect from a demo or a sign off request. It reaches the team as New from client. */
export const ReportDefectSheet = ({
    projectId,
    demoId,
    signOffId,
    onClose,
}: {
    projectId: string;
    demoId: string | null;
    signOffId: string | null;
    onClose: () => void;
}) => {
    const router = useRouter();
    const [busy, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const [done, setDone] = useState<string | null>(null);
    const [d, setD] = useState({ title: "", steps: "", expected: "", actual: "", severity: "medium" as Severity });
    const send = () =>
        start(async () => {
            const r = await reportClientDefectAction(projectId, { ...d, demoId, signOffId }).catch(() => unreachable);
            if (!r.ok) return setError(r.message);
            setDone(r.message);
            router.refresh();
        });
    return (
        <Sheet
            open
            onClose={onClose}
            title="Report a defect"
            description="Tell the team what isn't working. They will see it at once and you can follow it here."
            width="max-w-xl"
            actions={
                done ? (
                    <Button onClick={onClose}>Close</Button>
                ) : (
                    <>
                        <Button color="secondary" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button isLoading={busy} onClick={send}>
                            Send to the team
                        </Button>
                    </>
                )
            }
        >
            {error && <FormAlert tone="error">{error}</FormAlert>}
            {done ? (
                <FormAlert tone="success">{done}</FormAlert>
            ) : (
                <>
                    <label className="flex flex-col gap-1.5 text-sm font-medium text-secondary">
                        What is wrong?
                        <input className={field} value={d.title} maxLength={200} onChange={(e) => setD({ ...d, title: e.target.value })} autoFocus />
                    </label>
                    <label className="flex flex-col gap-1.5 text-sm font-medium text-secondary">
                        What did you do?
                        <textarea className={area} rows={3} value={d.steps} onChange={(e) => setD({ ...d, steps: e.target.value })} />
                    </label>
                    <div className="grid gap-4 sm:grid-cols-2">
                        <label className="flex flex-col gap-1.5 text-sm font-medium text-secondary">
                            What did you expect?
                            <textarea className={area} rows={2} value={d.expected} onChange={(e) => setD({ ...d, expected: e.target.value })} />
                        </label>
                        <label className="flex flex-col gap-1.5 text-sm font-medium text-secondary">
                            What happened instead?
                            <textarea className={area} rows={2} value={d.actual} onChange={(e) => setD({ ...d, actual: e.target.value })} />
                        </label>
                    </div>
                    <label className="flex flex-col gap-1.5 text-sm font-medium text-secondary">
                        How serious is it?
                        <select className={field} value={d.severity} onChange={(e) => setD({ ...d, severity: e.target.value as Severity })}>
                            {SEVERITIES.map((s) => (
                                <option key={s} value={s}>
                                    {SEVERITY_LABELS[s]}
                                </option>
                            ))}
                        </select>
                    </label>
                </>
            )}
        </Sheet>
    );
};
