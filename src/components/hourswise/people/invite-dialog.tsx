"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { AlertCircle, CheckCircle, InfoCircle, Send01 } from "@untitledui/icons";
import { useRouter } from "next/navigation";
import { checkEmailsAction, inviteInternalAction } from "@/app/(app)/people/actions";
import { Button } from "@/components/base/buttons/button";
import { TextArea } from "@/components/base/textarea/textarea";
import { FormAlert } from "@/components/hourswise/forms";
import { CopyLink, Select, Sheet } from "@/components/hourswise/people/people-kit";
import { parseEmailList } from "@/server/domain/people";
import { cx } from "@/utils/cx";

type Check = { email: string; state: "new" | "member" | "deactivated" | "client_user" | "invited" | "invalid"; detail: string | null };
type Result = { email: string; status: "invited" | "already_member" | "invalid" | "failed"; message: string; link?: string };

const NOTE: Record<Check["state"], { text: (d: string | null) => string; tone: "ok" | "warn" | "bad" | "info" } | null> = {
    new: null,
    member: { text: (d) => `${d ?? "This person"} is already in the workspace. We'll add them to the chosen projects instead.`, tone: "info" },
    deactivated: { text: (d) => `${d ?? "This person"} was deactivated. Inviting them gives access back.`, tone: "warn" },
    client_user: { text: (d) => `This person is a client user at ${d ?? "a client"}. Invite them as an internal member too? Both can exist.`, tone: "warn" },
    invited: { text: () => "Already invited. Sending again replaces the old link.", tone: "info" },
    invalid: { text: () => "This doesn't look like an email address. It won't be sent.", tone: "bad" },
};

/**
 * Invite people (Spec A, M03.01): several emails at once, a workspace role, projects with a role each,
 * and a personal note. Afterwards each invite has a Copy invite link (8 Dec 2026 decision).
 */
