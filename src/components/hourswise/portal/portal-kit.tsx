"use client";

import { type ReactNode, useRef, useState, useTransition } from "react";
import { ArrowLeft, Check, Eye, LogOut01, Settings01, Upload01, UserRight01 } from "@untitledui/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type PortalDone, addNoteAction, reassignAction, respondAction, submitAction } from "@/app/(portal)/portal/actions";
import { Button } from "@/components/base/buttons/button";
import { FormAlert } from "@/components/hourswise/forms";
import { Sheet } from "@/components/hourswise/people/people-kit";
import { PoweredBy, type Vendor, VendorMark } from "@/components/hourswise/portal/portal-first-visit";
import { ReportDefectSheet } from "@/components/hourswise/portal/portal-quality";
import { CLIENT_KIND_LABELS, CLIENT_STATUS_WORDS } from "@/server/domain/client-action";
import type { PortalAction } from "@/server/ports";
import { cx } from "@/utils/cx";

/**
 * Pieces shared by the client portal screens (Spec D M14). The vendor's brand leads and Hourswise stays small.
 * Every screen works on a phone: one column, large tap targets, no hover only controls.
 */

export const longDate = (iso: string | null) =>
    iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : null;
export const shortDate = (iso: string | null) =>
    iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : null;
export const ago = (iso: string | null) => {
    if (!iso) return null;
    const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
    if (m < 2) return "just now";
    if (m < 60) return `${m} minutes ago`;
    const h = Math.round(m / 60);
    if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
    const d = Math.round(h / 24);
    return `${d} day${d === 1 ? "" : "s"} ago`;
};

export type PortalUser = { name: string; role: string; org: string | null };

/** The portal frame: vendor brand, the person, Settings and sign out. Preview as client adds a read only banner. */
export const PortalShell = ({
    vendor,
    user,
    otherWorkspaces = [],
    onSwitch,
    onSignOut,
    previewOf = null,
    links = { home: "/portal", settings: "/portal/settings" },
    children,
}: {
    /** Where the brand and Settings go (the design gallery keeps its links inside the gallery). */
    links?: { home: string; settings: string };
    vendor: Vendor;
    user: PortalUser;
    otherWorkspaces?: { id: string; name: string }[];
    onSwitch?: (companyId: string) => Promise<void>;
    onSignOut?: () => Promise<void>;
    /** Preview as client (M14.07): the PM sees the portal as this person, read only. */
    previewOf?: { projectId: string; name: string } | null;
    children: ReactNode;
}) => (
    <div className="flex min-h-dvh flex-col bg-secondary">
        {previewOf && (
            <div className="flex flex-wrap items-center gap-3 bg-brand-solid px-4 py-2 text-sm text-white lg:px-10" role="status">
                <Eye className="size-4" />
                <span className="min-w-0 flex-1">Previewing as {previewOf.name}. This is what they see. Nothing here can be changed or sent.</span>
                <Link
                    href={previewOf.projectId === "#" ? "#" : `/projects/${previewOf.projectId}`}
                    className="inline-flex items-center gap-1 font-semibold underline-offset-2 hover:underline"
                >
                    <ArrowLeft className="size-4" /> Back to the project
                </Link>
            </div>
        )}
        <header className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-10">
            <Link href={previewOf ? "#" : links.home} className="flex min-w-0 items-center gap-3">
                <VendorMark vendor={vendor} size="size-8" />
                <span className="truncate font-display text-md font-semibold text-primary">{vendor.name}</span>
            </Link>
            <div className="flex items-center gap-1 sm:gap-3">
                {!previewOf &&
                    onSwitch &&
                    otherWorkspaces.map((w) => (
                        <form key={w.id} action={onSwitch.bind(null, w.id)} className="hidden sm:block">
                            <Button type="submit" size="sm" color="secondary">
                                Open {w.name}
                            </Button>
                        </form>
                    ))}
                <span className="hidden text-right text-sm sm:block">
                    <span className="block font-semibold text-primary">{user.name}</span>
                    <span className="block text-xs text-tertiary">
                        {user.role}
                        {user.org ? `, ${user.org}` : ""}
                    </span>
                </span>
                {!previewOf && (
                    <Link href={links.settings} aria-label="Settings" className="rounded-md p-2.5 text-fg-quaternary transition hover:bg-primary_hover">
                        <Settings01 className="size-5" />
                    </Link>
                )}
                {!previewOf && onSignOut && (
                    <form action={onSignOut}>
                        <button type="submit" aria-label="Sign out" className="rounded-md p-2.5 text-fg-quaternary transition hover:bg-primary_hover">
                            <LogOut01 className="size-5" />
                        </button>
                    </form>
                )}
            </div>
        </header>
        <main className="flex flex-1 justify-center px-2 pb-2">
            <div className="flex w-full flex-col gap-6 rounded-xl border border-secondary bg-primary px-4 py-6 shadow-xs sm:px-6 sm:py-8 lg:px-10">
                {children}
            </div>
        </main>
        <footer className="py-4">
            <PoweredBy />
        </footer>
    </div>
);

