"use client";

import { useState, useTransition } from "react";
import { CheckCircle, Download01, RefreshCw01, Send01 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import {
    acceptProblemAction,
    draftNarrativeAction,
    editReportTextAction,
    keepAiTextAction,
    newReportVersionAction,
    refreshReportAction,
    removeReportAction,
    shareReportAction,
    verifyReportAction,
} from "@/app/(app)/report-actions";
import { Button } from "@/components/base/buttons/button";
import { AiButton } from "@/components/hourswise/changes/change-dialogs";
import { FormAlert } from "@/components/hourswise/forms";
import { Pill, Sheet } from "@/components/hourswise/people/people-kit";
import { ProjectHeader } from "@/components/hourswise/projects/project-header";
import { ProgressBars, ReportBody, SectionLines, asOf, longDay } from "@/components/hourswise/reports/report-body";
import { reportState } from "@/components/hourswise/reports/reports-screen";
import { AIUnavailableNotice } from "@/components/hourswise/states";
import type { ReportSection } from "@/server/domain/reports";
import type { ReportView } from "@/server/services/report-service";

const area = "w-full rounded-lg bg-primary px-3 py-2 text-sm text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand";
const unreachable = { ok: false as const, message: "We couldn't reach Hourswise. Try again." };
type Notice = { tone: "success" | "error"; text: string } | null;
type Act = () => Promise<{ ok: true; message?: string; id?: string } | { ok: false; message: string }>;

/** One report (M15.01 to M15.04): sections from data, paragraphs to write or review, Verify, Share, versions. */
export const ReportEditor = ({ projectId, view, preview = false }: { projectId: string; view: ReportView; preview?: boolean }) => {
    const router = useRouter();
    const [busy, start] = useTransition();
    const [notice, setNotice] = useState<Notice>(null);
    const [sharing, setSharing] = useState(false);
    const r = view.report;
    const editable = view.canManage && r.status === "draft";
    const run = (fn: Act, after?: (id?: string) => void) =>
        start(async () => {
            if (preview) return setNotice({ tone: "success", text: "Preview only: nothing is saved." });
            const res = await fn().catch(() => unreachable);
            setNotice(res.ok ? { tone: "success", text: res.message ?? "Done." } : { tone: "error", text: res.message });
            if (res.ok) after ? after(res.id) : router.refresh();
        });
    const aiOpen = view.open.filter((p) => p.kind === "ai").length;

    return (
        <>
            <ProjectHeader
                projectId={projectId}
                projectName={view.projectName}
                active="reports"
                assistant={!preview}
                actions={
                    <span className="flex items-center gap-2">
                        <Button size="sm" color="secondary" iconLeading={Download01} href={preview ? "#" : `/projects/${projectId}/reports/${r.id}/pdf`}>
                            PDF
                        </Button>
                        {editable && (
                            <Button size="sm" iconLeading={Send01} onClick={() => setSharing(true)} isDisabled={!!view.shareBlock}>
                                Share
                            </Button>
                        )}
                        {view.canManage && r.status === "shared" && (
                            <Button
                                size="sm"
                                color="secondary"
                                isDisabled={busy}
                                onClick={() =>
                                    run(
                                        () => newReportVersionAction(r.id),
                                        (id) => router.push(`/projects/${projectId}/reports/${id}`),
                                    )
                                }
                            >
                                Make a new version
                            </Button>
                        )}
                    </span>
                }
            />
            <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 pt-8 pb-16 lg:grid-cols-[1fr_320px] lg:px-8">
                <div className="flex min-w-0 flex-col gap-5">
                    <div className="hw-rise">
                        <a href={preview ? "#" : `/projects/${projectId}/reports`} className="text-sm font-semibold text-tertiary hover:text-secondary">
                            All reports
                        </a>
                        <h1 className="font-display text-[28px] leading-9 font-semibold tracking-[-0.02em] text-primary">
                            {r.title}
                            {r.version > 1 ? ` (version ${r.version})` : ""}
                        </h1>
                        <p className="flex flex-wrap items-center gap-2 text-md text-tertiary">
                            {longDay(r.periodStart)} to {longDay(r.periodEnd)}
                            <Pill tone="muted">{r.audience === "client" ? "For the client" : "Internal"}</Pill>
                            <Pill tone={r.status === "shared" ? "success" : r.verifiedAt ? "brand" : "neutral"}>{reportState(r)}</Pill>
                        </p>
                    </div>
                    {notice && <FormAlert tone={notice.tone}>{notice.text}</FormAlert>}
                    {r.status === "shared" && (
                        <FormAlert tone="info">
                            <span suppressHydrationWarning>Shared {asOf(r.sharedAt!)}</span> with {r.recipients.map((x) => x.name).join(", ")}. It is frozen:
                            make a new version to change it.
                        </FormAlert>
                    )}
                    {editable ? (
                        <>
                            <div className="flex flex-wrap items-center gap-3">
                                {view.aiAvailable ? (
                                    <AiButton busy={busy} onClick={() => run(() => draftNarrativeAction(r.id))}>
                                        Draft narrative
                                    </AiButton>
                                ) : (
                                    <AIUnavailableNotice message="AI drafting is off or out of credits. Write the paragraphs yourself; everything else works." />
                                )}
                                <Button
                                    size="sm"
                                    color="secondary"
                                    iconLeading={RefreshCw01}
                                    isDisabled={busy}
                                    onClick={() => run(() => refreshReportAction(r.id))}
                                >
                                    Refresh data
                                </Button>
                                <span className="text-xs text-quaternary" suppressHydrationWarning>
                                    Generated {asOf(r.generatedAt)}
                                </span>
                            </div>
                            <TextBlock
                                label="Summary"
                                hint="A short paragraph at the top."
                                value={r.summary}
                                ai={r.summaryAi}
                                onSave={(t) => run(() => editReportTextAction(r.id, "summary", t))}
                                onKeep={() => run(() => keepAiTextAction(r.id, "summary"))}
                                busy={busy}
                            />
                            {r.sections.map((s) => (
                                <EditableSection
                                    key={s.key}
                                    s={s}
                                    busy={busy}
                                    onSave={(t) => run(() => editReportTextAction(r.id, s.key, t))}
                                    onKeep={() => run(() => keepAiTextAction(r.id, s.key))}
                                />
                            ))}
                            <Button
                                className="w-fit"
                                size="sm"
                                color="tertiary"
                                isDisabled={busy}
                                onClick={() =>
                                    run(
                                        () => removeReportAction(r.id),
                                        () => router.push(`/projects/${projectId}/reports`),
                                    )
                                }
                            >
                                Delete this draft
                            </Button>
                        </>
                    ) : (
                        <section className="hw-rise rounded-xl border border-secondary bg-primary p-5">
                            <ReportBody intro={r.intro} summary={r.summary} sections={r.sections} />
                        </section>
                    )}
                </div>
                <aside className="flex flex-col gap-4">
                    {editable && (
                        <section className="flex hw-rise flex-col gap-3 rounded-xl border border-secondary bg-primary p-5" aria-label="Verify">
                            <h2 className="font-display text-md font-semibold text-primary">Verify</h2>
                            {r.verifiedAt ? (
                                <p className="flex items-center gap-1.5 text-sm font-semibold text-success-primary" suppressHydrationWarning>
                                    <CheckCircle className="size-4" /> Verified {asOf(r.verifiedAt)}
                                </p>
                            ) : view.problems.length === 0 ? (
                                <p className="text-sm text-tertiary">Nothing stale, missed or unreviewed. Mark it verified when you have read it.</p>
                            ) : (
                                <ul className="flex flex-col gap-2" aria-label="Things to check">
                                    {view.problems.map((p) => {
                                        const accepted = r.accepted.includes(p.key);
                                        return (
                                            <li key={p.key} className="flex flex-col gap-1.5 rounded-lg bg-secondary p-3 text-sm">
                                                <span className={accepted ? "text-quaternary line-through" : "text-secondary"}>{p.text}</span>
                                                {!accepted && (
                                                    <span className="flex flex-wrap gap-2">
                                                        {p.kind === "changed" && (
                                                            <Button
                                                                size="sm"
                                                                color="secondary"
                                                                isDisabled={busy}
                                                                onClick={() => run(() => refreshReportAction(r.id))}
                                                            >
                                                                Refresh
                                                            </Button>
                                                        )}
                                                        {p.acceptable ? (
                                                            <Button
                                                                size="sm"
                                                                color="tertiary"
                                                                isDisabled={busy}
                                                                onClick={() => run(() => acceptProblemAction(r.id, p.key))}
                                                            >
                                                                Accept as it is
                                                            </Button>
                                                        ) : (
                                                            <span className="text-xs text-quaternary">Keep or edit the paragraph.</span>
                                                        )}
                                                    </span>
                                                )}
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                            {!r.verifiedAt && (
                                <Button size="sm" isDisabled={busy || view.open.length > 0} onClick={() => run(() => verifyReportAction(r.id))}>
                                    Mark verified
                                </Button>
                            )}
                            {view.shareBlock && <p className="text-xs text-quaternary">{view.shareBlock}</p>}
                            {!view.shareBlock && !r.verifiedAt && r.audience === "internal" && (
                                <p className="text-xs text-quaternary">Internal reports can be shared unverified; they are labelled Not verified.</p>
                            )}
                            {aiOpen > 0 && <p className="sr-only">{aiOpen} AI drafted paragraphs to review</p>}
                        </section>
                    )}
                    {view.versions.length > 1 && (
                        <section className="flex hw-rise flex-col gap-2 rounded-xl border border-secondary bg-primary p-5" aria-label="Versions">
                            <h2 className="font-display text-md font-semibold text-primary">Versions</h2>
                            {view.versions.map((v) => (
                                <a
                                    key={v.id}
                                    href={preview ? "#" : `/projects/${projectId}/reports/${v.id}`}
                                    className="flex items-center justify-between text-sm text-secondary hover:text-primary"
                                    aria-current={v.id === r.id ? "page" : undefined}
                                >
                                    <span className={v.id === r.id ? "font-semibold" : ""}>Version {v.version}</span>
                                    <span className="text-xs text-quaternary">{v.sharedAt ? `shared ${longDay(v.sharedAt)}` : "draft"}</span>
                                </a>
                            ))}
                        </section>
                    )}
                </aside>
            </div>
            {sharing && <ShareSheet view={view} preview={preview} onClose={() => setSharing(false)} onNotice={setNotice} />}
        </>
    );
};

const TextBlock = ({
    label,
    hint,
    value,
    ai,
    busy,
    onSave,
    onKeep,
}: {
    label: string;
    hint?: string;
    value: string | null;
    ai: boolean;
    busy: boolean;
    onSave: (t: string | null) => void;
    onKeep: () => void;
}) => {
    const [text, setText] = useState(value ?? "");
    const dirty = text.trim() !== (value ?? "").trim();
    return (
        <div className="flex flex-col gap-1.5">
            <span className="flex items-center gap-2 text-sm font-medium text-secondary">
                {label}
                {ai && <span className="rounded-full hw-gradient px-2 py-0.5 text-xs font-semibold text-white">AI drafted</span>}
            </span>
            <textarea
                className={area}
                rows={3}
                placeholder={hint ?? "Optional. Write a short paragraph, or draft one with AI."}
                aria-label={label}
                value={text}
                onChange={(e) => setText(e.target.value)}
            />
            {(dirty || ai) && (
                <span className="flex gap-2">
                    {dirty && (
                        <Button size="sm" isDisabled={busy} onClick={() => onSave(text)}>
                            Save
                        </Button>
                    )}
                    {ai && !dirty && (
                        <Button size="sm" color="secondary" isDisabled={busy} onClick={onKeep}>
                            Keep as it is
                        </Button>
                    )}
                </span>
            )}
        </div>
    );
};

const EditableSection = ({ s, busy, onSave, onKeep }: { s: ReportSection; busy: boolean; onSave: (t: string | null) => void; onKeep: () => void }) => (
    <section className="flex hw-rise flex-col gap-3 rounded-xl border border-secondary bg-primary p-5" aria-label={s.title}>
        <h2 className="font-display text-md font-semibold text-primary">{s.title}</h2>
        <TextBlock label="Paragraph" value={s.narrative} ai={s.narrativeAi} busy={busy} onSave={onSave} onKeep={onKeep} />
        {s.chart && <ProgressBars planned={s.chart.planned} actual={s.chart.actual} />}
        <SectionLines lines={s.lines} />
        <span className="text-xs text-quaternary" suppressHydrationWarning>
            From project data, as of {asOf(s.asOf)}
        </span>
    </section>
);

const ShareSheet = ({ view, preview, onClose, onNotice }: { view: ReportView; preview: boolean; onClose: () => void; onNotice: (n: Notice) => void }) => {
    const router = useRouter();
    const [busy, start] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const [picked, setPicked] = useState<{ memberIds: string[]; clientIds: string[]; externalIds: string[] }>({
        memberIds: [],
        clientIds: [],
        externalIds: [],
    });
    const client = view.report.audience === "client";
    const toggle = (k: keyof typeof picked, id: string) => setPicked((p) => ({ ...p, [k]: p[k].includes(id) ? p[k].filter((x) => x !== id) : [...p[k], id] }));
    const total = picked.memberIds.length + picked.clientIds.length + picked.externalIds.length;
    const share = () =>
        start(async () => {
            if (preview) return onClose();
            const r = await shareReportAction(view.report.id, picked).catch(() => unreachable);
            if (!r.ok) return setError(r.message);
            onNotice({ tone: "success", text: r.message ?? "Shared." });
            router.refresh();
            onClose();
        });
    const Group = ({
        title,
        k,
        people,
        hint,
    }: {
        title: string;
        k: keyof typeof picked;
        people: { id: string; name: string; email: string | null }[];
        hint?: string;
    }) => (
        <fieldset className="flex flex-col gap-2">
            <span className="text-sm font-medium text-secondary">{title}</span>
            {hint && <span className="text-xs text-quaternary">{hint}</span>}
            {people.length === 0 && <span className="text-sm text-quaternary">Nobody yet.</span>}
            {people.map((p) => (
                <label key={p.id} className="flex items-center gap-2 text-sm text-secondary">
                    <input type="checkbox" checked={picked[k].includes(p.id)} disabled={k === "externalIds" && !p.email} onChange={() => toggle(k, p.id)} />
                    {p.name}
                    {k === "externalIds" && !p.email && <span className="text-xs text-quaternary">(no email)</span>}
                </label>
            ))}
        </fieldset>
    );
    return (
        <Sheet
            open
            onClose={onClose}
            title="Share report"
            description="Once shared, the report is frozen. Later edits make a new version."
            actions={
                <>
                    <Button color="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button isLoading={busy} isDisabled={!total} onClick={share}>
                        Share with {total} {total === 1 ? "person" : "people"}
                    </Button>
                </>
            }
        >
            {error && <FormAlert tone="error">{error}</FormAlert>}
            {!view.report.verifiedAt && !client && <FormAlert tone="info">This report isn&apos;t verified. It will be labelled Not verified.</FormAlert>}
            <Group
                title="Project members"
                k="memberIds"
                people={view.people.members.map((m) => ({ id: m.userId, name: m.name, email: m.email }))}
                hint="They see it in Hourswise and get an email."
            />
            {client && (
                <>
                    <Group
                        title="Client users"
                        k="clientIds"
                        people={view.people.clients.map((m) => ({ id: m.userId, name: m.name, email: m.email }))}
                        hint="They see it in the portal and get an email."
                    />
                    <Group
                        title="External contacts"
                        k="externalIds"
                        people={view.people.externals}
                        hint="From Stakeholders. They get the report as a PDF by email."
                    />
                </>
            )}
        </Sheet>
    );
};