export const InviteDialog = ({
    open,
    onClose,
    projects,
    isAdmin,
    lockedProjectId,
    preview = false,
}: {
    open: boolean;
    onClose: () => void;
    /** Projects this person may invite into: every project for Admins, their own for PMs. */
    projects: { id: string; name: string }[];
    isAdmin: boolean;
    lockedProjectId?: string;
    /** Design gallery: checks addresses locally and sends nothing. */
    preview?: boolean;
}) => {
    const router = useRouter();
    const [emails, setEmails] = useState("");
    const [role, setRole] = useState("member");
    const [picked, setPicked] = useState<Record<string, "pm" | "member">>(lockedProjectId ? { [lockedProjectId]: "member" } : {});
    const [note, setNote] = useState("");
    const [checks, setChecks] = useState<Check[]>([]);
    const [results, setResults] = useState<Result[] | null>(null);
    const [error, setError] = useState<{ message: string; fieldErrors?: Record<string, string> } | null>(null);
    const [pending, start] = useTransition();

    // Check addresses as they're typed (after a pause), so problems show before sending.
    useEffect(() => {
        if (!emails.trim()) return setChecks([]);
        const t = setTimeout(() => {
            if (preview) {
                const { valid, invalid } = parseEmailList(emails);
                return setChecks([
                    ...valid.map((email) => ({ email, state: "new" as const, detail: null })),
                    ...invalid.map((email) => ({ email, state: "invalid" as const, detail: null })),
                ]);
            }
            void checkEmailsAction(emails)
                .then(setChecks)
                .catch(() => undefined);
        }, 450);
        return () => clearTimeout(t);
    }, [emails, preview]);

    const flagged = checks.filter((c) => NOTE[c.state]);
    const validCount = checks.filter((c) => c.state !== "invalid").length;
    const needsProject = !isAdmin && Object.keys(picked).length === 0;

    const reset = () => {
        setEmails("");
        setRole("member");
        setPicked(lockedProjectId ? { [lockedProjectId]: "member" } : {});
        setNote("");
        setChecks([]);
        setResults(null);
        setError(null);
    };
    const close = () => {
        if (results) router.refresh();
        reset();
        onClose();
    };

    const send = () =>
        !preview &&
        start(async () => {
            setError(null);
            const r = await inviteInternalAction({ emails, role: isAdmin ? role : "member", projectRoles: picked, note }).catch(() => ({
                ok: false as const,
                message: "We couldn't reach Hourswise. Nothing was lost. Try again.",
            }));
            if (r.ok) setResults(r.results);
            else setError({ message: r.message, fieldErrors: "fieldErrors" in r ? r.fieldErrors : undefined });
        });

    const roleOptions = useMemo(
        () =>
            isAdmin
                ? [
                      { value: "member", label: "Team Member" },
                      { value: "admin", label: "Admin" },
                      { value: "leadership", label: "Internal Leadership (read only)" },
                  ]
                : [{ value: "member", label: "Team Member" }],
        [isAdmin],
    );

    if (results) {
        const invited = results.filter((r) => r.status === "invited");
        return (
            <Sheet
                open={open}
                onClose={close}
                title={invited.length ? `${invited.length} ${invited.length === 1 ? "invite" : "invites"} ready` : "Nothing new to send"}
                description="Each link works for 7 days. Until email is set up, copy the link and send it yourself, on Slack or WhatsApp for example."
                actions={
                    <>
                        <Button color="secondary" onClick={() => setResults(null)}>
                            Invite more
                        </Button>
                        <Button onClick={close}>Done</Button>
                    </>
                }
            >
                <ul className="divide-y divide-secondary rounded-xl border border-secondary">
                    {results.map((r) => (
                        <li key={r.email} className="flex flex-wrap items-center gap-3 px-4 py-3">
                            {r.status === "invited" ? (
                                <CheckCircle className="size-5 text-fg-success-primary" />
                            ) : r.status === "already_member" ? (
                                <InfoCircle className="size-5 text-fg-quaternary" />
                            ) : (
                                <AlertCircle className="size-5 text-fg-error-primary" />
                            )}
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-medium text-primary">{r.email}</span>
                                <span className="block text-sm text-tertiary">{r.message}</span>
                            </span>
                            {r.link && <CopyLink link={r.link} />}
                        </li>
                    ))}
                </ul>
            </Sheet>
        );
    }

    return (
        <Sheet
            open={open}
            onClose={close}
            title="Invite people"
            description={
                isAdmin
                    ? "They get an email with a link that works for 7 days."
                    : "As a PM you can invite Team Members into projects you manage. Your Admins are told."
            }
            width="max-w-xl"
            actions={
                <>
                    <Button color="secondary" onClick={close} isDisabled={pending}>
                        Cancel
                    </Button>
                    <Button iconLeading={Send01} onClick={send} isLoading={pending} showTextWhileLoading isDisabled={validCount === 0 || needsProject}>
                        {validCount > 1 ? `Send ${validCount} invites` : "Send invite"}
                    </Button>
                </>
            }
        >
            {error && <FormAlert>{error.message}</FormAlert>}
            <TextArea
                label="Emails"
                placeholder="priya@flick.io, rahul@flick.io"
                hint={error?.fieldErrors?.emails ?? "Several at once: separate with commas or new lines."}
                isInvalid={Boolean(error?.fieldErrors?.emails)}
                value={emails}
                onChange={setEmails}
                rows={3}
                autoFocus
            />
            {flagged.length > 0 && (
                <ul className="flex flex-col gap-1.5" aria-live="polite">
                    {flagged.map((c) => {
                        const n = NOTE[c.state]!;
                        return (
                            <li
                                key={c.email}
                                className={cx(
                                    "flex gap-2 rounded-lg px-3 py-2 text-sm",
                                    n.tone === "bad"
                                        ? "bg-error-primary text-error-primary"
                                        : n.tone === "warn"
                                          ? "bg-warning-primary text-warning-primary"
                                          : "bg-secondary text-secondary",
                                )}
                            >
                                <span className="font-medium">{c.email}</span>
                                <span className="text-tertiary">{n.text(c.detail)}</span>
                            </li>
                        );
                    })}
                </ul>
            )}
            <Select
                label="Workspace role"
                value={isAdmin ? role : "member"}
                onChange={setRole}
                options={roleOptions}
                disabled={!isAdmin}
                hint={!isAdmin ? "Only Admins can invite Admins or Internal Leadership." : undefined}
            />
            <fieldset className="flex flex-col gap-2">
                <legend className="mb-1.5 text-sm font-medium text-secondary">Projects {isAdmin ? "(optional)" : ""}</legend>
                {projects.length === 0 ? (
                    <p className="text-sm text-tertiary">No projects yet. You can add them to projects later.</p>
                ) : (
                    <ul className="max-h-56 divide-y divide-secondary overflow-y-auto rounded-xl border border-secondary">
                        {projects.map((p) => {
                            const on = p.id in picked;
                            const locked = p.id === lockedProjectId;
                            return (
                                <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                                        <input
                                            type="checkbox"
                                            checked={on}
                                            disabled={locked}
                                            onChange={() =>
                                                setPicked((x) => {
                                                    const next = { ...x };
                                                    if (on) delete next[p.id];
                                                    else next[p.id] = "member";
                                                    return next;
                                                })
                                            }
                                            className="size-4 accent-[var(--color-brand-600)]"
                                        />
                                        <span className="truncate text-sm text-primary">{p.name}</span>
                                    </label>
                                    {on && (
                                        <select
                                            aria-label={`Role on ${p.name}`}
                                            value={picked[p.id]}
                                            onChange={(e) => setPicked((x) => ({ ...x, [p.id]: e.target.value as "pm" | "member" }))}
                                            className="h-8 rounded-md bg-primary px-2 text-sm text-secondary ring-1 ring-primary ring-inset"
                                        >
                                            <option value="member">Team Member</option>
                                            <option value="pm">PM</option>
                                        </select>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                )}
                {needsProject && <p className="text-sm text-tertiary">Pick at least one of your projects.</p>}
            </fieldset>
            <TextArea
                label="Personal note (optional)"
                placeholder="Welcome aboard! You'll get a short daily check-in."
                value={note}
                onChange={setNote}
                rows={2}
                maxLength={1000}
            />
        </Sheet>
    );
};