const unreachable: PortalDone = { ok: false, message: "We couldn't reach the portal. Check your connection and try again." };

/**
 * One request from the vendor's team (M14.03 to M14.05): what is asked, by when, and the way to answer it.
 * Answers keep what was typed when something fails.
 */
export const ActionCard = ({
    a,
    today,
    colleagues = [],
    readOnly = false,
    showProject = false,
}: {
    a: PortalAction;
    today: string;
    /** People in the client's team this can be passed to (Client Executives and owners, M14.03). */
    colleagues?: { userId: string; name: string }[];
    readOnly?: boolean;
    showProject?: boolean;
}) => {
    const router = useRouter();
    const [open, setOpen] = useState<null | "answer" | "reject" | "reassign" | "note">(null);
    const [note, setNote] = useState("");
    const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
    const [pending, start] = useTransition();
    const [reason, setReason] = useState("");
    const [reporting, setReporting] = useState(false);
    const [to, setTo] = useState(colleagues[0]?.userId ?? "");
    const form = useRef<HTMLFormElement>(null);
    const overdue = a.status === "open" && !!a.dueDate && a.dueDate < today;
    const request = a.kind === "acknowledge" || a.kind === "approve";
    const run = (fn: () => Promise<PortalDone>) =>
        start(async () => {
            if (readOnly) return setMsg({ tone: "error", text: "This is a preview. Nothing is sent." });
            const r = await fn().catch(() => unreachable);
            setMsg({ tone: r.ok ? "success" : "error", text: r.message });
            if (r.ok) {
                setOpen(null);
                router.refresh();
            }
        });

    return (
        <li className="flex flex-col gap-3 rounded-xl border border-secondary p-4 sm:p-5" data-portal-action>
            <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-tertiary">
                        {CLIENT_KIND_LABELS[a.kind]}
                        {showProject ? `, ${a.projectName}` : ""}
                        {!a.mine && a.ownerName ? `, for ${a.ownerName}` : ""}
                    </p>
                    <p className="text-md font-semibold text-primary">{a.title}</p>
                </div>
                <span
                    className={cx(
                        "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset",
                        overdue
                            ? "bg-error-primary text-error-primary ring-error_subtle"
                            : a.status === "waiting"
                              ? "bg-secondary text-secondary ring-secondary"
                              : "bg-brand-primary text-brand-secondary ring-brand",
                    )}
                >
                    {overdue
                        ? `Overdue, was due ${shortDate(a.dueDate)}`
                        : a.status === "open"
                          ? a.dueDate
                              ? `Due ${shortDate(a.dueDate)}`
                              : "No date"
                          : CLIENT_STATUS_WORDS[a.status]}
                </span>
            </div>
            {(a.details || a.summary) && <p className="text-sm whitespace-pre-wrap text-secondary">{a.summary ?? a.details}</p>}
            {a.escalatedAt && a.status === "open" && (
                <p className="rounded-lg bg-warning-primary px-3 py-2 text-sm text-warning-primary" data-escalated>
                    {a.escalatedToMe ? "Escalated to you" : "Escalated"}
                    {(a.escalationRound ?? 1) > 1 ? ` (${a.escalationRound} times)` : ""} on {shortDate(a.escalatedAt)}.{" "}
                    {a.escalatedToMe ? "Pass it to someone, add a note for the team, or open it." : "The team asked for help getting this moving."}
                </p>
            )}
            {a.followUp && (
                <p className="text-sm text-secondary">
                    <span className="text-xs text-tertiary">Your team's note{a.followUpAt ? `, ${shortDate(a.followUpAt)}` : ""}: </span>
                    {a.followUp}
                </p>
            )}
            {a.blocks && <p className="text-xs text-tertiary">The team is waiting on this: {a.blocks}</p>}
            {a.askedBy && <p className="text-xs text-quaternary">Asked by {a.askedBy}</p>}
            {a.subjectType === "change_request" && a.subjectVersion && <p className="text-xs text-quaternary">Version {a.subjectVersion}</p>}
            {a.subjectType === "sign_off" && a.summary && (
                <pre className="rounded-lg bg-secondary p-3 font-body text-xs whitespace-pre-wrap text-secondary">{a.summary}</pre>
            )}
            {a.subjectType === "sign_off" && a.mine && !readOnly && (
                <button type="button" onClick={() => setReporting(true)} className="w-fit text-sm font-semibold text-brand-secondary hover:underline">
                    Found a problem? Report a defect
                </button>
            )}
            {reporting && a.subjectId && (
                <ReportDefectSheet projectId={a.projectId} demoId={null} signOffId={a.subjectId} onClose={() => setReporting(false)} />
            )}
            {msg && <FormAlert tone={msg.tone}>{msg.text}</FormAlert>}

            {a.status === "open" && a.mine && (
                <div className="flex flex-wrap gap-2">
                    {request ? (
                        <>
                            <Button
                                size="md"
                                iconLeading={Check}
                                isLoading={pending && open === null}
                                onClick={() => run(() => respondAction(a.id, { response: a.kind === "approve" ? "approved" : "acknowledged", reason: null }))}
                            >
                                {a.kind === "approve" ? "Approve" : "Acknowledge"}
                            </Button>
                            {a.kind === "approve" && (
                                <Button size="md" color="secondary" onClick={() => setOpen("reject")}>
                                    Reject
                                </Button>
                            )}
                        </>
                    ) : (
                        <Button size="md" iconLeading={a.kind === "upload" ? Upload01 : Check} onClick={() => setOpen("answer")}>
                            {a.kind === "upload" ? "Upload or share" : a.kind === "information" ? "Answer" : "Mark done"}
                        </Button>
                    )}
                    {colleagues.length > 0 && (
                        <Button size="md" color="tertiary" iconLeading={UserRight01} onClick={() => setOpen("reassign")}>
                            Pass to someone
                        </Button>
                    )}
                </div>
            )}
            {a.status === "open" && !a.mine && (colleagues.length > 0 || a.escalatedToMe) && (
                <div className="flex flex-wrap gap-2">
                    {colleagues.length > 0 && (
                        <Button size="sm" color="tertiary" iconLeading={UserRight01} onClick={() => setOpen("reassign")}>
                            Reassign
                        </Button>
                    )}
                    {a.escalatedToMe && (
                        <Button size="sm" color="tertiary" onClick={() => setOpen("note")}>
                            Add a note
                        </Button>
                    )}
                </div>
            )}
            {a.status === "open" && a.mine && a.escalatedAt && (
                <div>
                    <Button size="sm" color="tertiary" onClick={() => setOpen("note")}>
                        Add a note
                    </Button>
                </div>
            )}
            {a.status === "waiting" && (
                <p className="text-sm text-tertiary">You sent this{a.submittedAt ? ` ${ago(a.submittedAt)}` : ""}. The team will confirm they have it.</p>
            )}

            <Sheet
                open={open === "answer"}
                onClose={() => setOpen(null)}
                title={a.title}
                description={
                    a.kind === "upload"
                        ? "Upload files, or paste a link if it lives somewhere else."
                        : a.kind === "information"
                          ? "Answer what you can. You can leave a question blank."
                          : "Tell the team it's done. Add a note if it helps."
                }
                actions={
                    <>
                        <Button color="secondary" onClick={() => setOpen(null)}>
                            Cancel
                        </Button>
                        <Button isLoading={pending} onClick={() => form.current && run(() => submitAction(a.id, new FormData(form.current!)))}>
                            Send
                        </Button>
                    </>
                }
            >
                <form ref={form} className="flex flex-col gap-4" onSubmit={(e) => e.preventDefault()}>
                    {msg?.tone === "error" && <FormAlert>{msg.text}</FormAlert>}
                    {a.kind === "information" &&
                        a.questions.map((q, i) => (
                            <label key={i} className="flex flex-col gap-1.5 text-sm">
                                <span className="font-medium text-secondary">{q.text}</span>
                                <textarea name="answer" rows={2} maxLength={5000} defaultValue={a.answers?.[i] ?? ""} className={area} />
                            </label>
                        ))}
                    {a.kind === "upload" && (
                        <>
                            <label className="flex flex-col gap-1.5 text-sm">
                                <span className="font-medium text-secondary">Files (up to 10, 50 MB each)</span>
                                <input
                                    name="files"
                                    type="file"
                                    multiple
                                    className="text-sm text-secondary file:mr-3 file:rounded-lg file:border-0 file:bg-secondary file:px-3 file:py-2 file:text-sm file:font-semibold file:text-secondary"
                                />
                            </label>
                            <label className="flex flex-col gap-1.5 text-sm">
                                <span className="font-medium text-secondary">Or a link to where it's shared</span>
                                <input name="link" type="url" inputMode="url" placeholder="https://" className={input} />
                            </label>
                        </>
                    )}
                    <label className="flex flex-col gap-1.5 text-sm">
                        <span className="font-medium text-secondary">Note (optional)</span>
                        <textarea name="note" rows={2} maxLength={4000} className={area} />
                    </label>
                </form>
            </Sheet>

            <Sheet
                open={open === "reject"}
                onClose={() => setOpen(null)}
                title="Reject"
                description="Tell the team what needs to change. They'll revise it and send it again."
                actions={
                    <>
                        <Button color="secondary" onClick={() => setOpen(null)}>
                            Cancel
                        </Button>
                        <Button
                            isLoading={pending}
                            isDisabled={!reason.trim()}
                            onClick={() => run(() => respondAction(a.id, { response: "rejected", reason }))}
                        >
                            Send
                        </Button>
                    </>
                }
            >
                {msg?.tone === "error" && <FormAlert>{msg.text}</FormAlert>}
                <textarea aria-label="Why" rows={4} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} className={area} />
            </Sheet>

            <Sheet
                open={open === "note"}
                onClose={() => setOpen(null)}
                title="Add a note for the team"
                description="For example: Following up today. The project's PM is told."
                actions={
                    <>
                        <Button color="secondary" onClick={() => setOpen(null)}>
                            Cancel
                        </Button>
                        <Button isLoading={pending} isDisabled={!note.trim()} onClick={() => run(() => addNoteAction(a.id, note))}>
                            Send note
                        </Button>
                    </>
                }
            >
                {msg?.tone === "error" && <FormAlert>{msg.text}</FormAlert>}
                <textarea aria-label="Note" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className={area} />
            </Sheet>

            <Sheet
                open={open === "reassign"}
                onClose={() => setOpen(null)}
                title="Pass to someone in your team"
                description="They see it in their portal and get an email. The team is told who has it now."
                actions={
                    <>
                        <Button color="secondary" onClick={() => setOpen(null)}>
                            Cancel
                        </Button>
                        <Button isLoading={pending} isDisabled={!to} onClick={() => run(() => reassignAction(a.id, to))}>
                            Pass it on
                        </Button>
                    </>
                }
            >
                {msg?.tone === "error" && <FormAlert>{msg.text}</FormAlert>}
                <select aria-label="Person" value={to} onChange={(e) => setTo(e.target.value)} className={input}>
                    {colleagues.map((c) => (
                        <option key={c.userId} value={c.userId}>
                            {c.name}
                        </option>
                    ))}
                </select>
            </Sheet>
        </li>
    );
};

export const input =
    "h-11 w-full rounded-lg bg-primary px-3 text-md text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand sm:text-sm";
export const area =
    "w-full rounded-lg bg-primary px-3 py-2 text-md text-primary shadow-xs ring-1 ring-primary outline-none ring-inset focus:ring-2 focus:ring-brand sm:text-sm";
